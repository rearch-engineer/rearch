import { Elysia } from "elysia";
import { cors } from "@elysiajs/cors";
import mongoose from "mongoose";
import dotenv from "dotenv";
import apiRoutes from "./routes/api.js";
import connectionRoutes, { resourcesRouter } from "./routes/connections.js";
import agentRoutes from "./routes/agents.js";
import copilotRoutes from "./routes/copilot.js";
import "./queue";
import { publicRouter as publicSettingsRoutes } from "./routes/settings.js";
import { publicRouter as suggestedPromptsPublicRoutes } from "./routes/suggestedPrompts.js";
import adminRoutes from "./routes/admin/index.js";
import internalRoutes from "./routes/internal.js";
import integrationRoutes from "./routes/integrations.js";
import { wsPlugin } from "./ws.js";
import fileRoutes from "./routes/files.js";

dotenv.config();

const PORT = process.env.PORT || 5000;

const corsOrigins = [
  process.env.FRONTEND_URL,
  "http://localhost:4200",
  "http://localhost:3000",
  "http://127.0.0.1:4200",
  "http://127.0.0.1:3000",
  "tauri://localhost",
  "http://tauri.localhost",
  "https://tauri.localhost",
].filter(Boolean);

const requestTimings = new WeakMap();

const app = new Elysia()
  // ─── Request logging ────────────────────────────────────────────────────
  .onRequest(({ request }) => {
    requestTimings.set(request, Date.now());
  })
  .onAfterResponse(({ request, set }) => {
    const start = requestTimings.get(request) || Date.now();
    const duration = Date.now() - start;
    const status = set.status || 200;
    const url = new URL(request.url);
    console.log(
      `[API] ${request.method} ${url.pathname} ${status} ${duration}ms`,
    );
    requestTimings.delete(request);
  })

  // ─── Security headers (replaces helmet) ───────────────────────────────
  .onRequest(({ set }) => {
    set.headers["X-Content-Type-Options"] = "nosniff";
    set.headers["X-Frame-Options"] = "SAMEORIGIN";
    set.headers["X-XSS-Protection"] = "0";
    set.headers["X-Download-Options"] = "noopen";
    set.headers["X-Permitted-Cross-Domain-Policies"] = "none";
    set.headers["Referrer-Policy"] = "no-referrer";
    set.headers["Cross-Origin-Opener-Policy"] = "same-origin";
    set.headers["Cross-Origin-Resource-Policy"] = "same-origin";
    if (process.env.NODE_ENV === "production") {
      set.headers["Strict-Transport-Security"] =
        "max-age=15552000; includeSubDomains";
    }
  })

  // Reject unexpected browser origins for writes and WebSocket upgrades too.
  .onRequest(({ request, set }) => {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin && !corsOrigins.includes(origin)) {
      set.status = 403;
      return { error: "Origin not allowed" };
    }
  })

  // ─── CORS ─────────────────────────────────────────────────────────────
  .use(
    cors({ origin: corsOrigins }),
  )

  // ─── Mongoose document serialization ──────────────────────────────────
  // Elysia dispatches on response.constructor.name to decide serialization.
  // Mongoose documents have constructor.name === "model", which falls through
  // to `new Response(doc)` — Bun then produces a non-JSON inspect format.
  // This hook converts Mongoose docs to plain objects so Elysia correctly
  // uses Response.json().
  .onAfterHandle(({ response }) => {
    if (
      response &&
      typeof response?.toJSON === "function" &&
      response?.constructor?.name === "model"
    ) {
      return response.toJSON();
    }
    if (Array.isArray(response)) {
      let needsConversion = false;
      for (let i = 0; i < response.length; i++) {
        if (
          response[i] &&
          typeof response[i]?.toJSON === "function" &&
          response[i]?.constructor?.name === "model"
        ) {
          needsConversion = true;
          break;
        }
      }
      if (needsConversion) {
        return response.map((item) =>
          item &&
          typeof item?.toJSON === "function" &&
          item?.constructor?.name === "model"
            ? item.toJSON()
            : item,
        );
      }
    }
  })

  // ─── Global Error Handler ─────────────────────────────────────────────
  .onError(({ error, code, set }) => {
    console.error("Unhandled error:", error);
    if (code === "NOT_FOUND") {
      set.status = 404;
      return { error: "Not found" };
    }
    if (code === "VALIDATION") {
      set.status = 400;
      return {
        error: "Validation failed",
        details: error.message,
      };
    }
    const status = error.status || 500;
    set.status = status;
    const message =
      process.env.NODE_ENV === "production"
        ? "Internal server error"
        : error.message || "Internal server error";
    return { error: message };
  })

  // ─── WebSocket ──────────────────────────────
  .use(wsPlugin)

  // ─── Routes ──────────────────────────────────────────
  .use(copilotRoutes)
  .use(publicSettingsRoutes)

  // ─── Internal Routes (service-to-service, own auth via X-Internal-Secret) ─
  .use(internalRoutes)

  // ─── Health check ─────────────────────────────────────────────────────
  .get("/health", () => ({ status: "ok", message: "Server is running" }))

  .use(apiRoutes)
  .use(fileRoutes)
  .use(connectionRoutes)
  .use(resourcesRouter)
  .use(agentRoutes)
  .use(integrationRoutes)
  .use(suggestedPromptsPublicRoutes)

  // ─── Admin Routes ─────────────────────────────────────────────────────
  .use(adminRoutes)

  // ─── Start ────────────────────────────────────────────────────────────
  .listen({ port: Number(PORT), hostname: process.env.BACKEND_HOST || "127.0.0.1" });

console.log(`Server running on http://localhost:${PORT}`);

// ─── MongoDB connection ───────────────────────────────────────────────────────
mongoose
  .connect(process.env.MONGODB_URI || "mongodb://localhost:27017/rearch")
  .then(() => {
    console.log("Connected to MongoDB");
  })
  .catch((err) => console.error("MongoDB connection error:", err));

// ─── Process Error Handlers ───────────────────────────────────────────────────
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled Rejection:", reason);
});

process.on("uncaughtException", (err) => {
  console.error("Uncaught Exception:", err);
  process.exit(1);
});

export default app;
