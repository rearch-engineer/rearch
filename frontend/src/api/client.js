import axios from "axios";
import config from "../config";

const API_BASE_URL = config.API_BASE_URL;

// Helper function to process SSE data events
const processSSEData = (
  data,
  onChunk,
  onToolCall,
  onDone,
  onError,
  onQuestion,
  onPermission,
) => {
  // Handle permission.asked events (agent needs permission for an action)
  if (data.type === "permission.asked") {
    if (onPermission) {
      onPermission({
        type: "permission.asked",
        requestId: data.requestId,
        sessionID: data.sessionID,
        permission: data.permission,
        patterns: data.patterns,
        metadata: data.metadata,
        always: data.always,
        tool: data.tool || null,
      });
    }
    return;
  }
  // Handle permission.replied events (permission was responded to, agent continues)
  if (data.type === "permission.replied") {
    if (onPermission) {
      onPermission({
        type: "permission.replied",
        requestId: data.requestId,
        sessionID: data.sessionID,
        reply: data.reply,
      });
    }
    return;
  }
  // Handle question.asked events (agent is asking the user a question)
  if (data.type === "question.asked") {
    if (onQuestion) {
      onQuestion({
        type: "question.asked",
        requestId: data.requestId,
        sessionID: data.sessionID,
        questions: data.questions,
        tool: data.tool || null,
        messageId: data.messageId,
      });
    }
    return;
  }
  // Handle question.replied events (question was answered, agent continues)
  if (data.type === "question.replied") {
    if (onQuestion) {
      onQuestion({
        type: "question.replied",
        requestId: data.requestId,
        answers: data.answers,
      });
    }
    return;
  }
  // Handle question.rejected events (question was dismissed)
  if (data.type === "question.rejected") {
    if (onQuestion) {
      onQuestion({
        type: "question.rejected",
        requestId: data.requestId,
      });
    }
    return;
  }
  // Handle message.part.delta events (incremental text streaming)
  if (data.type === "message.part.delta") {
    if (data.delta && data.field === "text") {
      onChunk(data.delta);
    }
  }
  // Handle message.part.updated events (streaming from OpenCode SDK)
  // The backend spreads event.properties, so structure is: { type, part, delta, ... }
  else if (data.type === "message.part.updated") {
    // Text part with delta - this is the streaming text
    if (data.part?.type === "text" && data.delta) {
      onChunk(data.delta);
    }
    // Tool part updates
    else if (data.part?.type === "tool") {
      onToolCall({ type: "tool-call", data: data.part });
    }
  }
  // Handle message.updated events (message metadata updates)
  else if (data.type === "message.updated") {
    // Message completed - could check data.info?.time?.completed
    if (data.info?.time?.completed) {
      // console.log("[SSE] Message completed");
    }
  }
  // Handle session.idle - session finished processing
  else if (data.type === "session.idle") {
    // console.log("[SSE] Session idle");
  }
  // Handle explicit done event from our backend wrapper
  else if (data.type === "done") {
    // console.log("[SSE] Done event");
    onDone(data.messageId || data.assistantMessageId);
  }
  // Handle response.complete from our backend wrapper
  else if (data.type === "response.complete") {
    // console.log("[SSE] Response complete");
    onDone(data.assistantMessageId, {
      contextUsage: data.contextUsage || null,
      cost: data.cost || null,
    });
  }
  // Handle tool-call events from backend
  else if (data.type === "tool-call") {
    onToolCall({ type: "tool-call", data: data.toolCall });
  }
  // Handle tool-result events from backend
  else if (data.type === "tool-result") {
    onToolCall({ type: "tool-result", data: data.toolResult });
  }
  // Handle errors
  else if (data.type === "error") {
    console.error("[SSE] Error event:", data.error);
    onError(data.error);
  } else if (data.type === "session.error") {
    const errorMsg = data.error?.data?.message || data.error || "Session error";
    console.error("[SSE] Session error:", errorMsg);
    onError(errorMsg);
  }
};

// Helper function to process SSE lines from a message
const processSSELines = (
  lines,
  onChunk,
  onToolCall,
  onDone,
  onError,
  onQuestion,
  onPermission,
) => {
  for (const line of lines) {
    if (line.startsWith("data: ")) {
      try {
        const data = JSON.parse(line.slice(6));
        processSSEData(
          data,
          onChunk,
          onToolCall,
          onDone,
          onError,
          onQuestion,
          onPermission,
        );
      } catch (parseError) {
        console.error("Error parsing SSE data:", parseError, line);
      }
    }
  }
};

// Helper function to handle SSE streaming response
const handleSSEStream = async (
  response,
  onChunk,
  onToolCall,
  onDone,
  onError,
  onQuestion,
  onPermission,
) => {
  // console.log("[SSE] Starting stream, response status:", response.status);

  if (!response.ok) {
    const errorText = await response.text();
    console.error("[SSE] Response not OK:", response.status, errorText);
    onError(`HTTP ${response.status}: ${errorText}`);
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      // console.log("[SSE] Stream done");
      break;
    }

    const chunk = decoder.decode(value, { stream: true });
    // console.log("[SSE] Raw chunk received:", chunk);
    buffer += chunk;

    // Split on double newline (SSE message separator)
    const messages = buffer.split("\n\n");
    // Keep the last potentially incomplete message in the buffer
    buffer = messages.pop() || "";

    for (const message of messages) {
      const lines = message.split("\n");
      processSSELines(
        lines,
        onChunk,
        onToolCall,
        onDone,
        onError,
        onQuestion,
        onPermission,
      );
    }
  }

  // Process any remaining data in buffer
  if (buffer.trim()) {
    // console.log("[SSE] Processing remaining buffer:", buffer);
    const lines = buffer.split("\n");
    processSSELines(
      lines,
      onChunk,
      onToolCall,
      onDone,
      onError,
      onQuestion,
      onPermission,
    );
  }
};

export const api = {
  // Conversations
  createConversation: async (
    title = "New Conversation",
    agentId,
  ) => {
    const response = await axios.post(
      `${API_BASE_URL}/conversations`,
      {
        title,
        agent: agentId,
      },
    );
    return response.data;
  },

  // Start a conversation by agent name (repository names are matched too)
  createConversationByName: async (agentName) => {
    const response = await axios.post(
      `${API_BASE_URL}/conversations/start-by-name`,
      {
        name: agentName,
      },
    );
    return response.data;
  },

  getConversations: async () => {
    const response = await axios.get(
      `${API_BASE_URL}/conversations`,
    );
    return response.data;
  },

  searchConversations: async (query) => {
    const response = await axios.get(
      `${API_BASE_URL}/conversations/search`,
      {
        params: { q: query },
      },
    );
    return response.data;
  },

  getConversation: async (id) => {
    const response = await axios.get(
      `${API_BASE_URL}/conversations/${id}`,
    );
    return response.data;
  },

  getMessages: async (id) => {
    const response = await axios.get(
      `${API_BASE_URL}/conversations/${id}/messages`,
    );
    return response.data;
  },

  deleteConversation: async (id) => {
    const response = await axios.delete(
      `${API_BASE_URL}/conversations/${id}`,
    );
    return response.data;
  },

  renameConversation: async (id, title) => {
    const response = await axios.patch(
      `${API_BASE_URL}/conversations/${id}`,
      {
        title,
      },
    );
    return response.data;
  },

  // Conversation container data
  getProviders: async (conversationId) => {
    const response = await axios.get(
      `${API_BASE_URL}/conversations/${conversationId}/providers`,
    );
    return response.data;
  },

  getAgents: async (conversationId) => {
    const response = await axios.get(
      `${API_BASE_URL}/conversations/${conversationId}/agents`,
    );
    return response.data;
  },

  getSessionInfo: async (conversationId) => {
    const response = await axios.get(
      `${API_BASE_URL}/conversations/${conversationId}/session-info`,
    );
    return response.data;
  },

  getServices: async (conversationId) => {
    const response = await axios.get(
      `${API_BASE_URL}/conversations/${conversationId}/services`,
    );
    return response.data;
  },

  // File uploads
  uploadFiles: async (files) => {
    const formData = new FormData();
    for (const file of files) {
      formData.append("files", file);
    }
    const response = await axios.post(
      `${API_BASE_URL}/files/upload`,
      formData,
      {
        headers: { "Content-Type": "multipart/form-data" },
      },
    );
    return response.data;
  },

  getFileUrl: (fileId) => {
    return `${API_BASE_URL}/files/${fileId}`;
  },

  getPublicFileUrl: (fileId) => {
    return `${API_BASE_URL}/files/public/${fileId}`;
  },

  // Messages
  sendMessage: async (
    conversationId,
    content,
    onChunk,
    onToolCall,
    onDone,
    onError,
    { model, agent, files, onQuestion, onPermission } = {},
  ) => {
    try {
      const body = { content };
      if (model) body.model = model;
      if (agent) body.agent = agent;
      if (files && files.length > 0) body.files = files;

      const response = await fetch(
        `${API_BASE_URL}/conversations/${conversationId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );

      await handleSSEStream(
        response,
        onChunk,
        onToolCall,
        onDone,
        onError,
        onQuestion,
        onPermission,
      );
    } catch (error) {
      console.error("[API] sendMessage error:", error);
      onError(error.message);
    }
  },

  editMessage: async (
    conversationId,
    messageId,
    content,
    onChunk,
    onToolCall,
    onDone,
    onError,
    { model, agent, onQuestion, onPermission } = {},
  ) => {
    try {
      const body = { content };
      if (model) body.model = model;
      if (agent) body.agent = agent;

      const response = await fetch(
        `${API_BASE_URL}/conversations/${conversationId}/messages/${messageId}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );

      await handleSSEStream(
        response,
        onChunk,
        onToolCall,
        onDone,
        onError,
        onQuestion,
        onPermission,
      );
    } catch (error) {
      onError(error.message);
    }
  },

  // Question operations (agent asking user questions)
  replyToQuestion: async (conversationId, requestId, answers) => {
    const response = await axios.post(
      `${API_BASE_URL}/conversations/${conversationId}/question/${requestId}/reply`,
      { answers },
    );
    return response.data;
  },

  rejectQuestion: async (conversationId, requestId) => {
    const response = await axios.post(
      `${API_BASE_URL}/conversations/${conversationId}/question/${requestId}/reject`,
    );
    return response.data;
  },

  // Permission operations (agent requesting permission for actions)
  replyToPermission: async (
    conversationId,
    requestId,
    reply,
    message,
  ) => {
    const body = { reply };
    if (message) body.message = message;
    const response = await axios.post(
      `${API_BASE_URL}/conversations/${conversationId}/permission/${requestId}/reply`,
      body,
    );
    return response.data;
  },

  // Git operations
  getGitFiles: async (conversationId) => {
    const response = await axios.get(
      `${API_BASE_URL}/conversations/${conversationId}/git-files`,
    );
    return response.data;
  },

  // ── Repository files (sidebar "Files" panel) ──────────────────────────────

  listFiles: async (conversationId, path = "") => {
    const response = await axios.get(
      `${API_BASE_URL}/conversations/${conversationId}/files`,
      { params: { path } },
    );
    return response.data;
  },

  readFile: async (conversationId, path) => {
    const response = await axios.get(
      `${API_BASE_URL}/conversations/${conversationId}/files/content`,
      { params: { path } },
    );
    return response.data;
  },

  writeFile: async (conversationId, path, content) => {
    const response = await axios.put(
      `${API_BASE_URL}/conversations/${conversationId}/files/content`,
      { path, content },
    );
    return response.data;
  },

  getGitDiff: async (conversationId) => {
    const response = await axios.get(
      `${API_BASE_URL}/conversations/${conversationId}/git-diff`,
    );
    return response.data;
  },

  getGitFileDiff: async (conversationId, filename) => {
    const response = await axios.post(
      `${API_BASE_URL}/conversations/${conversationId}/git-diff-file`,
      { filename },
    );
    return response.data;
  },

  commitAndPush: async (
    conversationId,
    { branchName, commitMessage },
  ) => {
    const response = await axios.post(
      `${API_BASE_URL}/conversations/${conversationId}/git-commit-push`,
      { branchName, commitMessage },
    );
    return response.data;
  },

  createPullRequest: async (
    conversationId,
    { title, description, sourceBranch, reviewers },
  ) => {
    const response = await axios.post(
      `${API_BASE_URL}/conversations/${conversationId}/create-pr`,
      { title, description, sourceBranch, reviewers },
    );
    return response.data;
  },

  getBitbucketMembers: async (conversationId, search = "") => {
    const params = {};
    if (search) params.search = search;
    const response = await axios.get(
      `${API_BASE_URL}/conversations/${conversationId}/bitbucket-members`,
      { params },
    );
    return response.data;
  },

  // ReArch agents (user-facing: enabled agents only).
  // Not to be confused with getAgents(), which lists OpenCode agent modes
  // (build, plan...) of a running conversation container.
  getRearchAgents: async () => {
    const response = await axios.get(`${API_BASE_URL}/agents`);
    return response.data;
  },

  getRearchAgent: async (id) => {
    const response = await axios.get(`${API_BASE_URL}/agents/${id}`);
    return response.data;
  },

  // Admin Agents
  getAdminAgents: async () => {
    const response = await axios.get(`${API_BASE_URL}/admin/agents`);
    return response.data;
  },

  getAdminAgent: async (id) => {
    const response = await axios.get(`${API_BASE_URL}/admin/agents/${id}`);
    return response.data;
  },

  createAgent: async (data) => {
    const response = await axios.post(`${API_BASE_URL}/admin/agents`, data);
    return response.data;
  },

  updateAgent: async (id, data) => {
    const response = await axios.put(`${API_BASE_URL}/admin/agents/${id}`, data);
    return response.data;
  },

  deleteAgent: async (id, { force = false } = {}) => {
    const response = await axios.delete(
      `${API_BASE_URL}/admin/agents/${id}${force ? "?force=true" : ""}`,
    );
    return response.data;
  },

  rebuildAgentImage: async (id) => {
    const response = await axios.post(
      `${API_BASE_URL}/admin/agents/${id}/actions/rebuild`,
      {},
    );
    return response.data;
  },

  // Connections (provider credentials)
  getConnections: async () => {
    const response = await axios.get(`${API_BASE_URL}/connections`);
    return response.data;
  },

  getConnection: async (id) => {
    const response = await axios.get(`${API_BASE_URL}/connections/${id}`);
    return response.data;
  },

  // Admin Connections (includes full data field)
  getAdminConnections: async () => {
    const response = await axios.get(`${API_BASE_URL}/admin/connections`);
    return response.data;
  },

  getAdminConnection: async (id) => {
    const response = await axios.get(`${API_BASE_URL}/admin/connections/${id}`);
    return response.data;
  },

  getAdminConnectionResources: async (connectionId) => {
    const response = await axios.get(
      `${API_BASE_URL}/admin/connections/${connectionId}/resources`,
    );
    return response.data;
  },

  getAdminResource: async (connectionId, resourceId) => {
    const response = await axios.get(
      `${API_BASE_URL}/admin/connections/${connectionId}/resources/${resourceId}`,
    );
    return response.data;
  },

  // All imported resources across connections (admin view, full data)
  getAdminResources: async ({ kind, provider } = {}) => {
    const query = new URLSearchParams();
    if (kind) query.set("kind", kind);
    if (provider) query.set("provider", provider);
    const qs = query.toString();
    const response = await axios.get(
      `${API_BASE_URL}/admin/resources${qs ? `?${qs}` : ""}`,
    );
    return response.data;
  },

  getAdminResourceDockerfile: async (connectionId, resourceId, ref) => {
    const params = ref ? { ref } : {};
    const response = await axios.get(
      `${API_BASE_URL}/admin/connections/${connectionId}/resources/${resourceId}/dockerfile`,
      { params },
    );
    return response.data;
  },

  createConnection: async (data) => {
    const response = await axios.post(`${API_BASE_URL}/admin/connections`, data);
    return response.data;
  },

  createGithubConnection: async (data, pemFile) => {
    const formData = new FormData();
    formData.append("name", data.name);
    formData.append("appId", data.data.appId);
    formData.append("installationId", data.data.installationId);
    if (pemFile) {
      formData.append("privateKeyFile", pemFile);
    }

    const response = await axios.post(
      `${API_BASE_URL}/admin/connections/github`,
      formData,
      {
        headers: {
          "Content-Type": "multipart/form-data",
        },
      },
    );
    return response.data;
  },

  updateGithubConnection: async (id, data, pemFile) => {
    const formData = new FormData();
    if (data.name) formData.append("name", data.name);
    if (data.data.appId) formData.append("appId", data.data.appId);
    if (data.data.installationId)
      formData.append("installationId", data.data.installationId);
    if (pemFile) {
      formData.append("privateKeyFile", pemFile);
    }

    const response = await axios.put(
      `${API_BASE_URL}/admin/connections/github/${id}`,
      formData,
      {
        headers: {
          "Content-Type": "multipart/form-data",
        },
      },
    );
    return response.data;
  },

  uploadFileResource: async (name, file) => {
    const formData = new FormData();
    formData.append("name", name);
    formData.append("file", file);

    const response = await axios.post(
      `${API_BASE_URL}/admin/connections/upload`,
      formData,
      {
        headers: {
          "Content-Type": "multipart/form-data",
        },
      },
    );
    return response.data;
  },

  updateConnection: async (id, data) => {
    const response = await axios.put(
      `${API_BASE_URL}/admin/connections/${id}`,
      data,
    );
    return response.data;
  },

  deleteConnection: async (id) => {
    const response = await axios.delete(
      `${API_BASE_URL}/admin/connections/${id}`,
    );
    return response.data;
  },

  downloadFile: (fileId) => {
    return `${API_BASE_URL}/connections/file/${fileId}`;
  },

  // All imported resources across connections, optionally filtered by kind/provider
  getResources: async ({ kind, provider } = {}) => {
    const query = new URLSearchParams();
    if (kind) query.set("kind", kind);
    if (provider) query.set("provider", provider);
    const qs = query.toString();
    const response = await axios.get(
      `${API_BASE_URL}/resources${qs ? `?${qs}` : ""}`,
    );
    return response.data;
  },

  // Resources
  getConnectionResources: async (connectionId) => {
    const response = await axios.get(
      `${API_BASE_URL}/connections/${connectionId}/resources`,
    );
    return response.data;
  },

  getResource: async (connectionId, resourceId) => {
    const response = await axios.get(
      `${API_BASE_URL}/connections/${connectionId}/resources/${resourceId}`,
    );
    return response.data;
  },

  createResource: async (connectionId, data) => {
    const response = await axios.post(
      `${API_BASE_URL}/admin/connections/${connectionId}/resources`,
      data,
    );
    return response.data;
  },

  updateResource: async (connectionId, resourceId, data) => {
    const response = await axios.post(
      `${API_BASE_URL}/admin/connections/${connectionId}/resources/${resourceId}`,
      data,
    );
    return response.data;
  },

  deleteResource: async (connectionId, resourceId) => {
    const response = await axios.delete(
      `${API_BASE_URL}/admin/connections/${connectionId}/resources/${resourceId}`,
    );
    return response.data;
  },

  searchImportableResources: async (connectionId, query) => {
    const response = await axios.post(
      `${API_BASE_URL}/admin/connections/${connectionId}/resources/import/search`,
      { query },
    );
    return response.data;
  },

  importResource: async (connectionId, data) => {
    const response = await axios.post(
      `${API_BASE_URL}/admin/connections/${connectionId}/resources/import/import`,
      data,
    );
    return response.data;
  },

  executeResourceAction: async (connectionId, resourceId, action, data) => {
    const response = await axios.post(
      `${API_BASE_URL}/admin/connections/${connectionId}/resources/${resourceId}/action/${action}`,
      data,
    );
    return response.data;
  },

  getResourceDockerfile: async (connectionId, resourceId, ref) => {
    const params = ref ? { ref } : {};
    const response = await axios.get(
      `${API_BASE_URL}/connections/${connectionId}/resources/${resourceId}/dockerfile`,
      { params },
    );
    return response.data;
  },

  // Skills (admin)
  getSkills: async () => {
    const response = await axios.get(`${API_BASE_URL}/admin/skills`);
    return response.data;
  },

  getSkill: async (id) => {
    const response = await axios.get(`${API_BASE_URL}/admin/skills/${id}`);
    return response.data;
  },

  createSkill: async (data) => {
    const response = await axios.post(`${API_BASE_URL}/admin/skills`, data);
    return response.data;
  },

  updateSkill: async (id, data) => {
    const response = await axios.put(
      `${API_BASE_URL}/admin/skills/${id}`,
      data,
    );
    return response.data;
  },

  deleteSkill: async (id) => {
    const response = await axios.delete(`${API_BASE_URL}/admin/skills/${id}`);
    return response.data;
  },

  // Jobs (admin)
  getJobs: async (params = {}) => {
    const response = await axios.get(`${API_BASE_URL}/admin/jobs`, { params });
    return response.data;
  },

  getJob: async (queue, id) => {
    const response = await axios.get(
      `${API_BASE_URL}/admin/jobs/${queue}/${id}`,
    );
    return response.data;
  },

  // Usage analytics (admin)
  getUsage: async (params = {}) => {
    const response = await axios.get(`${API_BASE_URL}/admin/usage`, { params });
    return response.data;
  },

  getUsageFilters: async () => {
    const response = await axios.get(`${API_BASE_URL}/admin/usage/filters`);
    return response.data;
  },

  // Settings (admin)
  getSettings: async () => {
    const response = await axios.get(`${API_BASE_URL}/admin/settings`);
    return response.data;
  },

  // Integrations settings (admin)
  getIntegrationsSettings: async () => {
    const response = await axios.get(
      `${API_BASE_URL}/admin/settings/integrations`,
    );
    return response.data;
  },

  updateIntegrationsSettings: async (data) => {
    const response = await axios.put(
      `${API_BASE_URL}/admin/settings/integrations`,
      data,
    );
    return response.data;
  },

  // Integrations settings (public read)
  getPublicIntegrationsSettings: async () => {
    const response = await axios.get(
      `${API_BASE_URL}/settings/integrations/public`,
    );
    return response.data;
  },

  // Tools: GitHub Copilot OAuth device flow
  getGithubCopilot: async () => {
    const response = await axios.get(`${API_BASE_URL}/tools/github-copilot`);
    return response.data;
  },

  startGithubCopilotDeviceFlow: async () => {
    const response = await axios.post(
      `${API_BASE_URL}/tools/github-copilot/device-code`,
    );
    return response.data;
  },

  pollGithubCopilotDeviceFlow: async (deviceCodeToken) => {
    const response = await axios.post(
      `${API_BASE_URL}/tools/github-copilot/poll`,
      { device_code_token: deviceCodeToken },
    );
    return response.data;
  },

  disconnectGithubCopilot: async () => {
    const response = await axios.delete(
      `${API_BASE_URL}/tools/github-copilot`,
    );
    return response.data;
  },

  // Integrations: shared OAuth connections to MCP servers
  getIntegrations: async () => {
    const response = await axios.get(`${API_BASE_URL}/integrations`);
    return response.data;
  },

  startIntegrationAuth: async (server) => {
    const response = await axios.post(
      `${API_BASE_URL}/integrations/${encodeURIComponent(server)}/authorize`,
    );
    return response.data; // { url, stateToken }
  },

  completeIntegrationAuth: async (server, { code, state, stateToken }) => {
    const response = await axios.post(
      `${API_BASE_URL}/integrations/${encodeURIComponent(server)}/callback`,
      { code, state, stateToken },
    );
    return response.data;
  },

  disconnectIntegration: async (server) => {
    const response = await axios.delete(
      `${API_BASE_URL}/integrations/${encodeURIComponent(server)}`,
    );
    return response.data;
  },

  // Docker rebuild schedule settings (admin)
  getDockerRebuildSettings: async () => {
    const response = await axios.get(
      `${API_BASE_URL}/admin/settings/docker-rebuild`,
    );
    return response.data;
  },

  updateDockerRebuildSettings: async (data) => {
    const response = await axios.put(
      `${API_BASE_URL}/admin/settings/docker-rebuild`,
      data,
    );
    return response.data;
  },

  triggerDockerRebuildAll: async () => {
    const response = await axios.post(
      `${API_BASE_URL}/admin/settings/docker-rebuild/trigger`,
    );
    return response.data;
  },

  // Container cleanup settings (admin)
  getContainerCleanupSettings: async () => {
    const response = await axios.get(
      `${API_BASE_URL}/admin/settings/container-cleanup`,
    );
    return response.data;
  },

  updateContainerCleanupSettings: async (data) => {
    const response = await axios.put(
      `${API_BASE_URL}/admin/settings/container-cleanup`,
      data,
    );
    return response.data;
  },

  triggerContainerCleanup: async () => {
    const response = await axios.post(
      `${API_BASE_URL}/admin/settings/container-cleanup/trigger`,
    );
    return response.data;
  },

  // MCP Servers (admin)
  getMcpGallery: async () => {
    const response = await axios.get(`${API_BASE_URL}/admin/mcp/gallery`);
    return response.data;
  },
  getMcpServers: async () => {
    const response = await axios.get(`${API_BASE_URL}/admin/mcp/servers`);
    return response.data;
  },
  createMcpServer: async (data) => {
    const response = await axios.post(
      `${API_BASE_URL}/admin/mcp/servers`,
      data,
    );
    return response.data;
  },
  updateMcpServer: async (name, data) => {
    const response = await axios.put(
      `${API_BASE_URL}/admin/mcp/servers/${name}`,
      data,
    );
    return response.data;
  },
  deleteMcpServer: async (name) => {
    const response = await axios.delete(
      `${API_BASE_URL}/admin/mcp/servers/${name}`,
    );
    return response.data;
  },
  getMcpStatus: async () => {
    const response = await axios.get(`${API_BASE_URL}/admin/mcp/status`);
    return response.data;
  },
  reloadMcpProxy: async () => {
    const response = await axios.post(`${API_BASE_URL}/admin/mcp/reload`);
    return response.data;
  },
  getMcpOAuthConfig: async () => {
    const response = await axios.get(`${API_BASE_URL}/admin/mcp/oauth/config`);
    return response.data; // { redirectUri }
  },
  discoverMcpOAuth: async (url) => {
    const response = await axios.post(
      `${API_BASE_URL}/admin/mcp/oauth/discover`,
      { url },
    );
    return response.data;
  },
  parseOpenApiSpec: async (payload) => {
    // payload: { specFileId?, spec?, aiCurate? }
    const response = await axios.post(
      `${API_BASE_URL}/admin/mcp/openapi/parse`,
      payload,
    );
    return response.data;
  },

  // Suggested Prompt Categories
  getSuggestedPromptCategories: async () => {
    const response = await axios.get(
      `${API_BASE_URL}/suggested-prompts/categories`,
    );
    return response.data;
  },

  createSuggestedPromptCategory: async (data) => {
    const response = await axios.post(
      `${API_BASE_URL}/admin/suggested-prompts/categories`,
      data,
    );
    return response.data;
  },

  updateSuggestedPromptCategory: async (id, data) => {
    const response = await axios.put(
      `${API_BASE_URL}/admin/suggested-prompts/categories/${id}`,
      data,
    );
    return response.data;
  },

  deleteSuggestedPromptCategory: async (id) => {
    const response = await axios.delete(
      `${API_BASE_URL}/admin/suggested-prompts/categories/${id}`,
    );
    return response.data;
  },

  // Suggested Prompts
  getSuggestedPrompts: async () => {
    const response = await axios.get(`${API_BASE_URL}/suggested-prompts`);
    return response.data;
  },

  getSuggestedPromptsForAgent: async (agentId) => {
    const response = await axios.get(
      `${API_BASE_URL}/suggested-prompts/for-agent/${agentId}`,
    );
    return response.data;
  },

  getSuggestedPromptsForRepo: async (resourceId) => {
    const response = await axios.get(
      `${API_BASE_URL}/suggested-prompts/for-repo/${resourceId}`,
    );
    return response.data;
  },

  createSuggestedPrompt: async (formData) => {
    const response = await axios.post(
      `${API_BASE_URL}/admin/suggested-prompts`,
      formData,
      {
        headers:
          formData instanceof FormData
            ? { "Content-Type": "multipart/form-data" }
            : undefined,
      },
    );
    return response.data;
  },

  updateSuggestedPrompt: async (id, formData) => {
    const response = await axios.put(
      `${API_BASE_URL}/admin/suggested-prompts/${id}`,
      formData,
      {
        headers:
          formData instanceof FormData
            ? { "Content-Type": "multipart/form-data" }
            : undefined,
      },
    );
    return response.data;
  },

  deleteSuggestedPrompt: async (id) => {
    const response = await axios.delete(
      `${API_BASE_URL}/admin/suggested-prompts/${id}`,
    );
    return response.data;
  },

  // LLM Providers (admin)
  getLlmProviders: async () => {
    const response = await axios.get(`${API_BASE_URL}/admin/llm-providers`);
    return response.data;
  },

  getLlmProvider: async (id) => {
    const response = await axios.get(
      `${API_BASE_URL}/admin/llm-providers/${id}`,
    );
    return response.data;
  },

  getLlmProviderRegistry: async () => {
    const response = await axios.get(
      `${API_BASE_URL}/admin/llm-providers/registry`,
    );
    return response.data;
  },

  createLlmProvider: async (data) => {
    const response = await axios.post(
      `${API_BASE_URL}/admin/llm-providers`,
      data,
    );
    return response.data;
  },

  updateLlmProvider: async (id, data) => {
    const response = await axios.put(
      `${API_BASE_URL}/admin/llm-providers/${id}`,
      data,
    );
    return response.data;
  },

  deleteLlmProvider: async (id) => {
    const response = await axios.delete(
      `${API_BASE_URL}/admin/llm-providers/${id}`,
    );
    return response.data;
  },
};
