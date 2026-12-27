/**
 * Internal API routes for service-to-service communication.
 *
 * These routes are authenticated via a shared secret (X-Internal-Secret header)
 */

import { Elysia } from "elysia";
import Conversation from "../models/Conversation.js";
import {
  resolveAgentForNewConversation,
  startConversationForAgent,
} from "../utils/conversationFactory.js";
import { broadcast } from "../ws.js";
import { getAccessToken } from "../utils/mcp/credentials.js";

const INTERNAL_API_SECRET = process.env.INTERNAL_API_SECRET || "";

// ---------------------------------------------------------------------------
// Auth guard
// ---------------------------------------------------------------------------

function validateInternalSecret(request) {
  if (!INTERNAL_API_SECRET) {
    // No secret configured — reject all requests (fail closed)
    return false;
  }
  const header = request.headers.get
    ? request.headers.get("x-internal-secret")
    : request.headers["x-internal-secret"];
  return header === INTERNAL_API_SECRET;
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

const internalRoutes = new Elysia({ prefix: "/api/internal" })

  // Auth guard for all internal routes
  .onBeforeHandle(({ request, set }) => {
    if (!validateInternalSecret(request)) {
      set.status = 401;
      return { error: "Unauthorized" };
    }
  })

  /**
   * POST /api/internal/conversations
   *
   * Create a conversation (called by the MCP proxy).
   *
   * Body: { agentId, prompt?? }
   *       `resourceId` (a repository resource) and the pre-rename
   *       `subResourceId` are still accepted and mapped to the agent bound
   *       to that repository.
   * Returns: { _id, title }
   */
  .post("/conversations", async ({ body, set }) => {
    let { agentId, resourceId, subResourceId, prompt } =
      body || {};
    resourceId = resourceId || subResourceId;

    if (!agentId && !resourceId) {
      set.status = 400;
      return { error: "agentId is required" };
    }

    // Validate ObjectId format
    const OBJECT_ID_RE = /^[a-fA-F0-9]{24}$/;
    if (
      (agentId && !OBJECT_ID_RE.test(agentId)) ||
      (resourceId && !OBJECT_ID_RE.test(resourceId))
    ) {
      set.status = 400;
      return { error: "Invalid ID format" };
    }

    try {
      // Resolve the agent (a repository resource id maps to the repository's agent)
      const { agent, error } = await resolveAgentForNewConversation({
        agent: agentId,
        resource: resourceId,
      });
      if (error) {
        set.status = error.status;
        return { error: error.message };
      }

      const conversation = await startConversationForAgent({
        agent,
        initialPrompt: prompt || null,
      });

      // Populate names for the WS broadcast
      const populatedConv = await Conversation.findById(conversation._id)
        .populate("agent", "name")
        .populate("resource", "name")
        .lean();

      // Broadcast so all frontend clients see the new conversation
      broadcast("conversation.created", { conversation: populatedConv });

      return {
        _id: conversation._id.toString(),
        title: conversation.title,
      };
    } catch (err) {
      console.error("[internal] Error creating conversation:", err.message);
      set.status = 500;
      return { error: err.message };
    }
  })

  /**
   * GET /api/internal/mcp/token?server=&forceRefresh=
   *
   * Hands the MCP proxy a valid access token for an OAuth
   * MCP server, refreshing it transparently. `forceRefresh=1` is used after
   * the upstream rejected the current token.
   *
   * Returns: { accessToken, tokenType, expiresAt }
   * Errors:  404 { error: "not_connected" | "server_not_found" }
   *          401 { error: "reauthorize_required", message }
   *          502 { error: "refresh_failed", message }
   */
  .get("/mcp/token", async ({ query, set }) => {
    const { server, forceRefresh } = query || {};
    if (!server || !/^[a-zA-Z0-9_-]+$/.test(server)) {
      set.status = 400;
      return { error: "server is required" };
    }
    try {
      const token = await getAccessToken(server, {
        forceRefresh: forceRefresh === "1" || forceRefresh === "true",
      });
      return token;
    } catch (err) {
      switch (err.code) {
        case "not_connected":
        case "server_not_found":
          set.status = 404;
          return { error: err.code, message: err.message };
        case "reauthorize_required":
          set.status = 401;
          return { error: err.code, message: err.message };
        case "refresh_failed":
          set.status = 502;
          return { error: err.code, message: err.message };
        default:
          console.error("[internal] token error:", err);
          set.status = 500;
          return { error: "internal_error", message: err.message };
      }
    }
  });

export default internalRoutes;
