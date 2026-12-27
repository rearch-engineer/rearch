import { Elysia } from "elysia";

const clients = new Set();

export const wsPlugin = new Elysia()
  .ws("/ws", {
    open(ws) {
      clients.add(ws);
      console.log(`WS client connected (${clients.size} total)`);
    },

    message(ws, message) {
      // Server-to-client only — no client messages expected.
      // Could handle ping/pong or future client-to-server events here.
    },

    close(ws) {
      clients.delete(ws);
      console.log(`WS client disconnected (${clients.size} total)`);
    },
  });

/**
 * Broadcast an event to all connected WebSocket clients.
 *
 * Wire format: JSON `{ event: string, data: any }`
 *
 * @param {string} event - Event name (e.g. "job.active", "conversation.sessionInfo")
 * @param {object} data  - Event payload
 */
export function broadcast(event, data) {
  const message = JSON.stringify({ event, data });

  for (const ws of clients) {
    try {
      ws.send(message);
    } catch (err) {
      // Client likely disconnected — remove it
      clients.delete(ws);
    }
  }
}

/**
 * Get the number of connected clients (useful for health checks / debugging).
 */
export function getClientCount() {
  return clients.size;
}
