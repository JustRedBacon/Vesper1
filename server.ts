import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { server as wisp } from "@mercuryworkshop/wisp-js/server";
import { createApp } from "./api/index.ts";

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

  // Tunnel MercuryWorkshop epoxy-tls streams over Wisp WebSocket on /wisp/
  server.on("upgrade", (req, socket, head) => {
    if (req.url && req.url.startsWith("/wisp/")) {
      wisp.routeRequest(req, socket, head);
    }
  });

  server.listen(port, "0.0.0.0", () => {
    console.log(`Vesper running on http://0.0.0.0:${port} (Wisp /wisp/ active)`);
  });
}

if (!process.env.VERCEL) {
  startLocalServer().catch((err) => {
    console.error("Failed to start server:", err);
    process.exit(1);
  });
}
