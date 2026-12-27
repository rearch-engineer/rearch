/**
 * Shared access tokens for `oauth` MCP servers.
 *
 * The proxy never touches refresh tokens or encryption keys: it asks the
 * backend's internal API for a valid access token and caches it briefly.
 * The backend refreshes transparently and tells us when the user needs to
 * re-authorise.
 */

const BACKEND_API_URL = process.env.BACKEND_API_URL || 'http://localhost:5000';
const INTERNAL_API_SECRET = process.env.INTERNAL_API_SECRET || '';
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:3000';

// Access tokens are cached at most this long, regardless of their expiry.
const MAX_CACHE_MS = 5 * 60_000;

/** @type {Map<string, { accessToken: string, tokenType: string, until: number }>} */
const cache = new Map();

export class NotConnectedError extends Error {
  constructor(serverName, message) {
    super(message || `The "${serverName}" integration is not connected.`);
    this.name = 'NotConnectedError';
    this.serverName = serverName;
  }
}

export function integrationsUrl() {
  return `${FRONTEND_URL.replace(/\/+$/, '')}/settings/integrations`;
}

/**
 * Human-readable instruction returned to the agent when an
 * integration is not usable, so it can tell the user what to do.
 */
export function connectInstruction(serverName, reason) {
  const base = `The "${serverName}" integration requires authorization.`;
  const detail = reason ? ` ${reason}` : '';
  return `${base}${detail} Ask the user to open ${integrationsUrl()} and connect "${serverName}", then retry.`;
}

/**
 * @param {string} serverName
 * @param {{ forceRefresh?: boolean }} [opts]
 * @returns {Promise<{ accessToken: string, tokenType: string }>}
 * @throws {NotConnectedError} when the user must (re)connect
 */
export async function getAccessToken(serverName, { forceRefresh = false } = {}) {
  const key = serverName;
  if (!forceRefresh) {
    const hit = cache.get(key);
    if (hit && hit.until > Date.now()) return hit;
  }
  cache.delete(key);

  const url = new URL('/api/internal/mcp/token', BACKEND_API_URL);
  url.searchParams.set('server', serverName);
  if (forceRefresh) url.searchParams.set('forceRefresh', '1');

  let res;
  try {
    res = await fetch(url, {
      headers: { 'X-Internal-Secret': INTERNAL_API_SECRET },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new Error(`Backend unreachable while fetching OAuth token: ${err.message}`);
  }

  const data = await res.json().catch(() => ({}));

  if (res.status === 404 || (res.status === 401 && data.error === 'reauthorize_required')) {
    throw new NotConnectedError(
      serverName,
      data.error === 'reauthorize_required'
        ? `The previous authorization expired or was revoked (${data.message || 'reauthorize required'}).`
        : undefined,
    );
  }
  if (res.status === 401) {
    // Not a user problem: the backend rejected *our* internal secret.
    throw new Error(
      'Backend rejected the MCP proxy internal API call (INTERNAL_API_SECRET mismatch or unset).',
    );
  }
  if (!res.ok) {
    throw new Error(data.message || data.error || `Backend returned ${res.status}`);
  }

  const expiresAt = data.expiresAt ? new Date(data.expiresAt).getTime() : Infinity;
  const entry = {
    accessToken: data.accessToken,
    tokenType: data.tokenType || 'Bearer',
    until: Math.min(Date.now() + MAX_CACHE_MS, expiresAt - 30_000),
  };
  cache.set(key, entry);
  return entry;
}

export function invalidateToken(serverName) {
  cache.delete(serverName);
}
