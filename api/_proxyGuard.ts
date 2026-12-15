import crypto from "node:crypto";
import { Transform } from "node:stream";
import type { Request, Response } from "express";
import { IS_VERCEL } from "./_games/upstream.ts";

const RAW_CONFIGURED_SECRET = String(
  process.env.PROXY_ACCESS_SECRET || process.env.SESSION_SECRET || "",
).trim();

const HAS_CONFIGURED_SECRET = RAW_CONFIGURED_SECRET.length >= 16;
const PROXY_SIGNING_KEY = HAS_CONFIGURED_SECRET
  ? RAW_CONFIGURED_SECRET
  : crypto.randomBytes(32).toString("hex");

const TOKEN_TTL_MS = 6 * 60 * 60 * 1000;
export const PROXY_PASS_COOKIE = "vesper_pp";

export const PROXY_LIMITS = {
  maxUrlLength: 4096,
  maxRedirects: 4,
  upstreamTimeoutMs: IS_VERCEL ? 10_000 : 14_000,
  maxTextBytes: IS_VERCEL ? 3_500_000 : 8_000_000,
  maxBinaryBytes: IS_VERCEL ? 3_800_000 : 14_000_000,
  maxGzipOutputBytes: IS_VERCEL ? 4_000_000 : 12_000_000,
  perIpBurstLimit: 90, // per 10s
  perIpMinuteLimit: 300, // per 60s
  perIpWriteLimit: 25, // POST/PUT/PATCH/DELETE per 60s
  perIpConcurrency: IS_VERCEL ? 10 : 16,
  perIpBandwidthWindowMs: 10 * 60 * 1000,
  perIpBandwidthBytes: IS_VERCEL ? 40 * 1024 * 1024 : 120 * 1024 * 1024,
  globalMinuteRequestCap: IS_VERCEL ? 800 : 2500,
  globalMinuteBytesCap: IS_VERCEL ? 150 * 1024 * 1024 : 500 * 1024 * 1024,
  globalCooldownMs: 30_000,
};

const BOT_UA_PATTERN =
  /\b(curl|wget|python-requests|python-urllib|httpx|aiohttp|go-http-client|axios|node-fetch|undici|got\/|superagent|libwww-perl|scrapy|httpclient|okhttp|java\/|ruby|php\/|postmanruntime|insomnia|playwright|puppeteer|phantomjs|slimerjs|mechanize|petalbot|bytespider|ahrefsbot|semrushbot|mj12bot|dotbot|gptbot|claudebot|ccbot|yandexbot|bingbot|googlebot|duckduckbot|baiduspider)\b/i;

const SELF_PROXY_PATH_PREFIXES = [
  "/api/proxy",
  "/api/youtube/",
  "/api/music/",
  "/api/game-icon",
  "/_assets_cdn",
  "/_gn_",
  "/_seraph",
  "/_tglsc",
  "/_chilibowl",
  "/_flash",
  "/_ellieeet",
  "/misc/",
];

const ALLOWED_PROXY_PORTS = new Set(["", "80", "443"]);

export function isServerProxyEnabled(): boolean {
  const flag = String(process.env.PROXY_SERVER_ENABLED ?? "true")
    .trim()
    .toLowerCase();
  return flag !== "false" && flag !== "0" && flag !== "off";
}

export function getConfiguredProxyAccessCode(): string {
  return String(process.env.PROXY_ACCESS_CODE || "").trim();
}

export function verifyAccessCodeConstantTime(candidate: string): boolean {
  const expected = getConfiguredProxyAccessCode();
  if (!expected) return true;
  const candidateDigest = crypto
    .createHash("sha256")
    .update(String(candidate || ""))
    .digest();
  const expectedDigest = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(candidateDigest, expectedDigest);
}

export function hasConfiguredProxySecret(): boolean {
  return HAS_CONFIGURED_SECRET;
}

export function getClientIp(req: Request): string {
  const candidates = [
    req.headers["x-vercel-forwarded-for"],
    req.headers["x-real-ip"],
    req.headers["x-forwarded-for"],
    req.ip,
    req.socket?.remoteAddress,
  ];
  for (const raw of candidates) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    let first = raw.split(",")[0].trim();
    if (first.startsWith("::ffff:")) {
      first = first.slice(7);
    }
    if (first) return first.slice(0, 64);
  }
  return "unknown";
}

function getIpPrefix(ip: string): string {
  if (!ip || ip === "unknown") return "unknown";
  if (ip.includes(":")) {
    return ip.split(":").slice(0, 3).join(":") || ip;
  }
  const octets = ip.split(".");
  if (octets.length === 4) {
    return `${octets[0]}.${octets[1]}.${octets[2]}.0/24`;
  }
  return ip;
}

function hashIpPrefix(ip: string): string {
  return crypto
    .createHash("sha256")
    .update(`ip:${getIpPrefix(ip)}`)
    .digest("base64url")
    .slice(0, 10);
}

function signPayload(payload: string): string {
  return crypto
    .createHmac("sha256", PROXY_SIGNING_KEY)
    .update(payload)
    .digest("base64url")
    .slice(0, 24);
}

export function mintProxyToken(ip: string, unlocked = false): string {
  const exp = Date.now() + TOKEN_TTL_MS;
  const prefix = hashIpPrefix(ip);
  const flag = unlocked ? "1" : "0";
  const payload = `${exp}.${prefix}.${flag}`;
  const sig = signPayload(payload);
  return `${payload}.${sig}`;
}

export interface TokenCheckResult {
  valid: boolean;
  unlocked: boolean;
  reason?: "missing" | "malformed" | "expired" | "ip-mismatch" | "bad-sig" | "instance-mismatch";
}

export function verifyProxyToken(token: string, ip: string): TokenCheckResult {
  const trimmed = String(token || "").trim();
  if (!trimmed) return { valid: false, unlocked: false, reason: "missing" };
  const parts = trimmed.split(".");
  if (parts.length !== 4) {
    return { valid: false, unlocked: false, reason: "malformed" };
  }
  const [expStr, prefix, flag, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp <= Date.now()) {
    return { valid: false, unlocked: false, reason: "expired" };
  }
  if (!/^[A-Za-z0-9_-]{8,16}$/.test(prefix) || (flag !== "0" && flag !== "1")) {
    return { valid: false, unlocked: false, reason: "malformed" };
  }
  const expectedPrefix = hashIpPrefix(ip);
  if (prefix !== expectedPrefix) {
    return { valid: false, unlocked: false, reason: "ip-mismatch" };
  }

  const expectedSig = signPayload(`${expStr}.${prefix}.${flag}`);
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (
    sigBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expectedBuf)
  ) {
    if (IS_VERCEL && !HAS_CONFIGURED_SECRET) {
      return { valid: false, unlocked: false, reason: "instance-mismatch" };
    }
    return { valid: false, unlocked: false, reason: "bad-sig" };
  }

  return { valid: true, unlocked: flag === "1" };
}

export function extractCookieValue(req: Request, name: string): string {
  const raw = req.headers.cookie;
  if (typeof raw !== "string" || !raw) return "";
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      const val = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    }
  }
  return "";
}

export function setProxyPassCookie(req: Request, res: Response, token: string): void {
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const isHttps = proto === "https" || IS_VERCEL;
  const attrs = [
    `${PROXY_PASS_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/api/proxy",
    `Max-Age=${Math.floor(TOKEN_TTL_MS / 1000)}`,
    "HttpOnly",
  ];
  if (isHttps) {
    attrs.push("Secure", "SameSite=None", "Partitioned");
  } else {
    attrs.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", attrs.join("; "));
}

export function getOwnHosts(req: Request): Set<string> {
  const hosts = new Set<string>();
  const addHost = (raw: unknown) => {
    if (typeof raw !== "string" || !raw.trim()) return;
    for (const part of raw.split(",")) {
      const clean = part.trim().toLowerCase();
      if (!clean) continue;
      hosts.add(clean);
      const hostnameOnly = clean.split(":")[0];
      if (hostnameOnly) hosts.add(hostnameOnly);
    }
  };
  const addUrlHost = (rawUrl: unknown) => {
    if (typeof rawUrl !== "string" || !rawUrl.trim()) return;
    try {
      const u = new URL(rawUrl.trim().startsWith("http") ? rawUrl.trim() : `https://${rawUrl.trim()}`);
      hosts.add(u.host.toLowerCase());
      hosts.add(u.hostname.toLowerCase());
    } catch {
      addHost(rawUrl);
    }
  };

  addHost(req.headers["x-forwarded-host"]);
  addHost(req.get("host"));
  addUrlHost(process.env.APP_URL);
  addUrlHost(process.env.VERCEL_URL);
  addUrlHost(process.env.VERCEL_PROJECT_PRODUCTION_URL);
  addUrlHost(process.env.VERCEL_BRANCH_URL);
  return hosts;
}

export function isSelfProxyTarget(parsed: URL, ownHosts: Set<string>): boolean {
  const targetHost = parsed.host.toLowerCase();
  const targetHostname = parsed.hostname.toLowerCase();
  if (ownHosts.has(targetHost) || ownHosts.has(targetHostname)) {
    return true;
  }
  if (!ALLOWED_PROXY_PORTS.has(parsed.port)) {
    return true;
  }
  const lowerPath = parsed.pathname.toLowerCase();
  if (SELF_PROXY_PATH_PREFIXES.some((prefix) => lowerPath.startsWith(prefix))) {
    return true;
  }
  return false;
}

export function isAutomatedBotRequest(req: Request): boolean {
  const ua = String(req.headers["user-agent"] || "").trim();
  if (ua.length < 8) return true;
  if (BOT_UA_PATTERN.test(ua)) return true;
  return false;
}

export function isDisallowedOriginOrHotlink(
  req: Request,
  ownHosts: Set<string>,
  options: { allowNullOrigin?: boolean } = {},
): boolean {
  const rawOrigin = typeof req.headers.origin === "string" ? req.headers.origin.trim() : "";
  if (rawOrigin) {
    if (rawOrigin === "null") {
      if (!options.allowNullOrigin) return true;
    } else {
      try {
        const parsedOrigin = new URL(rawOrigin);
        if (
          !ownHosts.has(parsedOrigin.host.toLowerCase()) &&
          !ownHosts.has(parsedOrigin.hostname.toLowerCase())
        ) {
          return true;
        }
      } catch {
        return true;
      }
    }
  }

  const rawReferer = typeof req.headers.referer === "string" ? req.headers.referer.trim() : "";
  if (rawReferer) {
    try {
      const refUrl = new URL(rawReferer);
      const refHost = refUrl.hostname.toLowerCase();
      const refHostPort = refUrl.host.toLowerCase();
      const isTrustedHost =
        ownHosts.has(refHostPort) ||
        ownHosts.has(refHost) ||
        refHost.endsWith(".scf.usercontent.goog") ||
        refHost === "aistudio.google.com";
      if (!isTrustedHost) {
        return true;
      }
    } catch {
      return true;
    }
  }

  return false;
}

interface IpProxyQuotaState {
  burstStart: number;
  burstCount: number;
  minuteStart: number;
  minuteCount: number;
  writeCount: number;
  bandwidthStart: number;
  bytesUsed: number;
  active: number;
  strikes: number;
  blockedUntil: number;
  lastSeen: number;
}

const MAX_TRACKED_IPS = 2000;
const ipProxyState = new Map<string, IpProxyQuotaState>();
const endpointWindows = new Map<string, { start: number; count: number }>();

let globalWindowStart = Date.now();
let globalWindowRequests = 0;
let globalWindowBytes = 0;
let globalCircuitUntil = 0;

function pruneMapsIfNeeded(now: number): void {
  if (ipProxyState.size > MAX_TRACKED_IPS) {
    for (const [k, v] of ipProxyState.entries()) {
      if (v.active === 0 && now - v.lastSeen > PROXY_LIMITS.perIpBandwidthWindowMs) {
        ipProxyState.delete(k);
      }
    }
    while (ipProxyState.size > MAX_TRACKED_IPS) {
      const oldest = ipProxyState.keys().next().value;
      if (!oldest) break;
      ipProxyState.delete(oldest);
    }
  }
  if (endpointWindows.size > MAX_TRACKED_IPS * 2) {
    for (const [k, v] of endpointWindows.entries()) {
      if (now - v.start > 15 * 60 * 1000) {
        endpointWindows.delete(k);
      }
    }
    while (endpointWindows.size > MAX_TRACKED_IPS * 2) {
      const oldest = endpointWindows.keys().next().value;
      if (!oldest) break;
      endpointWindows.delete(oldest);
    }
  }
}

function getOrCreateIpState(ip: string, now: number): IpProxyQuotaState {
  let st = ipProxyState.get(ip);
  if (!st) {
    pruneMapsIfNeeded(now);
    st = {
      burstStart: now,
      burstCount: 0,
      minuteStart: now,
      minuteCount: 0,
      writeCount: 0,
      bandwidthStart: now,
      bytesUsed: 0,
      active: 0,
      strikes: 0,
      blockedUntil: 0,
      lastSeen: now,
    };
    ipProxyState.set(ip, st);
  }
  st.lastSeen = now;
  if (now - st.burstStart >= 10_000) {
    st.burstStart = now;
    st.burstCount = 0;
  }
  if (now - st.minuteStart >= 60_000) {
    st.minuteStart = now;
    st.minuteCount = 0;
    st.writeCount = 0;
  }
  if (now - st.bandwidthStart >= PROXY_LIMITS.perIpBandwidthWindowMs) {
    st.bandwidthStart = now;
    st.bytesUsed = 0;
  }
  return st;
}

export function checkEndpointRateLimit(
  bucket: string,
  ip: string,
  maxRequests: number,
  windowMs = 60_000,
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const key = `${bucket}:${ip}`;
  let win = endpointWindows.get(key);
  if (!win || now - win.start >= windowMs) {
    pruneMapsIfNeeded(now);
    win = { start: now, count: 1 };
    endpointWindows.set(key, win);
    return { allowed: true, retryAfterSec: 0 };
  }
  win.count += 1;
  if (win.count > maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - win.start)) / 1000));
    return { allowed: false, retryAfterSec };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export interface ProxyLease {
  allowed: boolean;
  status: number;
  error?: string;
  retryAfterSec?: number;
  recordBytes: (bytes: number) => boolean;
  release: () => void;
}

export function acquireProxyLease(
  ip: string,
  method: string,
  strictRateMultiplier = 1,
): ProxyLease {
  const now = Date.now();
  if (now < globalCircuitUntil) {
    const retryAfterSec = Math.max(1, Math.ceil((globalCircuitUntil - now) / 1000));
    return {
      allowed: false,
      status: 503,
      error: "Proxy capacity protection active. Switch to Epoxy TLS in Settings or retry shortly.",
      retryAfterSec,
      recordBytes: () => false,
      release: () => {},
    };
  }

  if (now - globalWindowStart >= 60_000) {
    globalWindowStart = now;
    globalWindowRequests = 0;
    globalWindowBytes = 0;
  }
  globalWindowRequests += 1;
  if (
    globalWindowRequests > PROXY_LIMITS.globalMinuteRequestCap ||
    globalWindowBytes > PROXY_LIMITS.globalMinuteBytesCap
  ) {
    globalCircuitUntil = now + PROXY_LIMITS.globalCooldownMs;
    return {
      allowed: false,
      status: 503,
      error: "Server proxy temporarily paused due to high traffic. Use Epoxy TLS mode or retry in 30s.",
      retryAfterSec: 30,
      recordBytes: () => false,
      release: () => {},
    };
  }

  const st = getOrCreateIpState(ip, now);
  if (now < st.blockedUntil) {
    const retryAfterSec = Math.max(1, Math.ceil((st.blockedUntil - now) / 1000));
    return {
      allowed: false,
      status: 429,
      error: `Proxy rate limit reached. Please wait ${retryAfterSec}s or use Epoxy TLS mode.`,
      retryAfterSec,
      recordBytes: () => false,
      release: () => {},
    };
  }

  const burstLimit = Math.max(15, Math.floor(PROXY_LIMITS.perIpBurstLimit * strictRateMultiplier));
  const minuteLimit = Math.max(40, Math.floor(PROXY_LIMITS.perIpMinuteLimit * strictRateMultiplier));
  const bwLimit = Math.max(8 * 1024 * 1024, Math.floor(PROXY_LIMITS.perIpBandwidthBytes * strictRateMultiplier));

  st.burstCount += 1;
  st.minuteCount += 1;
  if (method !== "GET" && method !== "HEAD") {
    st.writeCount += 1;
  }

  if (st.bytesUsed >= bwLimit) {
    st.strikes += 1;
    st.blockedUntil = now + 5 * 60 * 1000;
    return {
      allowed: false,
      status: 429,
      error: "Bandwidth quota reached for this session. Switch to Epoxy TLS mode or retry in a few minutes.",
      retryAfterSec: 300,
      recordBytes: () => false,
      release: () => {},
    };
  }

  if (
    st.burstCount > burstLimit ||
    st.minuteCount > minuteLimit ||
    st.writeCount > PROXY_LIMITS.perIpWriteLimit
  ) {
    st.strikes += 1;
    const penaltyMs = st.strikes >= 4 ? 5 * 60 * 1000 : 30_000;
    if (st.strikes >= 4) {
      st.blockedUntil = now + penaltyMs;
    }
    return {
      allowed: false,
      status: 429,
      error: "Too many proxy requests. Slow down or switch to Epoxy TLS mode.",
      retryAfterSec: Math.ceil(penaltyMs / 1000),
      recordBytes: () => false,
      release: () => {},
    };
  }

  if (st.active >= PROXY_LIMITS.perIpConcurrency) {
    return {
      allowed: false,
      status: 429,
      error: "Too many concurrent proxy connections from your network.",
      retryAfterSec: 5,
      recordBytes: () => false,
      release: () => {},
    };
  }

  st.active += 1;
  let released = false;

  return {
    allowed: true,
    status: 200,
    recordBytes: (bytes: number) => {
      if (bytes <= 0) return true;
      st.bytesUsed += bytes;
      globalWindowBytes += bytes;
      if (globalWindowBytes > PROXY_LIMITS.globalMinuteBytesCap) {
        globalCircuitUntil = Date.now() + PROXY_LIMITS.globalCooldownMs;
        return false;
      }
      if (st.bytesUsed > bwLimit) {
        st.blockedUntil = Date.now() + 5 * 60 * 1000;
        return false;
      }
      return true;
    },
    release: () => {
      if (released) return;
      released = true;
      st.active = Math.max(0, st.active - 1);
    },
  };
}

export async function readUpstreamBufferWithLimit(
  upstream: globalThis.Response,
  maxBytes: number,
  onBytes?: (n: number) => boolean,
): Promise<{ buffer: Buffer; exceeded: boolean }> {
  const declared = Number(upstream.headers.get("content-length") || 0);
  if (Number.isFinite(declared) && declared > maxBytes) {
    await upstream.body?.cancel().catch(() => {});
    return { buffer: Buffer.alloc(0), exceeded: true };
  }
  if (!upstream.body) {
    return { buffer: Buffer.alloc(0), exceeded: false };
  }

  const reader = upstream.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes || (onBytes && !onBytes(value.byteLength))) {
        await reader.cancel().catch(() => {});
        return { buffer: Buffer.alloc(0), exceeded: true };
      }
      chunks.push(Buffer.from(value));
    }
    return { buffer: Buffer.concat(chunks, total), exceeded: false };
  } catch (err) {
    await reader.cancel().catch(() => {});
    throw err;
  }
}

export function createByteLimitTransform(
  maxBytes: number,
  onBytes?: (n: number) => boolean,
): Transform {
  let total = 0;
  return new Transform({
    transform(chunk, _encoding, callback) {
      const len = Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk));
      total += len;
      if (total > maxBytes || (onBytes && !onBytes(len))) {
        callback(new Error("PROXY_BANDWIDTH_LIMIT_EXCEEDED"));
        return;
      }
      callback(null, chunk);
    },
  });
}
