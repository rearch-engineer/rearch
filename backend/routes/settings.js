import { Elysia } from "elysia";
import Setting from "../models/Setting.js";

// ─── Public router — mounted separately in server.js without authMiddleware ──

export const publicRouter = new Elysia({ prefix: "/api/settings" })

  /**
   * Get integrations settings (public, no auth required)
   * GET /api/settings/integrations/public
   */
  .get("/integrations/public", async ({ status }) => {
    try {
      const setting = await Setting.findOne({ key: "integrations" });
      const value = setting?.value || { githubCopilotEnabled: false };
      return {
        githubCopilotEnabled: !!value.githubCopilotEnabled,
      };
    } catch (err) {
      console.error("Error fetching integrations settings:", err);
      return status(500, { error: err.message });
    }
  });
