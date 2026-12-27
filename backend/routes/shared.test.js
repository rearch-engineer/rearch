import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import Agent from "../models/Agent.js";
import Conversation from "../models/Conversation.js";
import McpServer from "../models/McpServer.js";
import McpCredential from "../models/McpCredential.js";

const addJobToQueue = mock(async () => {});
mock.module("../queue/index.js", () => ({ default: { addJobToQueue } }));
mock.module("../queue/config.js", () => ({ addJobToQueue }));

const { default: api } = await import("./api.js");
const { default: integrations } = await import("./integrations.js");
const { default: internal } = await import("./internal.js");
const { startConversationForAgent } = await import("../utils/conversationFactory.js");

afterEach(() => {
  mock.restore();
  addJobToQueue.mockClear();
});

describe("Shared conversations", () => {
  it("creates and queues a conversation without an owner", async () => {
    const agent = new Agent({ name: "Test", enabled: true });
    spyOn(Conversation.prototype, "save").mockResolvedValue(undefined);
    const conversation = await startConversationForAgent({ agent });
    await conversation.validate();
    expect(conversation.agent).toEqual(agent._id);
    expect(conversation.toObject()).not.toHaveProperty("participants");
    expect(addJobToQueue).toHaveBeenCalledTimes(1);
  });

  it("lists existing conversations without leaking legacy membership data", async () => {
    const conversation = Conversation.hydrate({
      _id: new Agent()._id,
      title: "Existing conversation",
      createdBy: "old-owner",
      workspace: "old-space",
      participants: ["old-owner"],
      pullRequests: [{ url: "https://example.com", createdBy: "old-owner" }],
      updatedAt: new Date(5000),
      lastReadAt: new Date(4000),
    });
    const query = { sort: () => query, populate: () => query, then: (resolve) => resolve([conversation]) };
    const find = spyOn(Conversation, "find").mockReturnValue(query);
    const response = await api.handle(new Request("http://localhost/api/conversations"));
    expect(response.status).toBe(200);
    expect(find).toHaveBeenCalledWith();
    const [item] = await response.json();
    expect(item.title).toBe("Existing conversation");
    expect(item.hasUnread).toBe(true);
    expect(JSON.stringify(item)).not.toContain("old-");
  });

  it("serves file routes without a workspace or login", async () => {
    const response = await api.handle(new Request("http://localhost/api/conversations/invalid/files"));
    expect(response.status).toBe(400);
  });

  it("keeps the internal token endpoint protected", async () => {
    const response = await internal.handle(new Request("http://localhost/api/internal/mcp/token?server=demo"));
    expect(response.status).toBe(401);
  });

  it("lists legacy OAuth servers as disconnected until a shared grant exists", async () => {
    const server = McpServer.hydrate({ name: "demo", auth: { mode: "oauth-user" } });
    expect(server.auth.mode).toBe("oauth");
    const find = spyOn(McpServer, "find").mockReturnValue({ sort: async () => [server] });
    spyOn(McpCredential, "find").mockResolvedValue([]);
    const response = await integrations.handle(new Request("http://localhost/api/integrations"));
    expect(find.mock.calls[0][0]["auth.mode"].$in).toContain("oauth-user");
    expect(await response.json()).toMatchObject([{ name: "demo", connected: false }]);
  });

  it("stores OAuth grants per server in a separate collection", async () => {
    const grant = new McpCredential({ server: "demo" });
    await grant.validate();
    expect(McpCredential.collection.name).toBe("mcpcredentials");
    expect(McpCredential.schema.indexes()).toContainEqual([{ server: 1 }, { unique: true }]);
  });
});
