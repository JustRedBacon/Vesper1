import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import { server as wisp } from "@mercuryworkshop/wisp-js/server";
import { createApp } from "./api/index.ts";
import { chatStore, ChatServiceError } from "./api/_chatStore.ts";
import { playablesStore } from "./api/_playablesStore.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Harden Wisp transport against loopback, link-local, and private network SSRF
wisp.options.allow_private_ips = false;
wisp.options.allow_loopback_ips = false;
wisp.options.allow_direct_ip = false;
wisp.options.hostname_blacklist = [
  /^localhost$/i,
  /\.localhost$/i,
  /\.local$/i,
  /\.internal$/i,
  /^metadata\.google\.internal$/i,
];
wisp.options.port_whitelist = [80, 443];

const app = createApp();
export { createApp };
export default app;

function setupChatWebSocket(server: http.Server) {
  const wss = new WebSocketServer({ noServer: true });
  const authedClients = new Map<WebSocket, string>();

  chatStore.subscribe((event) => {
    const payload = JSON.stringify(event);
    for (const [ws, uid] of authedClients.entries()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      if (
        (event.type === "message:created" || event.type === "channel:created") &&
        event.channel.visibility === "dm" &&
        !event.channel.memberUids.includes(uid)
      ) {
        continue;
      }
      if (
        event.type === "message:deleted" &&
        event.channel &&
        event.channel.visibility === "dm" &&
        !event.channel.memberUids.includes(uid)
      ) {
        continue;
      }
      ws.send(payload);
    }
  });

  wss.on("connection", (ws) => {
    let authedUid: string | null = null;
    const authTimeout = setTimeout(() => {
      if (!authedUid && ws.readyState === WebSocket.OPEN) {
        ws.close(4401, "Authentication required");
      }
    }, 5000);

    ws.on("message", (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      if (!authedUid) {
        if (msg.type !== "auth" || typeof msg.token !== "string") {
          ws.send(JSON.stringify({ type: "error", message: "Authenticate first." }));
          ws.close(4401, "Unauthorized");
          return;
        }
        const profile = chatStore.verifyToken(msg.token);
        if (!profile) {
          ws.send(JSON.stringify({ type: "error", message: "Invalid session." }));
          ws.close(4401, "Unauthorized");
          return;
        }
        clearTimeout(authTimeout);
        authedUid = profile.uid;
        authedClients.set(ws, profile.uid);
        chatStore.markOnline(profile.uid);
        ws.send(
          JSON.stringify({
            type: "auth:ok",
            profile,
            onlineUids: chatStore.getOnlineUids(),
          }),
        );
        return;
      }

      if (msg.type === "ping") {
        ws.send(JSON.stringify({ type: "pong" }));
        return;
      }

      try {
        if (
          msg.type === "message:send" &&
          typeof msg.channelId === "string" &&
          typeof msg.text === "string"
        ) {
          chatStore.sendMessage(authedUid, msg.channelId, msg.text);
        } else if (
          msg.type === "message:delete" &&
          typeof msg.channelId === "string" &&
          typeof msg.messageId === "string"
        ) {
          chatStore.deleteMessage(authedUid, msg.channelId, msg.messageId);
        }
      } catch (err) {
        const message =
          err instanceof ChatServiceError
            ? err.message
            : err instanceof Error
              ? err.message
              : "Action failed";
        ws.send(JSON.stringify({ type: "error", message }));
      }
    });

    ws.on("close", () => {
      clearTimeout(authTimeout);
      if (authedUid) {
        authedClients.delete(ws);
        chatStore.markOffline(authedUid);
        authedUid = null;
      }
    });
  });

  return wss;
}

function setupPlayablesWebSocket() {
  const wss = new WebSocketServer({ noServer: true });
  const subscriptions = new Map<WebSocket, string | null>();

  playablesStore.subscribe((event) => {
    const payload = JSON.stringify(event);
    for (const [ws, watchedCode] of subscriptions.entries()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      if (event.type === "rooms:list") {
        ws.send(payload);
      } else if (event.type === "room:updated" && watchedCode === event.room.code) {
        ws.send(payload);
      } else if (event.type === "room:closed" && watchedCode === event.code) {
        ws.send(payload);
      }
    }
  });

  wss.on("connection", (ws) => {
    subscriptions.set(ws, null);
    ws.send(
      JSON.stringify({
        type: "rooms:list",
        rooms: playablesStore.listPublicRooms(),
      }),
    );

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
        if (msg.type === "ping") {
          ws.send(JSON.stringify({ type: "pong" }));
        } else if (msg.type === "subscribe" && typeof msg.code === "string") {
          const code = msg.code.trim().toUpperCase().slice(0, 8);
          subscriptions.set(ws, code || null);
        } else if (msg.type === "unsubscribe") {
          subscriptions.set(ws, null);
        }
      } catch {
        // Ignore malformed packets
      }
    });

    ws.on("close", () => {
      subscriptions.delete(ws);
    });
  });

  return wss;
}

async function startLocalServer() {
  const port = Number(process.env.PORT || 3000);
  const isProduction = process.env.NODE_ENV === "production";
  const distDir = path.resolve(__dirname, "dist");

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get("/{*splat}", (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  const server = http.createServer(app);
  const chatWss = setupChatWebSocket(server);
  const playablesWss = setupPlayablesWebSocket();

  const activeWispByIp = new Map<string, number>();
  const MAX_WISP_CONNS_PER_IP = 8;

  // Tunnel MercuryWorkshop epoxy-tls streams over Wisp, Chat over /ws/chat, Playables over /ws/playables
  server.on("upgrade", (req, socket, head) => {
    const reqUrl = req.url || "";
    if (reqUrl.startsWith("/wisp/")) {
      const origin = String(req.headers.origin || "").trim();
      const host = String(req.headers.host || "").trim().toLowerCase();
      if (origin && origin !== "null" && host) {
        try {
          if (new URL(origin).host.toLowerCase() !== host) {
            socket.destroy();
            return;
          }
        } catch {
          socket.destroy();
          return;
        }
      }
      const rawIp = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown")
        .split(",")[0]
        .trim();
      const count = activeWispByIp.get(rawIp) || 0;
      if (count >= MAX_WISP_CONNS_PER_IP) {
        socket.destroy();
        return;
      }
      activeWispByIp.set(rawIp, count + 1);
      socket.once("close", () => {
        const current = activeWispByIp.get(rawIp) || 0;
        if (current <= 1) activeWispByIp.delete(rawIp);
        else activeWispByIp.set(rawIp, current - 1);
      });
      wisp.routeRequest(req, socket, head);
      return;
    }
    if (reqUrl === "/ws/chat" || reqUrl.startsWith("/ws/chat?")) {
      chatWss.handleUpgrade(req, socket, head, (ws) => {
        chatWss.emit("connection", ws, req);
      });
      return;
    }
    if (reqUrl === "/ws/playables" || reqUrl.startsWith("/ws/playables?")) {
      playablesWss.handleUpgrade(req, socket, head, (ws) => {
        playablesWss.emit("connection", ws, req);
      });
      return;
    }
  });

  server.listen(port, "0.0.0.0", () => {
    console.log(
      `Vesper running on http://0.0.0.0:${port} (Wisp /wisp/ & Chat /ws/chat active)`,
    );
  });
}

if (!process.env.VERCEL) {
  startLocalServer().catch((err) => {
    console.error("Failed to start server:", err);
    process.exit(1);
  });
}
