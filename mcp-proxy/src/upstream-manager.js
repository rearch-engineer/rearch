/**
 * Manages upstream MCP server connections.
 *
 * Each upstream is an MCP Client connected via either StreamableHTTPClientTransport
 * (remote servers) or StdioClientTransport (local/stdio servers).
 *
 * Tools are exposed with a server-name prefix so that downstream consumers can
 * address them unambiguously:  `<serverName>_<toolName>`
 *
 * OAuth clients are opened on demand with the instance's access token.
 * Until connected, servers expose a single connect tool.
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { buildOpenApiTools, callOpenApiTool } from './openapi-tools.js';
import {
  getAccessToken,
  invalidateToken,
  connectInstruction,
  NotConnectedError,
} from './credentials.js';

const CONNECT_TIMEOUT_MS = 30_000;
// OAuth upstream connections are closed after this much inactivity.
const OAUTH_CLIENT_IDLE_MS = 15 * 60_000;
// OAuth tool lists are cached this long before re-fetching upstream.
const OAUTH_TOOLS_TTL_MS = 60_000;
const CONNECT_TOOL_SUFFIX = 'connect';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function prefixTool(serverName, toolName) {
  return `${serverName}_${toolName}`;
}

function parsePrefixedName(prefixed) {
  const idx = prefixed.indexOf('_');
  if (idx === -1) return { serverName: null, toolName: prefixed };
  return {
    serverName: prefixed.slice(0, idx),
    toolName: prefixed.slice(idx + 1),
  };
}

function isUnauthorizedError(err) {
  if (!err) return false;
  if (err.code === 401 || err.status === 401) return true;
  const msg = String(err.message || '');
  return /\b401\b|unauthori[sz]ed|invalid[_ ]token/i.test(msg);
}

function isOAuth(cfg) {
  return ['oauth', 'oauth-user'].includes(cfg?.auth?.mode);
}

function connectPlaceholderTool(serverName, reason) {
  return {
    name: prefixTool(serverName, CONNECT_TOOL_SUFFIX),
    description:
      `[${serverName}] NOT CONNECTED. ${connectInstruction(serverName, reason)} ` +
      `Calling this tool only returns these instructions; it cannot connect on the user's behalf.`,
    inputSchema: { type: 'object', properties: {} },
  };
}

function errorResult(message) {
  return { content: [{ type: 'text', text: `Error: ${message}` }], isError: true };
}

// ---------------------------------------------------------------------------
// UpstreamManager
// ---------------------------------------------------------------------------

export class UpstreamManager {
  /** @type {Map<string, { client: Client, transport: object, tools: Array, status: string, error?: string, kind?: string, cfg: object }>} */
  #upstreams = new Map();

  /** @type {Map<string, object>} last-known raw configs for diffing */
  #currentConfigs = new Map();

  /**
   * OAuth upstream clients for oauth servers.
   * key: serverName
   * @type {Map<string, { client: Client, transport: object, tools: Array, toolsFetchedAt: number, lastUsed: number, accessToken: string }>}
   */
  #oauthClients = new Map();

  #sweepTimer = null;

  constructor() {
    this.#sweepTimer = setInterval(() => this.#sweepIdleOAuthClients(), 60_000);
    // Don't keep the process alive just for the sweeper.
    if (typeof this.#sweepTimer.unref === 'function') this.#sweepTimer.unref();
  }

  // -------------------------------------------------------------------------
  // loadServers – (re)connects upstreams based on the provided config map
  // -------------------------------------------------------------------------

  /**
   * @param {Record<string, { type?: string, url?: string, command?: string, args?: string[], headers?: Record<string,string>, environment?: Record<string,string>, auth?: object, enabled?: boolean }>} configs
   */
  async loadServers(configs) {
    const desired = new Map(
      Object.entries(configs).filter(([, cfg]) => cfg.enabled !== false),
    );

    // Disconnect removed / disabled servers
    for (const name of this.#upstreams.keys()) {
      if (!desired.has(name)) {
        console.log(`[upstream] Removing server: ${name}`);
        await this.#disconnect(name);
      }
    }

    // Connect new / changed servers
    const connectPromises = [];
    for (const [name, cfg] of desired) {
      const prev = this.#currentConfigs.get(name);
      if (prev && JSON.stringify(prev) === JSON.stringify(cfg)) {
        continue; // unchanged
      }

      // If it existed before, disconnect first
      if (this.#upstreams.has(name)) {
        await this.#disconnect(name);
      }

      connectPromises.push(this.#connect(name, cfg));
    }

    await Promise.allSettled(connectPromises);

    this.#currentConfigs = new Map(
      Object.entries(configs).filter(([, cfg]) => cfg.enabled !== false),
    );
  }

  // -------------------------------------------------------------------------
  // connect / disconnect
  // -------------------------------------------------------------------------

  async #connect(name, cfg) {
    const entry = { client: null, transport: null, tools: [], status: 'connecting', error: undefined, cfg };
    this.#upstreams.set(name, entry);

    // OpenAPI ("API Definition") servers are synthetic: no transport is opened.
    // Tools are derived from the admin-curated operation descriptors and the
    // proxy executes the underlying HTTP calls itself.
    if (cfg.type === 'openapi') {
      try {
        entry.tools = buildOpenApiTools(name, cfg);
        entry.status = 'connected';
        entry.kind = 'openapi';
        console.log(
          `[upstream] Loaded OpenAPI server ${name} — ${entry.tools.length} tool(s)`,
        );
      } catch (err) {
        entry.status = 'error';
        entry.error = err.message;
        console.error(`[upstream] Failed to load OpenAPI server ${name}:`, err.message);
      }
      return;
    }

    // OAuth servers have no shared connection: clients are opened on
    // demand (see #getOAuthClient). Mark as ready.
    if (isOAuth(cfg)) {
      entry.kind = 'oauth';
      entry.status = 'connected';
      console.log(`[upstream] Registered OAuth server ${name} (${cfg.url})`);
      return;
    }

    try {
      const transport = this.#createTransport(name, cfg);
      const client = new Client({ name: `rearch-proxy/${name}`, version: '1.0.0' });

      entry.transport = transport;
      entry.client = client;

      await Promise.race([
        client.connect(transport),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Connection timeout')), CONNECT_TIMEOUT_MS),
        ),
      ]);

      // Fetch tools
      const { tools } = await client.listTools();
      entry.tools = tools || [];
      entry.status = 'connected';

      console.log(
        `[upstream] Connected to ${name} — ${entry.tools.length} tool(s): ${entry.tools.map((t) => t.name).join(', ') || '(none)'}`,
      );
    } catch (err) {
      entry.status = 'error';
      entry.error = err.message;
      console.error(`[upstream] Failed to connect to ${name}:`, err.message);
    }
  }

  #createTransport(name, cfg, extraHeaders = {}) {
    const type = cfg.type || (cfg.url ? 'remote' : 'stdio');

    if (type === 'remote' || type === 'sse' || type === 'streamable-http') {
      if (!cfg.url) throw new Error(`Remote server "${name}" requires a url`);

      const headers = { ...(cfg.headers || {}), ...extraHeaders };
      const requestInit = Object.keys(headers).length > 0 ? { headers } : undefined;

      return new StreamableHTTPClientTransport(new URL(cfg.url), { requestInit });
    }

    if (type === 'stdio' || type === 'local') {
      if (!cfg.command) throw new Error(`Stdio server "${name}" requires a command`);

      const command = Array.isArray(cfg.command) ? cfg.command[0] : cfg.command;
      const args = Array.isArray(cfg.command) ? cfg.command.slice(1) : cfg.args || [];
      const env = { ...process.env, ...(cfg.environment || {}) };

      return new StdioClientTransport({ command, args, env });
    }

    throw new Error(`Unknown server type "${type}" for server "${name}"`);
  }

  async #disconnect(name) {
    const entry = this.#upstreams.get(name);
    if (!entry) return;

    try {
      if (entry.client) await entry.client.close();
    } catch (err) {
      console.warn(`[upstream] Error closing client for ${name}:`, err.message);
    }

    try {
      if (entry.transport && typeof entry.transport.close === 'function') {
        await entry.transport.close();
      }
    } catch (err) {
      console.warn(`[upstream] Error closing transport for ${name}:`, err.message);
    }

    await this.#closeOAuthClient(name);
    invalidateToken(name);

    this.#upstreams.delete(name);
  }

  // -------------------------------------------------------------------------
  // OAuth clients (oauth servers)
  // -------------------------------------------------------------------------

  async #closeOAuthClient(key) {
    const uc = this.#oauthClients.get(key);
    if (!uc) return;
    this.#oauthClients.delete(key);
    try {
      await uc.client.close();
    } catch {
      // ignore
    }
    try {
      if (typeof uc.transport?.close === 'function') await uc.transport.close();
    } catch {
      // ignore
    }
  }

  async #sweepIdleOAuthClients() {
    const cutoff = Date.now() - OAUTH_CLIENT_IDLE_MS;
    for (const [key, uc] of this.#oauthClients) {
      if (uc.lastUsed < cutoff) {
        console.log(`[upstream] Closing idle OAuth client ${key}`);
        await this.#closeOAuthClient(key);
      }
    }
  }

  /**
   * Get (or open) the upstream client for an OAuth server.
   *
   * @throws {NotConnectedError} when there is no usable credential
   */
  async #getOAuthClient(name, entry, { forceRefresh = false } = {}) {
    const key = name;
    const token = await getAccessToken(name, { forceRefresh });

    const existing = this.#oauthClients.get(key);
    if (existing && existing.accessToken === token.accessToken) {
      existing.lastUsed = Date.now();
      return existing;
    }
    if (existing) await this.#closeOAuthClient(key);

    const transport = this.#createTransport(name, entry.cfg, {
      Authorization: `${token.tokenType || 'Bearer'} ${token.accessToken}`,
    });
    const client = new Client({ name: `rearch-proxy/${name}`, version: '1.0.0' });

    await Promise.race([
      client.connect(transport),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Connection timeout')), CONNECT_TIMEOUT_MS),
      ),
    ]);

    const uc = {
      client,
      transport,
      tools: [],
      toolsFetchedAt: 0,
      lastUsed: Date.now(),
      accessToken: token.accessToken,
    };
    this.#oauthClients.set(key, uc);
    console.log(`[upstream] Opened OAuth client ${key}`);
    return uc;
  }

  /**
   * Run `fn(client)` for an OAuth server, retrying once with a
   * freshly refreshed token when the upstream answers 401.
   */
  async #withOAuthClient(name, entry, fn) {
    let uc = await this.#getOAuthClient(name, entry);
    try {
      return await fn(uc);
    } catch (err) {
      if (!isUnauthorizedError(err)) throw err;
      console.warn(`[upstream] ${name}: token rejected, refreshing once`);
      await this.#closeOAuthClient(name);
      invalidateToken(name);
      uc = await this.#getOAuthClient(name, entry, { forceRefresh: true });
      return await fn(uc);
    }
  }

  async #oauthTools(name, entry) {
    return this.#withOAuthClient(name, entry, async (uc) => {
      if (Date.now() - uc.toolsFetchedAt > OAUTH_TOOLS_TTL_MS) {
        const { tools } = await uc.client.listTools();
        uc.tools = tools || [];
        uc.toolsFetchedAt = Date.now();
      }
      return uc.tools;
    });
  }

  // -------------------------------------------------------------------------
  // closeAll
  // -------------------------------------------------------------------------

  async closeAll() {
    if (this.#sweepTimer) clearInterval(this.#sweepTimer);
    const names = [...this.#upstreams.keys()];
    await Promise.allSettled(names.map((n) => this.#disconnect(n)));
    const keys = [...this.#oauthClients.keys()];
    await Promise.allSettled(keys.map((k) => this.#closeOAuthClient(k)));
    this.#currentConfigs.clear();
  }

  // -------------------------------------------------------------------------
  // getTools – aggregated and prefixed
  // -------------------------------------------------------------------------

  /**
   * @param {{ conversationId: string } | null} [identity] verified caller identity
   */
  async getTools(identity = null) {
    const tools = [];

    for (const [name, entry] of this.#upstreams) {
      if (entry.status !== 'connected') continue;

      if (entry.kind === 'oauth') {
        let oauthTools = null;
        let reason = null;
        if (!identity?.conversationId) {
          reason = 'The calling container did not present a verified conversation identity.';
        } else {
          try {
            oauthTools = await this.#oauthTools(name, entry);
          } catch (err) {
            if (err instanceof NotConnectedError) {
              reason = err.message;
            } else {
              console.warn(`[upstream] Failed to list tools for ${name}:`, err.message);
              reason = `The integration is connected but currently unreachable: ${err.message}`;
            }
          }
        }

        if (!oauthTools) {
          tools.push(connectPlaceholderTool(name, reason));
          continue;
        }

        for (const tool of oauthTools) {
          tools.push({
            name: prefixTool(name, tool.name),
            description: tool.description ? `[${name}] ${tool.description}` : `Tool from ${name}`,
            inputSchema: tool.inputSchema,
          });
        }
        continue;
      }

      // OpenAPI servers have statically-derived tools — no upstream to refresh.
      if (entry.kind !== 'openapi') {
        // Re-fetch tools to pick up any upstream changes
        try {
          const { tools: freshTools } = await entry.client.listTools();
          entry.tools = freshTools || [];
        } catch (err) {
          console.warn(`[upstream] Failed to refresh tools for ${name}:`, err.message);
          // Fall through with cached tools
        }
      }

      for (const tool of entry.tools) {
        tools.push({
          name: prefixTool(name, tool.name),
          description: tool.description
            ? `[${name}] ${tool.description}`
            : `Tool from ${name}`,
          inputSchema: tool.inputSchema,
        });
      }
    }

    return tools;
  }

  // -------------------------------------------------------------------------
  // callTool – route to the correct upstream
  // -------------------------------------------------------------------------

  /**
   * @param {string} prefixedName
   * @param {object} args
   * @param {{ conversationId: string } | null} [identity] verified caller identity
   */
  async callTool(prefixedName, args, identity = null) {
    // Try exact prefix match first
    let { serverName, toolName } = parsePrefixedName(prefixedName);

    if (serverName && this.#upstreams.has(serverName)) {
      const entry = this.#upstreams.get(serverName);
      if (entry.status !== 'connected') {
        throw new Error(`Server "${serverName}" is not connected (status: ${entry.status})`);
      }
      return await this.#invoke(serverName, entry, toolName, args, identity);
    }

    // If the simple split didn't match a server, try longer prefixes.
    // This handles server names that themselves contain underscores.
    for (const [name, entry] of this.#upstreams) {
      if (prefixedName.startsWith(name + '_')) {
        const actualTool = prefixedName.slice(name.length + 1);
        if (entry.status !== 'connected') {
          throw new Error(`Server "${name}" is not connected (status: ${entry.status})`);
        }
        return await this.#invoke(name, entry, actualTool, args, identity);
      }
    }

    throw new Error(`No upstream server found for tool "${prefixedName}"`);
  }

  /**
   * Invoke a single (unprefixed) tool on a connected upstream entry, routing
   * OpenAPI servers to the local HTTP executor, OAuth servers to the
   * caller's own client, and everything else to the shared MCP client.
   */
  async #invoke(name, entry, toolName, args, identity) {
    if (entry.kind === 'openapi') {
      const tool = (entry.tools || []).find((t) => t.name === toolName);
      if (!tool || !tool._operation) {
        throw new Error(`Unknown OpenAPI tool "${toolName}"`);
      }
      return await callOpenApiTool(entry.cfg, tool._operation, args);
    }

    if (entry.kind === 'oauth') {
      if (!identity?.conversationId) {
        return errorResult(
          connectInstruction(name, 'The calling container did not present a verified conversation identity.'),
        );
      }
      if (toolName === CONNECT_TOOL_SUFFIX) {
        // Placeholder: report the current state.
        try {
          await getAccessToken(name);
          return {
            content: [{ type: 'text', text: `"${name}" is connected. Call tools/list again to see its tools.` }],
          };
        } catch (err) {
          return errorResult(err instanceof NotConnectedError ? connectInstruction(name, err.message) : err.message);
        }
      }
      try {
        return await this.#withOAuthClient(name, entry, (uc) =>
          uc.client.callTool({ name: toolName, arguments: args }),
        );
      } catch (err) {
        if (err instanceof NotConnectedError) {
          return errorResult(connectInstruction(name, err.message));
        }
        throw err;
      }
    }

    return await entry.client.callTool({ name: toolName, arguments: args });
  }

  // -------------------------------------------------------------------------
  // getStatuses
  // -------------------------------------------------------------------------

  getStatuses() {
    const statuses = {};
    for (const [name, entry] of this.#upstreams) {
      const base = {
        status: entry.status,
        toolCount: entry.tools.length,
        ...(entry.error && { error: entry.error }),
      };
      if (entry.kind === 'oauth') {
        statuses[name] = { ...base, authMode: 'oauth', connected: this.#oauthClients.has(name) };
      } else {
        statuses[name] = base;
      }
    }
    return statuses;
  }
}
