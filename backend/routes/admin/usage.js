import { Elysia } from 'elysia';
import mongoose from "mongoose";
import { z } from "zod";
import Conversation from "../../models/Conversation.js";
import Resource from "../../models/Resource.js";

const TWENTY_FOUR_HOURS = 24 * 60 * 60 * 1000;
const OBJECT_ID_RE = /^[a-fA-F0-9]{24}$/;

// ─── Zod Schemas ──────────────────────────────────────────────────────────────

const usageQuerySchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  resource: z.string().regex(OBJECT_ID_RE, "Invalid resource ID format.").optional(),
}).refine(
  (data) => {
    if (data.from) {
      const d = new Date(data.from);
      if (isNaN(d.getTime())) return false;
    }
    if (data.to) {
      const d = new Date(data.to);
      if (isNaN(d.getTime())) return false;
    }
    return true;
  },
  { message: "from and to must be valid date strings (ISO 8601 format)." },
);

/**
 * For a given conversation, get an approximate "last activity" timestamp.
 */
async function getLastMessageTime(conversationId) {
  try {
    const conv = await Conversation.findById(conversationId)
      .select("updatedAt")
      .lean();
    return conv ? conv.updatedAt : null;
  } catch {
    return null;
  }
}

// ─── Router ───────────────────────────────────────────────────────────────────

const router = new Elysia({ prefix: '/usage' });

/**
 * GET /api/admin/usage/filters
 *
 * Returns the list of resources (repositories) available for
 * filtering. Used to populate the dropdown selectors in the UI.
 */
router.get("/filters", async ({ status }) => {
  try {
    const resources = await Resource.find()
      .select("_id name connection")
      .populate("connection", "name")
      .lean();
    return {
      resources: resources.map((sr) => ({
        _id: sr._id,
        name: sr.name,
        connectionName: sr.connection?.name || "Unknown",
      })),
    };
  } catch (err) {
    console.error("Error fetching usage filters:", err);
    return status(500, { error: "Failed to fetch usage filters" });
  }
});

/**
 * GET /api/admin/usage
 *
 * Returns aggregated usage data for the admin dashboard.
 *
 * Query params:
 *   - from: ISO date string (default: 7 days ago)
 *   - to:   ISO date string (default: now)
 *   - resource: filter by repository/sub-resource (ObjectId)
 */
router.get("/", async ({ query, status }) => {
  const parsed = usageQuerySchema.safeParse(query);
  if (!parsed.success) {
    return status(400, { error: parsed.error.flatten() });
  }

  try {
    const now = new Date();
    const from = parsed.data.from ? new Date(parsed.data.from) : new Date(now - 7 * 24 * 60 * 60 * 1000);
    const to = parsed.data.to ? new Date(parsed.data.to) : now;
    const filterResource = parsed.data.resource || null;

    // ── Step 1: Build base match for conversations in date range ──────────
    const baseMatch = {
      createdAt: { $gte: from, $lte: to },
    };

    if (filterResource) {
      baseMatch.resource = new mongoose.Types.ObjectId(filterResource);
    }

    // ── Step 2: Get all matching conversations ───────────────────────────
    const conversations = await Conversation.find(baseMatch)
      .select("_id title cost contextUsage resource pullRequests createdAt updatedAt")
      .populate({
        path: "resource",
        select: "name resource",
        populate: { path: "connection", select: "name" },
      })
      .lean();

    // ── Step 4: Determine active/closed status per conversation ──────────
    let activeCount = 0;
    await Promise.all(
      conversations.map(async (conv) => {
        const lastMsgTime = await getLastMessageTime(conv._id.toString());
        if (lastMsgTime && now - new Date(lastMsgTime) < TWENTY_FOUR_HOURS) {
          activeCount++;
        }
      })
    );

    // ── Step 5: Aggregate KPIs ───────────────────────────────────────────
    const totalCost = conversations.reduce((sum, c) => sum + (c.cost?.total || 0), 0);
    const totalConversations = conversations.length;
    const avgCostPerConversation =
      totalConversations > 0 ? totalCost / totalConversations : 0;

    // ── Step 6: Cost over time (daily buckets) ───────────────────────────
    const dailyCostMap = new Map();
    const dailyConvoMap = new Map();

    for (const conv of conversations) {
      const dayKey = conv.createdAt.toISOString().slice(0, 10);
      dailyCostMap.set(dayKey, (dailyCostMap.get(dayKey) || 0) + (conv.cost?.total || 0));
      dailyConvoMap.set(dayKey, (dailyConvoMap.get(dayKey) || 0) + 1);
    }

    // Fill in missing days in the range with zeroes
    const costOverTime = [];
    const conversationsOverTime = [];
    const cursor = new Date(from);
    cursor.setUTCHours(0, 0, 0, 0);
    const endDay = new Date(to);
    endDay.setUTCHours(23, 59, 59, 999);

    while (cursor <= endDay) {
      const dayKey = cursor.toISOString().slice(0, 10);
      costOverTime.push({
        date: dayKey,
        cost: Math.round((dailyCostMap.get(dayKey) || 0) * 10000) / 10000,
      });
      conversationsOverTime.push({
        date: dayKey,
        count: dailyConvoMap.get(dayKey) || 0,
      });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    // ── Step 8: Cost per resource/repo ───────────────────────────────────
    const repoCostMap = new Map();
    const repoNameMap = new Map();
    for (const conv of conversations) {
      if (!conv.resource) continue;
      const srId = conv.resource._id ? conv.resource._id.toString() : conv.resource.toString();
      repoCostMap.set(srId, (repoCostMap.get(srId) || 0) + (conv.cost?.total || 0));
      if (conv.resource._id && !repoNameMap.has(srId)) {
        const sr = conv.resource;
        const label = sr.connection?.name ? `${sr.connection.name} / ${sr.name}` : sr.name;
        repoNameMap.set(srId, label);
      }
    }

    // For any resources not yet resolved (unpopulated), fetch them
    const unresolvedRepoIds = [...repoCostMap.keys()].filter((id) => !repoNameMap.has(id));
    if (unresolvedRepoIds.length > 0) {
      const repos = await Resource.find({ _id: { $in: unresolvedRepoIds.map((id) => new mongoose.Types.ObjectId(id)) } })
        .select("_id name resource")
        .populate("connection", "name")
        .lean();
      for (const r of repos) {
        const label = r.connection?.name ? `${r.connection.name} / ${r.name}` : r.name;
        repoNameMap.set(r._id.toString(), label);
      }
    }

    const costPerResource = [...repoCostMap.entries()]
      .map(([resourceId, cost]) => ({
        resourceId,
        name: repoNameMap.get(resourceId) || "Unknown",
        cost: Math.round(cost * 10000) / 10000,
      }))
      .sort((a, b) => b.cost - a.cost);

    // ── Step 9: Pull request aggregations ────────────────────────────────
    const dailyPrMap = new Map();
    let totalPullRequests = 0;
    let conversationsWithPRs = 0;

    for (const conv of conversations) {
      const prs = conv.pullRequests || [];
      if (prs.length > 0) conversationsWithPRs++;
      for (const pr of prs) {
        const prDate = new Date(pr.createdAt);
        if (prDate >= from && prDate <= to) {
          totalPullRequests++;
          const dayKey = prDate.toISOString().slice(0, 10);
          dailyPrMap.set(dayKey, (dailyPrMap.get(dayKey) || 0) + 1);
        }
      }
    }

    const pullRequestsOverTime = [];
    const prCursor = new Date(from);
    prCursor.setUTCHours(0, 0, 0, 0);
    while (prCursor <= endDay) {
      const dayKey = prCursor.toISOString().slice(0, 10);
      pullRequestsOverTime.push({
        date: dayKey,
        count: dailyPrMap.get(dayKey) || 0,
      });
      prCursor.setUTCDate(prCursor.getUTCDate() + 1);
    }

    // ── Step 10: Build conversations list ───────────────────────────────
    const conversationsList = conversations.map((conv) => {
      return {
        _id: conv._id,
        title: conv.title || "New Conversation",
        repository: repoNameMap.get(conv.resource?._id?.toString() || conv.resource?.toString()) ||
          (conv.resource?.name || "Unknown"),
        cost: Math.round((conv.cost?.total || 0) * 10000) / 10000,
        pullRequestsCount: (conv.pullRequests || []).length,
        createdAt: conv.createdAt,
      };
    }).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    // ── Step 11: Build pull requests list ────────────────────────────────
    const pullRequestsList = [];
    for (const conv of conversations) {
      const prs = conv.pullRequests || [];
      for (const pr of prs) {
        const prDate = new Date(pr.createdAt);
        if (prDate >= from && prDate <= to) {
          pullRequestsList.push({
            _id: pr._id,
            title: pr.title || "(No title)",
            url: pr.url,
            sourceBranch: pr.sourceBranch || "",
            conversationTitle: conv.title || "New Conversation",
            conversationId: conv._id,
            createdAt: pr.createdAt,
          });
        }
      }
    }
    pullRequestsList.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    // ── Response ─────────────────────────────────────────────────────────
    return {
      summary: {
        totalCost: Math.round(totalCost * 10000) / 10000,
        totalConversations,
        avgCostPerConversation: Math.round(avgCostPerConversation * 10000) / 10000,
        activeConversations: activeCount,
        totalPullRequests,
        conversationsWithPRs,
        currency: "USD",
      },
      costOverTime,
      conversationsOverTime,
      pullRequestsOverTime,
      costPerResource,
      conversationsList,
      pullRequestsList,
    };
  } catch (err) {
    console.error("Error fetching usage data:", err);
    return status(500, { error: "Failed to fetch usage data" });
  }
});

export default router;
