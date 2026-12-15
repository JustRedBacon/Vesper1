import type { Request, Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createByteLimitTransform } from "../_proxyGuard.ts";

export const REPO_RAW_BASE = "https://raw.githubusercontent.com/55gms/55GMS/main/static";
export const ASSETS_CDN_BASE =
  process.env.GAME_ASSETS_BASE ||
  "https://cdn.jsdelivr.net/gh/55gms/assets@613e64206592aeed6abb31dac727edbc99fd263e/misc/";

export const IS_VERCEL = Boolean(process.env.VERCEL);
export const ROOT_DIR = process.cwd();
export const CACHE_DIR = IS_VERCEL
  ? "/tmp/.vesper-cache"
  : path.resolve(ROOT_DIR, ".cache");
export const CATALOG_TTL_MS = 60 * 60 * 1000;
export const UPSTREAM_TIMEOUT_MS = 15_000;
export const VERCEL_MAX_PROXY_BYTES = 3_500_000;

export const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".mp4": "video/mp4",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".swf": "application/x-shockwave-flash",
  ".data": "application/octet-stream",
  ".unityweb": "application/octet-stream",
};

export function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || "application/octet-stream";
}

export function ensureCacheDir() {
  try {
    if (!fs.existsSync(CACHE_DIR)) {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
    }
  } catch {
    // Ignore read-only fs errors
  }
}

const textFileCache = new Map<
  string,
  { body: string; contentType: string; at: number }
>();
const TEXT_CACHE_MAX = 400;

export async function fetchRepoText(
  repoRelativePath: string,
  contentType: string,
): Promise<{ body: string; contentType: string } | null> {
  const cached = textFileCache.get(repoRelativePath);
  if (cached && Date.now() - cached.at < CATALOG_TTL_MS) {
    return { body: cached.body, contentType: cached.contentType };
  }

  const targetUrl = `${REPO_RAW_BASE}/${repoRelativePath.replace(/^\/+/, "")}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const resp = await fetch(targetUrl, { signal: controller.signal });
    clearTimeout(timer);
    if (!resp.ok) return null;
    const body = await resp.text();
    if (textFileCache.size >= TEXT_CACHE_MAX) {
      const oldestKey = textFileCache.keys().next().value;
      if (oldestKey) textFileCache.delete(oldestKey);
    }
    textFileCache.set(repoRelativePath, { body, contentType, at: Date.now() });
    return { body, contentType };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

export async function streamUpstream(
  targetUrl: string,
  req: Request,
  res: Response,
  fallbackMime: string,
): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  const onClose = () => {
    if (!res.writableEnded) controller.abort();
  };
  res.on("close", onClose);

  try {
    const headers: Record<string, string> = { "accept-encoding": "identity" };
    if (req.headers.range) headers.range = String(req.headers.range);

    const upstream = await fetch(targetUrl, {
      method: req.method === "HEAD" ? "HEAD" : "GET",
      headers,
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (upstream.status !== 200 && upstream.status !== 206) {
      await upstream.body?.cancel().catch(() => {});
      return false;
    }

    // Guard against CDN rate-limit error pages served as HTTP 200 for binary game chunks
    const contentLength = Number(upstream.headers.get("content-length") || 0);
    const upstreamCt = (upstream.headers.get("content-type") || "").toLowerCase();
    if (
      contentLength > 0 &&
      contentLength <= 1024 &&
      upstreamCt.startsWith("text/") &&
      !fallbackMime.startsWith("text/")
    ) {
      await upstream.body?.cancel().catch(() => {});
      return false;
    }

    const maxBytes = IS_VERCEL ? VERCEL_MAX_PROXY_BYTES : 24_000_000;
    // Vercel serverless functions cap response bodies at 4.5 MB; redirect large game binaries directly to CDN
    if (IS_VERCEL && contentLength > VERCEL_MAX_PROXY_BYTES) {
      await upstream.body?.cancel().catch(() => {});
      res.redirect(302, targetUrl);
      return true;
    }

    res.status(upstream.status);
    const passHeaders = [
      "content-length",
      "content-range",
      "accept-ranges",
      "etag",
      "last-modified",
    ];
    for (const h of passHeaders) {
      const val = upstream.headers.get(h);
      if (val) res.setHeader(h, val);
    }

    res.setHeader("Content-Type", fallbackMime);
    res.setHeader("Cache-Control", "public, max-age=3600");

    if (req.method === "HEAD" || !upstream.body) {
      res.end();
      return true;
    }

    await pipeline(
      Readable.fromWeb(
        upstream.body as unknown as import("node:stream/web").ReadableStream,
      ),
      createByteLimitTransform(maxBytes),
      res,
    );
    return true;
  } catch {
    clearTimeout(timer);
    if (!res.headersSent) return false;
    res.destroy();
    return true;
  } finally {
    clearTimeout(timer);
    res.off("close", onClose);
  }
}
