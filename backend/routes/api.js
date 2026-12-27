import { Elysia } from "elysia";
import {
  listDirectory,
  readFile as readContainerFile,
  writeFile as writeContainerFile,
} from "../utils/containerFiles.js";
import Docker from "dockerode";
import { z } from "zod";
import Conversation from "../models/Conversation.js";
import Connection from "../models/Connection.js";
import {
  resolveAgentForNewConversation,
  findEnabledAgentByName,
  startConversationForAgent,
} from "../utils/conversationFactory.js";
import { resolveConversationAgent } from "../utils/agents.js";
import { destroyConversation } from "../tools/conversation/destroy.js";
import {
  streamPrompt,
  sendPrompt,
  getContainerStatus,
  getSessionMessages,
  getSessionStatuses,
  executeCommand,
  abortSession,
  getProviders,
  getAgents,
  getSessionInfo,
  replyToQuestion,
  rejectQuestion,
  replyToPermission,
} from "../utils/opencodeContainer.js";
import { execInContainer, gitExec } from "../utils/containerExec.js";
import {
  createPullRequest as createBitbucketPR,
  listWorkspaceMembers,
} from "../utils/attlasian/bitbucket.js";
import {
  createPullRequest as createGithubPR,
  listCollaborators as listGithubCollaborators,
} from "../utils/github/github.js";
import { broadcast } from "../ws.js";
import { addJobToQueue } from "../queue/config.js";

const docker = new Docker();

// ─── Zod Schemas ──────────────────────────────────────────────────────────────

const OBJECT_ID_RE = /^[a-fA-F0-9]{24}$/;

const createConversationBody = z
  .object({
    title: z.string().max(200).optional(),
    // The agent to run the conversation with
    agent: z.string().regex(OBJECT_ID_RE, "Invalid agent ID format.").optional(),
    // Legacy: a repository resource (and optionally its connection), mapped to
    // the repository's agent. `subResource`/`repository` are the pre-rename names.
    resource: z.string().regex(OBJECT_ID_RE, "Invalid resource ID format.").optional(),
    subResource: z.string().regex(OBJECT_ID_RE, "Invalid resource ID format.").optional(),
    connection: z.string().regex(OBJECT_ID_RE, "Invalid connection ID format.").optional(),
    repository: z.string().regex(OBJECT_ID_RE, "Invalid connection ID format.").optional(),
  })
  .refine((b) => b.agent || b.resource || b.subResource, {
    message: "agent is required",
    path: ["agent"],
  });

const searchConversationsQuery = z.object({
  q: z.string().max(200).optional(),
});

const sendMessageBody = z.object({
  content: z.string().min(1, "Content is required.").max(50000),
  model: z
    .object({
      providerID: z.string(),
      modelID: z.string(),
    })
    .optional(),
  agent: z.string().optional(),
  files: z
    .array(
      z.object({
        fileId: z.string(),
        filename: z.string(),
        contentType: z.string(),
        size: z.number(),
      }),
    )
    .optional(),
});

const promptBody = z.object({
  content: z.string().min(1, "Content is required.").max(50000),
  model: z
    .object({
      providerID: z.string(),
      modelID: z.string(),
    })
    .optional(),
  agent: z.string().optional(),
});

const commandBody = z.object({
  command: z.string().min(1, "Command is required."),
  arguments: z.record(z.unknown()).optional(),
});

const replyToQuestionBody = z.object({
  answers: z.array(z.array(z.string())),
});

const replyToPermissionBody = z.object({
  reply: z.enum(["once", "always", "reject"]),
  message: z.string().optional(),
});

const generateMessageBody = z.object({
  diff: z.string().min(1, "Diff is required."),
});

const commitPushBody = z.object({
  branchName: z
    .string()
    .min(1, "Branch name is required.")
    .max(250)
    .regex(
      /^[a-zA-Z0-9._\-/]+$/,
      "Invalid branch name. Use only alphanumeric characters, dots, hyphens, underscores, and slashes.",
    ),
  commitMessage: z.string().min(1, "Commit message is required.").max(5000),
});

const renameConversationBody = z.object({
  title: z.string().min(1, "Title is required.").max(200).trim(),
});

const createPrBody = z.object({
  title: z.string().min(1, "Title is required.").max(500),
  description: z.string().max(5000).optional().default(""),
  sourceBranch: z.string().min(1, "Source branch is required.").max(250),
  reviewers: z
    .array(z.string().min(1, "Reviewer UUID must not be empty."))
    .max(20, "Maximum 20 reviewers allowed.")
    .optional()
    .default([]),
});

// ─── Helper: validate ObjectId param ──────────────────────────────────────────

function validateObjectId(id) {
  return OBJECT_ID_RE.test(id);
}

/**
 * Return the running container ID of a conversation, or set a 503 and return null.
 */
function runningContainerId(conversation, set) {
  if (
    conversation.environment?.status !== "running" ||
    !conversation.environment?.container
  ) {
    set.status = 503;
    return null;
  }
  return conversation.environment.container;
}

/**
 * Map a file-operation error to an HTTP response.
 */
function fileRouteError(err, set, logPrefix) {
  if (!err?.status || err.status >= 500) console.error(`${logPrefix}:`, err);
  set.status = err?.status || 500;
  return { error: err?.message || "Internal error" };
}

async function loadConversation(conversationId, set) {
  if (!OBJECT_ID_RE.test(conversationId)) {
    set.status = 400;
    return null;
  }
  const conversation = await Conversation.findById(conversationId);
  if (!conversation) {
    set.status = 404;
    return null;
  }
  return conversation;
}

// ─── Router ───────────────────────────────────────────────────────────────────

const router = new Elysia({ prefix: "/api" })

  // Create new conversation (runs with an agent)
  .post("/conversations", async ({ body, set }) => {
    const parsed = createConversationBody.safeParse(body);
    if (!parsed.success) {
      set.status = 400;
      return { error: parsed.error.flatten() };
    }

    try {
      const { title, agent: agentId } = parsed.data;
      const { agent, error } = await resolveAgentForNewConversation({
        agent: agentId,
        connection: parsed.data.connection || parsed.data.repository,
        resource: parsed.data.resource || parsed.data.subResource,
      });
      if (error) {
        set.status = error.status;
        return { error: error.message };
      }

      return await startConversationForAgent({
        agent,
        title,
      });
    } catch (err) {
      set.status = 500;
      return { error: err.message };
    }
  })

  // Create conversation by agent name (used by /start#<name> links).
  // Repository names are matched too so legacy links keep working.
  .post("/conversations/start-by-name", async ({ body, set }) => {
    const { name } = body || {};
    if (!name || typeof name !== "string" || !name.trim()) {
      set.status = 400;
      return { error: "Agent name is required." };
    }

    try {
      const agent = await findEnabledAgentByName(name);
      if (!agent) {
        set.status = 404;
        return { error: "agent-not-found" };
      }

      return await startConversationForAgent({ agent });
    } catch (err) {
      set.status = 500;
      return { error: err.message };
    }
  })

  // Search conversations
  .get("/conversations/search", async ({ query, set }) => {
    const parsed = searchConversationsQuery.safeParse(query);
    if (!parsed.success) {
      set.status = 400;
      return { error: parsed.error.flatten() };
    }

    try {
      const { q } = parsed.data;
      if (!q || !q.trim()) {
        return [];
      }
      const conversations = await Conversation.find({
        title: { $regex: q.trim(), $options: "i" },
      })
        .sort({ createdAt: -1 })
        .populate("resource", "name")
        .populate("agent", "name");
      return conversations;
    } catch (err) {
      set.status = 500;
      return { error: err.message };
    }
  })

  // Get all conversations
  .get("/conversations", async ({ set }) => {
    try {
      const conversations = await Conversation.find()
        .sort({ createdAt: -1 })
        .populate("resource", "name")
        .populate("agent", "name");

      // Fetch session statuses for running conversations (busy/idle)
      let statusMap = {};
      try {
        statusMap = await getSessionStatuses(conversations);
      } catch (err) {
        console.error("Error fetching session statuses:", err.message);
      }

      // Enrich each conversation with sessionStatus and hasUnread
      const enriched = conversations.map((conv) => {
        const obj = conv.toObject();
        const convId = conv._id.toString();

        // Session status: "busy", "idle", or null
        obj.sessionStatus = statusMap[convId] || null;

        if (conv.lastReadAt) {
          obj.hasUnread = conv.updatedAt > conv.lastReadAt;
        } else {
          // Never read: unread only if conversation has been updated since creation
          // (i.e., there has been activity beyond the initial creation)
          const createdMs = conv.createdAt?.getTime() || 0;
          const updatedMs = conv.updatedAt?.getTime() || 0;
          obj.hasUnread = updatedMs - createdMs > 1000; // >1s delta means real activity
        }

        return obj;
      });

      return enriched;
    } catch (err) {
      set.status = 500;
      return { error: err.message };
    }
  })

  // Get conversation details
  .get("/conversations/:id", async ({ params, set }) => {
    if (!validateObjectId(params.id)) {
      set.status = 400;
      return { error: "Invalid ID format" };
    }

    try {
      let conversation = await Conversation.findById(params.id)
        .populate("resource", "name")
        .populate("agent", "name");
      if (!conversation) {
        set.status = 404;
        return { error: "Conversation not found" };
      }

      // Reconcile container status: if stored as "running", verify against
      // actual Docker state and update MongoDB if the container has stopped.
      if (conversation.environment?.status === "running") {
        const reconciledStatus = await getContainerStatus(params.id);

        if (reconciledStatus.containerStatus !== "running") {
          // Status was corrected in MongoDB by getContainerStatus — reload
          conversation = await Conversation.findById(params.id)
            .populate("resource", "name")
            .populate("agent", "name");
        }
      }

      return conversation;
    } catch (err) {
      set.status = 500;
      return { error: err.message };
    }
  })

  // Get messages for a conversation (from OpenCode session)
  .get("/conversations/:id/messages", async ({ params, set }) => {
    if (!validateObjectId(params.id)) {
      set.status = 400;
      return { error: "Invalid ID format" };
    }

    try {
      const conversation = await Conversation.findById(params.id);
      if (!conversation) {
        set.status = 404;
        return { error: "Conversation not found" };
      }

      // Auto-restart stopped/errored containers when user opens the conversation
      const envStatus = conversation.environment?.status;
      if (envStatus === "stopped" || envStatus === "error") {
        conversation.environment = {
          ...conversation.environment,
          status: "starting",
          statusChangedAt: new Date(),
          errorMessage: null,
        };
        await conversation.save();
        broadcast("conversation.environment.status", {
          conversationId: params.id,
          status: "starting",
        });
        await addJobToQueue("conversations", "restart-conversation", {
          conversationId: params.id,
          agentId: conversation.agent ? conversation.agent.toString() : null,
        });
      }

      let messages = [];

      if (
        conversation.environment?.opencodeUrl &&
        conversation.environment?.status === "running"
      ) {
        try {
          const opencodeMessages = await getSessionMessages(params.id);
          messages = opencodeMessages || [];
        } catch (err) {
          console.log("Could not fetch messages from OpenCode:", err.message);
        }
      }

      // Reading messages should not count as new activity.
      await Conversation.updateOne(
        { _id: params.id },
        { $max: { lastReadAt: new Date() } },
        { timestamps: false },
      );

      return messages;
    } catch (err) {
      set.status = 500;
      return { error: err.message };
    }
  })

  // Rename conversation
  .patch("/conversations/:id", async ({ params, body, set }) => {
    if (!validateObjectId(params.id)) {
      set.status = 400;
      return { error: "Invalid ID format" };
    }

    const parsed = renameConversationBody.safeParse(body);
    if (!parsed.success) {
      set.status = 400;
      return { error: parsed.error.errors.map((e) => e.message).join(", ") };
    }

    try {
      const conversation = await Conversation.findByIdAndUpdate(
        params.id,
        { title: parsed.data.title },
        { new: true },
      );
      if (!conversation) {
        set.status = 404;
        return { error: "Conversation not found" };
      }
      return conversation;
    } catch (err) {
      set.status = 500;
      return { error: err.message };
    }
  })

  // Delete conversation (soft-delete + async container cleanup)
  .delete("/conversations/:id", async ({ params, set }) => {
    if (!validateObjectId(params.id)) {
      set.status = 400;
      return { error: "Invalid ID format" };
    }

    try {
      // Soft-delete immediately for instant UI feedback
      // Uses mongoose-delete plugin: sets deleted=true, deletedAt, deletedBy
      const conversation = await Conversation.findById(params.id);
      if (!conversation) {
        set.status = 404;
        return { error: "Conversation not found" };
      }

      await conversation.delete();

      // Enqueue async container cleanup job
      await destroyConversation(params.id);

      return { success: true };
    } catch (err) {
      set.status = 500;
      return { error: err.message };
    }
  })

  // Send message and get AI response (streaming via OpenCode agent)
  .post("/conversations/:id/messages", async ({ params, body, set }) => {
    console.log("Handler triggered");

    if (!validateObjectId(params.id)) {
      set.status = 400;
      return { error: "Invalid ID format" };
    }

    const parsed = sendMessageBody.safeParse(body);
    if (!parsed.success) {
      set.status = 400;
      return { error: parsed.error.flatten() };
    }

    console.log("Validation success");

    const { content, model, agent, files } = parsed.data;
    const conversationId = params.id;

    // Check if container is ready
    const status = await getContainerStatus(conversationId);

    console.log("Container status", status.containerStatus);

    if (status.containerStatus !== "running") {
      set.status = 503;
      return {
        error: "Container not ready",
        status: status.containerStatus,
        message:
          status.errorMessage ||
          "Container is not in running state. Please wait for the conversation environment to be ready.",
      };
    }

    console.log("Server healthy", status.serverHealthy);

    if (!status.serverHealthy) {
      set.status = 503;
      return {
        error: "OpenCode server not healthy",
        healthCheckError: status.healthCheckError,
      };
    }

    // AbortController lets us tear down the SSE subscription to the OpenCode
    // container when the client disconnects or the stream ends.
    const streamAbortController = new AbortController();

    // Stream events from OpenCode agent via SSE
    let streamClosed = false;
    const stream = new ReadableStream({
      async start(controller) {
        const safeEnqueue = (chunk) => {
          if (!streamClosed) controller.enqueue(chunk);
        };
        const safeClose = () => {
          if (!streamClosed) {
            streamClosed = true;
            controller.close();
          }
        };

        try {
          const eventStream = streamPrompt(conversationId, content, {
            model,
            agent,
            files,
            signal: streamAbortController.signal,
          });

          for await (const event of eventStream) {
            safeEnqueue(`data: ${JSON.stringify(event)}\n\n`);
          }

          safeEnqueue(`data: ${JSON.stringify({ type: "done" })}\n\n`);
          safeClose();
        } catch (err) {
          console.error("Error:", err);
          if (!streamClosed) {
            streamClosed = true;
            controller.enqueue(
              `data: ${JSON.stringify({ type: "error", error: err.message })}\n\n`,
            );
            controller.close();
          }
        }
      },
      cancel() {
        streamClosed = true;
        // Client disconnected — abort the SSE subscription so the generator
        // and all underlying fetch connections are cleaned up immediately.
        streamAbortController.abort();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  })

  // ============================================================================
  // OpenCode Agent Control Endpoints
  // Additional endpoints for agent management (status, commands, abort)
  // ============================================================================

  /**
   * Reply to a question asked by the OpenCode agent
   * POST /conversations/:id/question/:requestId/reply
   * Body: { answers: Array<Array<string>> }
   */
  .post(
    "/conversations/:id/question/:requestId/reply",
    async ({ params, body, set }) => {
      if (!validateObjectId(params.id)) {
        set.status = 400;
        return { error: "Invalid ID format" };
      }

      const parsed = replyToQuestionBody.safeParse(body);
      if (!parsed.success) {
        set.status = 400;
        return { error: parsed.error.flatten() };
      }

      try {
        const { id: conversationId, requestId } = params;
        const { answers } = parsed.data;

        // Check if container is ready
        const status = await getContainerStatus(conversationId);
        if (status.containerStatus !== "running" || !status.serverHealthy) {
          set.status = 503;
          return {
            error: "Agent not available",
            containerStatus: status.containerStatus,
            serverHealthy: status.serverHealthy,
          };
        }

        const result = await replyToQuestion(
          conversationId,
          requestId,
          answers,
        );
        return { success: true, data: result };
      } catch (err) {
        console.error("Error replying to question:", err);
        set.status = 500;
        return { error: err.message };
      }
    },
  )

  /**
   * Reject (dismiss) a question asked by the OpenCode agent
   * POST /conversations/:id/question/:requestId/reject
   */
  .post(
    "/conversations/:id/question/:requestId/reject",
    async ({ params, set }) => {
      if (!validateObjectId(params.id)) {
        set.status = 400;
        return { error: "Invalid ID format" };
      }

      try {
        const { id: conversationId, requestId } = params;

        // Check if container is ready
        const status = await getContainerStatus(conversationId);
        if (status.containerStatus !== "running" || !status.serverHealthy) {
          set.status = 503;
          return {
            error: "Agent not available",
            containerStatus: status.containerStatus,
            serverHealthy: status.serverHealthy,
          };
        }

        const result = await rejectQuestion(conversationId, requestId);
        return { success: true, data: result };
      } catch (err) {
        console.error("Error rejecting question:", err);
        set.status = 500;
        return { error: err.message };
      }
    },
  )

  /**
   * Reply to a permission request from the OpenCode agent
   * POST /conversations/:id/permission/:requestId/reply
   * Body: { reply: "once" | "always" | "reject", message?: string }
   */
  .post(
    "/conversations/:id/permission/:requestId/reply",
    async ({ params, body, set }) => {
      if (!validateObjectId(params.id)) {
        set.status = 400;
        return { error: "Invalid ID format" };
      }

      const parsed = replyToPermissionBody.safeParse(body);
      if (!parsed.success) {
        set.status = 400;
        return { error: parsed.error.flatten() };
      }

      try {
        const { id: conversationId, requestId } = params;
        const { reply, message } = parsed.data;

        // Check if container is ready
        const status = await getContainerStatus(conversationId);
        if (status.containerStatus !== "running" || !status.serverHealthy) {
          set.status = 503;
          return {
            error: "Agent not available",
            containerStatus: status.containerStatus,
            serverHealthy: status.serverHealthy,
          };
        }

        const result = await replyToPermission(
          conversationId,
          requestId,
          reply,
          message,
        );
        return { success: true, data: result };
      } catch (err) {
        console.error("Error replying to permission:", err);
        set.status = 500;
        return { error: err.message };
      }
    },
  )

  // ============================================================================
  // OpenCode Container Data Endpoints
  // Endpoints for querying container state: providers, agents, session info
  // ============================================================================

  /**
   * Get available providers and models from the conversation's container
   * GET /conversations/:id/providers
   */
  .get("/conversations/:id/providers", async ({ params, set }) => {
    if (!validateObjectId(params.id)) {
      set.status = 400;
      return { error: "Invalid ID format" };
    }

    try {
      const conversationId = params.id;

      // Check if container is ready
      const status = await getContainerStatus(conversationId);
      if (status.containerStatus !== "running" || !status.serverHealthy) {
        set.status = 503;
        return {
          error: "Container not ready",
          containerStatus: status.containerStatus,
          serverHealthy: status.serverHealthy,
        };
      }

      const providers = await getProviders(conversationId);
      return providers;
    } catch (err) {
      console.error("Error getting providers:", err);
      set.status = 500;
      return { error: err.message };
    }
  })

  /**
   * Get available agents from the conversation's container
   * GET /conversations/:id/agents
   */
  .get("/conversations/:id/agents", async ({ params, set }) => {
    if (!validateObjectId(params.id)) {
      set.status = 400;
      return { error: "Invalid ID format" };
    }

    try {
      const conversationId = params.id;

      // Check if container is ready
      const status = await getContainerStatus(conversationId);
      if (status.containerStatus !== "running" || !status.serverHealthy) {
        set.status = 503;
        return {
          error: "Container not ready",
          containerStatus: status.containerStatus,
          serverHealthy: status.serverHealthy,
        };
      }

      const agents = await getAgents(conversationId);
      return agents;
    } catch (err) {
      console.error("Error getting agents:", err);
      set.status = 500;
      return { error: err.message };
    }
  })

  /**
   * Get session info (repo name, context window usage, cost)
   * GET /conversations/:id/session-info
   */
  .get("/conversations/:id/session-info", async ({ params, set }) => {
    if (!validateObjectId(params.id)) {
      set.status = 400;
      return { error: "Invalid ID format" };
    }

    try {
      const conversationId = params.id;
      const info = await getSessionInfo(conversationId);
      return info;
    } catch (err) {
      console.error("Error getting session info:", err);
      set.status = 500;
      return { error: err.message };
    }
  })

  /**
   * Get available services for a conversation's running container
   * Joins the agent's service definitions with live Docker port mappings
   * GET /conversations/:id/services
   */
  .get("/conversations/:id/services", async ({ params, set }) => {
    if (!validateObjectId(params.id)) {
      set.status = 400;
      return { error: "Invalid ID format" };
    }

    try {
      const conversationId = params.id;

      const conversation = await Conversation.findById(conversationId);
      if (!conversation) {
        set.status = 404;
        return { error: "Conversation not found" };
      }

      // Container must be running
      if (
        conversation.environment?.status !== "running" ||
        !conversation.environment?.container
      ) {
        return { services: [] };
      }

      // Service port definitions come from the conversation's agent
      const agent = await resolveConversationAgent(conversation);
      const rearchServices = agent?.services || [];

      if (rearchServices.length === 0) {
        return { services: [] };
      }

      // Inspect the running Docker container to get actual port mappings
      let ports;
      try {
        const container = docker.getContainer(
          conversation.environment.container,
        );
        const containerInfo = await container.inspect();
        ports = containerInfo.NetworkSettings.Ports || {};
      } catch (dockerError) {
        console.error("Error inspecting container:", dockerError.message);
        return { services: [] };
      }

      // Join service definitions with live port mappings.
      // The icon is now stored directly on each service entry; fall back to "Widgets".
      const services = rearchServices
        .map((service) => {
          const portKey = `${service.internalPort}/tcp`;
          const bindings = ports[portKey];
          const hostPort = bindings?.[0]?.HostPort
            ? parseInt(bindings[0].HostPort, 10)
            : null;

          if (!hostPort) return null;

          return {
            label: service.label,
            icon: service.icon || "Widgets",
            internalPort: service.internalPort,
            hostPort,
            url: `http://localhost:${hostPort}`,
          };
        })
        .filter(Boolean);

      return { services };
    } catch (err) {
      console.error("Error getting services:", err);
      set.status = 500;
      return { error: err.message };
    }
  })

  // ============================================================================
  // Repository Files Endpoints (sidebar "Files" panel)
  // ============================================================================

  /**
   * List a directory of the repository inside the conversation's container
   * GET /conversations/:id/files?path=<relative directory>
   */
  .get(
    "/conversations/:id/files",
    async ({ params, query, set }) => {
      const conversation = await loadConversation(params.id, set);
      if (!conversation) return { error: "Not found" };

      const containerId = runningContainerId(conversation, set);
      if (!containerId) return { error: "Container not running" };

      try {
        const relPath = typeof query?.path === "string" ? query.path : "";
        const entries = await listDirectory(containerId, relPath);
        return { path: relPath, entries };
      } catch (err) {
        return fileRouteError(err, set, "Error listing files");
      }
    },
  )

  /**
   * Read a text file of the repository inside the conversation's container
   * GET /conversations/:id/files/content?path=<relative file>
   */
  .get(
    "/conversations/:id/files/content",
    async ({ params, query, set }) => {
      const conversation = await loadConversation(params.id, set);
      if (!conversation) return { error: "Not found" };

      const containerId = runningContainerId(conversation, set);
      if (!containerId) return { error: "Container not running" };

      if (typeof query?.path !== "string" || !query.path) {
        set.status = 400;
        return { error: "Path is required" };
      }

      try {
        return await readContainerFile(containerId, query.path);
      } catch (err) {
        return fileRouteError(err, set, "Error reading file");
      }
    },
  )

  /**
   * Write a text file of the repository inside the conversation's container
   * PUT /conversations/:id/files/content
   * Body: { path: string, content: string }
   */
  .put(
    "/conversations/:id/files/content",
    async ({ params, body, set }) => {
      const conversation = await loadConversation(params.id, set);
      if (!conversation) return { error: "Not found" };

      const containerId = runningContainerId(conversation, set);
      if (!containerId) return { error: "Container not running" };

      if (typeof body?.path !== "string" || !body.path) {
        set.status = 400;
        return { error: "Path is required" };
      }
      if (typeof body?.content !== "string") {
        set.status = 400;
        return { error: "Content must be a string" };
      }

      try {
        return await writeContainerFile(containerId, body.path, body.content);
      } catch (err) {
        return fileRouteError(err, set, "Error writing file");
      }
    },
  )

  // ============================================================================
  // Git Operations Endpoints
  // Commit, push, and create pull requests from container changes
  // ============================================================================

  /**
   * Get changed files with line counts from inside a conversation's container
   * Returns per-file additions/deletions (lightweight, suitable for polling)
   * GET /conversations/:id/git-files
   */
  .get("/conversations/:id/git-files", async ({ params, set }) => {
    if (!validateObjectId(params.id)) {
      set.status = 400;
      return { error: "Invalid ID format" };
    }

    try {
      const conversationId = params.id;

      const conversation = await Conversation.findById(conversationId);
      if (!conversation) {
        set.status = 404;
        return { error: "Conversation not found" };
      }

      if (
        conversation.environment?.status !== "running" ||
        !conversation.environment?.container
      ) {
        return { files: [] };
      }

      const containerId = conversation.environment.container;

      // git diff --numstat HEAD shows: additions \t deletions \t filename
      // for tracked files with changes
      const [numstatResult, untrackedResult] = await Promise.all([
        gitExec(containerId, "diff --numstat HEAD"),
        gitExec(containerId, "ls-files --others --exclude-standard"),
      ]);

      const files = [];

      // Parse numstat output for tracked changed files
      if (numstatResult.exitCode === 0 && numstatResult.stdout) {
        for (const line of numstatResult.stdout.split("\n").filter(Boolean)) {
          const parts = line.split("\t");
          if (parts.length >= 3) {
            const added = parts[0] === "-" ? 0 : parseInt(parts[0], 10) || 0;
            const deleted = parts[1] === "-" ? 0 : parseInt(parts[1], 10) || 0;
            const filename = parts.slice(2).join("\t"); // filenames can contain tabs
            files.push({ filename, added, deleted });
          }
        }
      }

      // Count lines for untracked (new) files
      if (untrackedResult.exitCode === 0 && untrackedResult.stdout) {
        const untrackedFiles = untrackedResult.stdout
          .split("\n")
          .filter(Boolean);
        for (const filename of untrackedFiles.slice(0, 50)) {
          try {
            const wcResult = await execInContainer(
              containerId,
              `wc -l < "${filename}"`,
            );
            const lineCount =
              wcResult.exitCode === 0 ? parseInt(wcResult.stdout, 10) || 0 : 0;
            files.push({ filename, added: lineCount, deleted: 0, isNew: true });
          } catch {
            files.push({ filename, added: 0, deleted: 0, isNew: true });
          }
        }
      }

      return { files };
    } catch (err) {
      console.error("Error getting git files:", err);
      set.status = 500;
      return { error: err.message };
    }
  })

  /**
   * Get the git diff from inside a conversation's container
   * Returns the working tree diff (uncommitted changes)
   * GET /conversations/:id/git-diff
   */
  .get("/conversations/:id/git-diff", async ({ params, set }) => {
    if (!validateObjectId(params.id)) {
      set.status = 400;
      return { error: "Invalid ID format" };
    }

    try {
      const conversationId = params.id;

      const conversation = await Conversation.findById(conversationId);
      if (!conversation) {
        set.status = 404;
        return { error: "Conversation not found" };
      }

      if (
        conversation.environment?.status !== "running" ||
        !conversation.environment?.container
      ) {
        set.status = 503;
        return { error: "Container not running" };
      }

      const containerId = conversation.environment.container;

      // Get both staged and unstaged diff, plus untracked files
      const [diffResult, untrackedResult, statusResult] = await Promise.all([
        gitExec(containerId, "diff HEAD"),
        gitExec(containerId, "ls-files --others --exclude-standard"),
        gitExec(containerId, "status --porcelain"),
      ]);

      // For untracked files, get their content as a pseudo-diff
      let untrackedDiff = "";
      if (untrackedResult.exitCode === 0 && untrackedResult.stdout) {
        const untrackedFiles = untrackedResult.stdout
          .split("\n")
          .filter(Boolean);
        for (const file of untrackedFiles.slice(0, 50)) {
          // Limit to 50 files
          try {
            const contentResult = await execInContainer(
              containerId,
              `cat "${file}"`,
            );
            if (contentResult.exitCode === 0) {
              const lines = contentResult.stdout.split("\n");
              untrackedDiff += `\ndiff --git a/${file} b/${file}\nnew file mode 100644\n--- /dev/null\n+++ b/${file}\n@@ -0,0 +1,${lines.length} @@\n`;
              untrackedDiff += lines.map((l) => `+${l}`).join("\n") + "\n";
            }
          } catch {
            // Skip files we can't read
          }
        }
      }

      const fullDiff = (diffResult.stdout || "") + untrackedDiff;

      return {
        diff: fullDiff,
        status: statusResult.stdout || "",
        hasChanges: !!statusResult.stdout?.trim(),
      };
    } catch (err) {
      console.error("Error getting git diff:", err);
      set.status = 500;
      return { error: err.message };
    }
  })

  /**
   * Get the diff for a single file inside a conversation's container
   * Returns original (HEAD) and modified (working tree) content for Monaco DiffEditor
   * POST /conversations/:id/git-diff-file
   * Body: { filename: string }
   */
  .post(
    "/conversations/:id/git-diff-file",
    async ({ params, body, set }) => {
      if (!validateObjectId(params.id)) {
        set.status = 400;
        return { error: "Invalid ID format" };
      }

      try {
        const conversationId = params.id;
        const filename = body?.filename;

        if (!filename) {
          set.status = 400;
          return { error: "Filename is required" };
        }

        const conversation = await Conversation.findById(conversationId);
        if (!conversation) {
          set.status = 404;
          return { error: "Conversation not found" };
        }

        if (
          conversation.environment?.status !== "running" ||
          !conversation.environment?.container
        ) {
          set.status = 503;
          return { error: "Container not running" };
        }

        const containerId = conversation.environment.container;

        // Detect language from extension
        const ext = filename.split(".").pop().toLowerCase();
        const languageMap = {
          js: "javascript",
          jsx: "javascript",
          ts: "typescript",
          tsx: "typescript",
          py: "python",
          rb: "ruby",
          java: "java",
          go: "go",
          rs: "rust",
          cpp: "cpp",
          cc: "cpp",
          c: "c",
          h: "c",
          cs: "csharp",
          html: "html",
          htm: "html",
          xml: "xml",
          json: "json",
          yaml: "yaml",
          yml: "yaml",
          toml: "toml",
          md: "markdown",
          sh: "shell",
          bash: "shell",
          zsh: "shell",
          css: "css",
          scss: "scss",
          sass: "scss",
          less: "less",
          sql: "sql",
          php: "php",
          swift: "swift",
          kt: "kotlin",
          kts: "kotlin",
          dockerfile: "dockerfile",
          tf: "hcl",
          hcl: "hcl",
        };
        const language = languageMap[ext] || "plaintext";

        // Check if this is a new (untracked) file
        const untrackedResult = await gitExec(
          containerId,
          `ls-files --others --exclude-standard "${filename}"`,
        );
        const isNew =
          untrackedResult.exitCode === 0 &&
          untrackedResult.stdout.trim().length > 0;

        // Check if this is a deleted file
        const statusResult = await gitExec(
          containerId,
          `status --porcelain "${filename}"`,
        );
        const statusLine = statusResult.stdout?.trim() || "";
        const isDeleted =
          statusLine.startsWith("D") || statusLine.startsWith(" D");

        let original = "";
        let modified = "";

        if (isNew) {
          // New untracked file: original is empty, modified is current content
          original = "";
          const contentResult = await execInContainer(
            containerId,
            `cat "${filename}"`,
          );
          if (contentResult.exitCode === 0) {
            // Check for binary content
            if (contentResult.stdout.includes("\0")) {
              return {
                original: "",
                modified: "",
                filename,
                language,
                isBinary: true,
              };
            }
            modified = contentResult.stdout;
          }
        } else if (isDeleted) {
          // Deleted file: original is HEAD content, modified is empty
          const headResult = await gitExec(
            containerId,
            `show HEAD:"${filename}"`,
          );
          if (headResult.exitCode === 0) {
            original = headResult.stdout;
          }
          modified = "";
        } else {
          // Modified tracked file: get both HEAD and working tree versions
          const [headResult, currentResult] = await Promise.all([
            gitExec(containerId, `show HEAD:"${filename}"`),
            execInContainer(containerId, `cat "${filename}"`),
          ]);

          if (headResult.exitCode === 0) {
            if (headResult.stdout.includes("\0")) {
              return {
                original: "",
                modified: "",
                filename,
                language,
                isBinary: true,
              };
            }
            original = headResult.stdout;
          }
          if (currentResult.exitCode === 0) {
            modified = currentResult.stdout;
          }
        }

        return { original, modified, filename, language, isBinary: false };
      } catch (err) {
        console.error("Error getting file diff:", err);
        set.status = 500;
        return { error: err.message };
      }
    },
  )

  /**
   * Commit and push changes from inside the container to a new branch
   * POST /conversations/:id/git-commit-push
   * Body: { branchName: string, commitMessage: string }
   */
  .post(
    "/conversations/:id/git-commit-push",
    async ({ params, body, set }) => {
      if (!validateObjectId(params.id)) {
        set.status = 400;
        return { error: "Invalid ID format" };
      }

      const parsed = commitPushBody.safeParse(body);
      if (!parsed.success) {
        set.status = 400;
        return { error: parsed.error.flatten() };
      }

      try {
        const conversationId = params.id;
        const { branchName, commitMessage } = parsed.data;

        const conversation = await Conversation.findById(conversationId);
        if (!conversation) {
          set.status = 404;
          return { error: "Conversation not found" };
        }

        if (
          conversation.environment?.status !== "running" ||
          !conversation.environment?.container
        ) {
          set.status = 503;
          return { error: "Container not running" };
        }

        const containerId = conversation.environment.container;

        // Step 1: Check there are actually changes
        const statusResult = await gitExec(containerId, "status --porcelain");
        if (statusResult.exitCode !== 0) {
          set.status = 500;
          return {
            error: "Failed to check git status",
            details: statusResult.stderr,
          };
        }
        if (!statusResult.stdout?.trim()) {
          set.status = 400;
          return { error: "No changes to commit" };
        }

        // Step 2: Create and checkout new branch
        const checkoutResult = await gitExec(
          containerId,
          `checkout -b "${branchName}"`,
        );
        if (checkoutResult.exitCode !== 0) {
          // Branch might already exist, try switching to it
          const switchResult = await gitExec(
            containerId,
            `checkout "${branchName}"`,
          );
          if (switchResult.exitCode !== 0) {
            set.status = 500;
            return {
              error: "Failed to create/switch to branch",
              details: checkoutResult.stderr || switchResult.stderr,
            };
          }
        }

        // Step 3: Stage all changes
        const addResult = await gitExec(containerId, "add -A");
        if (addResult.exitCode !== 0) {
          set.status = 500;
          return {
            error: "Failed to stage changes",
            details: addResult.stderr,
          };
        }

        // Step 4: Commit
        // Escape the commit message for shell safety
        const escapedMessage = commitMessage.replace(/'/g, "'\\''");
        const commitResult = await gitExec(
          containerId,
          `commit -m '${escapedMessage}'`,
        );
        if (commitResult.exitCode !== 0) {
          set.status = 500;
          return {
            error: "Failed to commit",
            details: commitResult.stderr,
          };
        }

        // Step 5: Push to origin
        const pushResult = await gitExec(
          containerId,
          `push origin "${branchName}"`,
          { timeout: 60000 },
        );
        if (pushResult.exitCode !== 0) {
          set.status = 500;
          return {
            error: "Failed to push",
            details: pushResult.stderr,
          };
        }

        return {
          success: true,
          branch: branchName,
          commitMessage,
          commitOutput: commitResult.stdout,
          pushOutput: pushResult.stdout,
        };
      } catch (err) {
        console.error("Error in git commit-push:", err);
        set.status = 500;
        return { error: err.message };
      }
    },
  )

  /**
   * Create a Bitbucket pull request for a conversation's pushed branch
   * POST /conversations/:id/create-pr
   * Body: { title: string, description?: string, sourceBranch: string }
   */
  .post("/conversations/:id/create-pr", async ({ params, body, set }) => {
    if (!validateObjectId(params.id)) {
      set.status = 400;
      return { error: "Invalid ID format" };
    }

    const parsed = createPrBody.safeParse(body);
    if (!parsed.success) {
      set.status = 400;
      return { error: parsed.error.flatten() };
    }

    try {
      const conversationId = params.id;
      const { title, description, sourceBranch, reviewers } = parsed.data;

      const conversation = await Conversation.findById(conversationId)
        .populate("connection")
        .populate("resource");

      if (!conversation) {
        set.status = 404;
        return { error: "Conversation not found" };
      }

      const connection = conversation.connection;
      const resource = conversation.resource;

      if (!connection || !resource) {
        set.status = 400;
        return {
          error: "Conversation has no linked repository",
        };
      }

      // Extract owner/workspace and repo slug from the resource fullName (e.g., "workspace/repo-slug")
      const fullName = resource.data?.fullName;
      if (!fullName || !fullName.includes("/")) {
        set.status = 400;
        return {
          error: "Cannot determine workspace/repo from resource",
        };
      }

      const [ownerOrWorkspace, repoSlug] = fullName.split("/");
      const destinationBranch = resource.data?.mainBranch || "main";

      let pr;
      if (connection.provider === "github") {
        pr = await createGithubPR(connection.data, ownerOrWorkspace, repoSlug, {
          title,
          description: description || "",
          sourceBranch,
          destinationBranch,
          reviewers,
        });
      } else {
        pr = await createBitbucketPR(
          connection.data,
          ownerOrWorkspace,
          repoSlug,
          {
            title,
            description: description || "",
            sourceBranch,
            destinationBranch,
            reviewers,
          },
        );
      }

      // Persist the PR record on the conversation
      await Conversation.findByIdAndUpdate(conversationId, {
        $push: {
          pullRequests: {
            url: pr.url,
            title: pr.title || title,
            sourceBranch,
            externalId: pr.id ? String(pr.id) : undefined,
            createdAt: new Date(),
          },
        },
      });

      return pr;
    } catch (err) {
      console.error("Error creating pull request:", err);
      set.status = 500;
      return { error: err.message };
    }
  })

  /**
   * List repository members/collaborators for reviewer selection.
   * Dispatches to the correct provider (Bitbucket workspace members or GitHub collaborators).
   * GET /conversations/:id/bitbucket-members (kept for backward compatibility)
   */
  .get(
    "/conversations/:id/bitbucket-members",
    async ({ params, query, set }) => {
      if (!validateObjectId(params.id)) {
        set.status = 400;
        return { error: "Invalid ID format" };
      }

      try {
        const conversation = await Conversation.findById(params.id)
          .populate("connection")
          .populate("resource");

        if (!conversation) {
          set.status = 404;
          return { error: "Conversation not found" };
        }

        const connection = conversation.connection;
        const resource = conversation.resource;

        if (!connection || !resource) {
          set.status = 400;
          return { error: "Conversation has no linked repository" };
        }

        const fullName = resource.data?.fullName;
        if (!fullName || !fullName.includes("/")) {
          set.status = 400;
          return {
            error: "Cannot determine workspace from resource",
          };
        }

        const [ownerOrWorkspace, repoSlug] = fullName.split("/");
        const search = query?.search?.trim() || "";

        let members;
        if (connection.provider === "github") {
          members = await listGithubCollaborators(
            connection.data,
            ownerOrWorkspace,
            repoSlug,
            { search },
          );
        } else {
          members = await listWorkspaceMembers(
            connection.data,
            ownerOrWorkspace,
            {
              search,
            },
          );
        }

        return { members };
      } catch (err) {
        console.error("Error listing members/collaborators:", err);
        set.status = 500;
        return { error: err.message };
      }
    },
  );

export default router;
