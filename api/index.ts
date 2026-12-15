import express from "express";
import type { NextFunction, Request, Response } from "express";
import dns from "node:dns/promises";
import net from "node:net";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import zlib from "node:zlib";
import { GoogleGenAI } from "@google/genai";
import {
  chatStore,
  ChatServiceError,
  type ChatUserProfile,
} from "./_chatStore.ts";
import { registerGameRoutes } from "./_games/routes.ts";
import { registerPlayableRoutes } from "./_playablesRoutes.ts";
import {
  IS_VERCEL,
  ROOT_DIR,
  UPSTREAM_TIMEOUT_MS,
  streamUpstream,
} from "./_games/upstream.ts";
import {
  PROXY_LIMITS,
  PROXY_PASS_COOKIE,
  acquireProxyLease,
  checkEndpointRateLimit,
  createByteLimitTransform,
  extractCookieValue,
  getClientIp,
  getConfiguredProxyAccessCode,
  getOwnHosts,
  hasConfiguredProxySecret,
  isAutomatedBotRequest,
  isDisallowedOriginOrHotlink,
  isSelfProxyTarget,
  isServerProxyEnabled,
  mintProxyToken,
  readUpstreamBufferWithLimit,
  setProxyPassCookie,
  verifyAccessCodeConstantTime,
  verifyProxyToken,
} from "./_proxyGuard.ts";

const gzipAsync = promisify(zlib.gzip);

function isBlockedIp(rawIp: string): boolean {
  let ip = rawIp.trim().toLowerCase();
  if (ip.startsWith("::ffff:")) {
    ip = ip.slice(7);
  }
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split(".").map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    if (ip === "::" || ip === "::1") return true;
    if (ip.startsWith("fc") || ip.startsWith("fd")) return true;
    if (/^fe[89ab]/i.test(ip)) return true;
    if (ip.startsWith("ff")) return true;
    return false;
  }
  return true;
}

async function validateProxyUrl(
  rawUrl: string,
  ownHosts?: Set<string>,
): Promise<URL> {
  if (!rawUrl || rawUrl.length > PROXY_LIMITS.maxUrlLength) {
    throw new Error("URL exceeds maximum allowed length");
  }
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are allowed");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Embedded URL credentials are not allowed");
  }
  if (ownHosts && isSelfProxyTarget(parsed, ownHosts)) {
    throw new Error("Self-proxying or restricted port is not allowed");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    throw new Error("Destination host is blocked");
  }
  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new Error("Destination IP address is blocked");
    }
    return parsed;
  }
  const resolved = await dns.lookup(host, { all: true });
  if (!resolved || resolved.length === 0) {
    throw new Error("Unable to resolve host");
  }
  for (const entry of resolved) {
    if (isBlockedIp(entry.address)) {
      throw new Error("Resolved destination IP is blocked");
    }
  }
  return parsed;
}

function toProxyEndpoint(
  rawTarget: string,
  base: URL,
  proxyOrigin = "",
  proxySession = "",
  proxyToken = "",
): string {
  const trimmed = rawTarget.trim();
  if (
    !trimmed ||
    trimmed.startsWith("#") ||
    /^(javascript:|data:|blob:|mailto:|tel:|about:)/i.test(trimmed)
  ) {
    return trimmed;
  }
  try {
    const resolved = new URL(trimmed, base);
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
      return trimmed;
    }
    const psSuffix = proxySession ? `&ps=${encodeURIComponent(proxySession)}` : "";
    const ptSuffix = proxyToken ? `&pt=${encodeURIComponent(proxyToken)}` : "";
    return `${proxyOrigin}/api/proxy?url=${encodeURIComponent(resolved.href)}${psSuffix}${ptSuffix}`;
  } catch {
    return trimmed;
  }
}

function rewriteProxyCss(
  css: string,
  base: URL,
  proxyOrigin = "",
  proxySession = "",
  proxyToken = "",
): string {
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (_m, q, assetUrl) => {
    const next = toProxyEndpoint(assetUrl, base, proxyOrigin, proxySession, proxyToken);
    return `url(${q}${next}${q})`;
  });
}

function rewriteLocationAssignments(code: string): string {
  if (!code || !code.includes("location")) return code;
  const hasLocalLocationShadow =
    /\b(?:var|let|const)\s+location\b|\bfunction\s*[a-zA-Z0-9_$]*\s*\([^)]*\blocation\b/.test(
      code,
    );
  const hasLocalDocumentShadow =
    /\b(?:var|let|const)\s+document\b|\bfunction\s*[a-zA-Z0-9_$]*\s*\([^)]*\bdocument\b/.test(
      code,
    );
  const chunks: string[] = [];
  let i = 0;
  const n = code.length;
  let canStartRegex = true;
  let lastNonWs = "";

  const isIdentStartCode = (c: number) =>
    (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36;
  const isIdentCharCode = (c: number) =>
    isIdentStartCode(c) || (c >= 48 && c <= 57);
  const isWsCode = (c: number) => c === 32 || c === 9 || c === 13 || c === 10;
  const regexPrevKeywords = new Set([
    "return",
    "case",
    "throw",
    "else",
    "do",
    "typeof",
    "void",
    "delete",
    "in",
    "of",
    "instanceof",
    "new",
    "yield",
    "await",
  ]);

  while (i < n) {
    const ch = code[i];
    const cc = code.charCodeAt(i);

    if (isWsCode(cc)) {
      let j = i + 1;
      while (j < n && isWsCode(code.charCodeAt(j))) j++;
      chunks.push(code.slice(i, j));
      i = j;
      continue;
    }

    if (cc === 47 && code.charCodeAt(i + 1) === 47) {
      const end = code.indexOf("\n", i);
      if (end === -1) {
        chunks.push(code.slice(i));
        break;
      }
      chunks.push(code.slice(i, end));
      i = end;
      continue;
    }

    if (cc === 47 && code.charCodeAt(i + 1) === 42) {
      const end = code.indexOf("*/", i + 2);
      if (end === -1) {
        chunks.push(code.slice(i));
        break;
      }
      chunks.push(code.slice(i, end + 2));
      i = end + 2;
      continue;
    }

    if (cc === 34 || cc === 39) {
      const quote = cc;
      let j = i + 1;
      while (j < n) {
        const c = code.charCodeAt(j);
        if (c === 92) {
          j += 2;
          continue;
        }
        if (c === quote) {
          j++;
          break;
        }
        j++;
      }
      chunks.push(code.slice(i, j));
      i = j;
      lastNonWs = ch;
      canStartRegex = false;
      continue;
    }

    if (cc === 96) {
      let j = i + 1;
      const tplChunks: string[] = ["`"];
      let segStart = j;
      while (j < n) {
        const c = code.charCodeAt(j);
        if (c === 92) {
          j += 2;
          continue;
        }
        if (c === 36 && code.charCodeAt(j + 1) === 123) {
          if (j > segStart) tplChunks.push(code.slice(segStart, j));
          tplChunks.push("${");
          let k = j + 2;
          let depth = 1;
          while (k < n && depth > 0) {
            const ic = code.charCodeAt(k);
            if (ic === 92) {
              k += 2;
              continue;
            }
            if (ic === 34 || ic === 39 || ic === 96) {
              const q = ic;
              k++;
              while (k < n) {
                const qc = code.charCodeAt(k);
                if (qc === 92) {
                  k += 2;
                  continue;
                }
                if (qc === q) {
                  k++;
                  break;
                }
                k++;
              }
              continue;
            }
            if (ic === 123) depth++;
            else if (ic === 125) {
              depth--;
              if (depth === 0) break;
            }
            k++;
          }
          const inner = code.slice(j + 2, k);
          tplChunks.push(inner.includes("location") ? rewriteLocationAssignments(inner) : inner);
          if (k < n && code.charCodeAt(k) === 125) {
            tplChunks.push("}");
            j = k + 1;
          } else {
            j = k;
          }
          segStart = j;
          continue;
        }
        if (c === 96) {
          if (j > segStart) tplChunks.push(code.slice(segStart, j));
          tplChunks.push("`");
          j++;
          segStart = j;
          break;
        }
        j++;
      }
      if (j > segStart) tplChunks.push(code.slice(segStart, j));
      chunks.push(tplChunks.join(""));
      i = j;
      lastNonWs = "`";
      canStartRegex = false;
      continue;
    }

    if (cc === 47 && canStartRegex) {
      let j = i + 1;
      let inClass = false;
      while (j < n) {
        const c = code.charCodeAt(j);
        if (c === 92) {
          j += 2;
          continue;
        }
        if (c === 91) {
          inClass = true;
          j++;
          continue;
        }
        if (c === 93) {
          inClass = false;
          j++;
          continue;
        }
        if (c === 47 && !inClass) {
          j++;
          break;
        }
        if (c === 10 || c === 13) break;
        j++;
      }
      while (j < n && isIdentStartCode(code.charCodeAt(j))) j++;
      chunks.push(code.slice(i, j));
      i = j;
      lastNonWs = "/";
      canStartRegex = false;
      continue;
    }

    if (isIdentStartCode(cc)) {
      let j = i + 1;
      while (j < n && isIdentCharCode(code.charCodeAt(j))) j++;
      const ident = code.slice(i, j);
      const isLocHost =
        ident === "window" ||
        ident === "self" ||
        ident === "globalThis" ||
        (ident === "document" && !hasLocalDocumentShadow);

      if (
        lastNonWs !== "." &&
        (isLocHost || ident === "location" || (ident === "location" && !hasLocalLocationShadow))
      ) {
        const rest = code.slice(j, j + 96);
        let matchLen = 0;
        let replacement = "";
        let nextCanStartRegex = false;
        const prefixRe = isLocHost ? /^\s*(?:\?\.)?\s*\.\s*location\b|^\s*\?\.\s*location\b/ : /^/;
        const pMatch = rest.match(prefixRe);
        if (pMatch || ident === "location") {
          const afterLoc = rest.slice(pMatch ? pMatch[0].length : 0);
          const mHref = afterLoc.match(/^\s*\.\s*href\b/);
          const mAssignDir = isLocHost || ident === "location" ? /^\s*=(?![=>])/.test(afterLoc) : false;
          const mCall = afterLoc.match(
            /^\s*(?:\?\.)?\s*\.\s*(assign|replace)\s*\(|^\s*\?\.\s*(assign|replace)\s*\(/,
          );
          const mProp = afterLoc.match(
            /^\s*(?:\?\.)?\s*\.\s*(href|host|hostname|pathname|search|origin|protocol|port|hash|toString|reload)\b|^\s*\?\.\s*(href|host|hostname|pathname|search|origin|protocol|port|hash|toString|reload)\b/,
          );
          if (mAssignDir && ident === "location") {
            matchLen = 0;
            replacement = "window.__vesperHref";
          } else if (mAssignDir) {
            matchLen = pMatch ? pMatch[0].length : 0;
            replacement = "window.__vesperHref";
          } else if (mHref && /^\s*=(?![=>])/.test(afterLoc.slice(mHref[0].length))) {
            matchLen = (pMatch ? pMatch[0].length : 0) + mHref[0].length;
            replacement = "window.__vesperHref";
          } else if (mCall) {
            matchLen = (pMatch ? pMatch[0].length : 0) + mCall[0].length;
            replacement = "window.__vesperGo(";
            nextCanStartRegex = true;
          } else if (mProp) {
            const propName = mProp[1] || mProp[2];
            const afterProp = afterLoc.slice(mProp[0].length);
            const isWrite = /^\s*=(?![=>])/.test(afterProp);
            if (!isWrite || (propName === "hash" || propName === "search" || propName === "pathname")) {
              matchLen = (pMatch ? pMatch[0].length : 0) + mProp[0].length;
              replacement = `window.__vesperLoc.${propName}`;
            }
          } else if (isLocHost) {
            matchLen = pMatch ? pMatch[0].length : 0;
            replacement = "window.__vesperLoc";
          } else if (ident === "location") {
            matchLen = 0;
            replacement = "window.__vesperLoc";
          }
        }

        if (replacement) {
          chunks.push(replacement);
          i = j + matchLen;
          lastNonWs = replacement[replacement.length - 1];
          canStartRegex = nextCanStartRegex;
          continue;
        }
      }

      chunks.push(ident);
      i = j;
      lastNonWs = ident[ident.length - 1];
      canStartRegex = regexPrevKeywords.has(ident);
      continue;
    }

    if (cc >= 48 && cc <= 57) {
      let j = i + 1;
      while (j < n && (isIdentCharCode(code.charCodeAt(j)) || code.charCodeAt(j) === 46)) j++;
      chunks.push(code.slice(i, j));
      i = j;
      lastNonWs = code[j - 1];
      canStartRegex = false;
      continue;
    }

    chunks.push(ch);
    i++;
    lastNonWs = ch;
    canStartRegex = "([=,!&|?:;{}".includes(ch);
  }
  return chunks.join("");
}

function rewriteProxyHtml(
  html: string,
  base: URL,
  proxyOrigin = "",
  proxySession = "",
  proxyToken = "",
): string {
  const navShim = `
<script>
(function () {
  var BASE_URL = ${JSON.stringify(base.href).replace(/</g, "\\u003c")};
  var PROXY_ORIGIN = ${JSON.stringify(proxyOrigin).replace(/</g, "\\u003c")};
  var PROXY_SESSION = ${JSON.stringify(proxySession).replace(/</g, "\\u003c")};
  var PROXY_TOKEN = ${JSON.stringify(proxyToken).replace(/</g, "\\u003c")};
  var DOWNLOAD_EXT_RE = /\\.(zip|7z|rar|tar|gz|tgz|bz2|xz|exe|msi|dmg|pkg|deb|rpm|appimage|apk|ipa|iso|bin|rom|nes|snes|gba|nds|pdf|docx?|xlsx?|pptx?|csv|mp3|wav|ogg|flac|mp4|webm|mov)(\\?|$|#)/i;
  var DOWNLOAD_PATH_RE = /\\/(download|downloads)(\\/|$|\\?)/i;
  var rawFetch = window.fetch ? window.fetch.bind(window) : null;
  function getOriginPrefix() {
    if (PROXY_ORIGIN) return PROXY_ORIGIN;
    try {
      if (window.location.origin && window.location.origin !== "null") {
        return window.location.origin;
      }
    } catch (e) {}
    return "";
  }
  function stripOwnOrigin(u) {
    if (!u || typeof u !== "string") return u;
    if (u.indexOf("/api/proxy?") !== -1) return u;
    var prefix = getOriginPrefix();
    if (prefix && u.indexOf(prefix + "/") === 0) {
      return u.slice(prefix.length);
    }
    try {
      if (window.location.origin && window.location.origin !== "null" && u.indexOf(window.location.origin + "/") === 0) {
        return u.slice(window.location.origin.length);
      }
    } catch (e) {}
    if (u.indexOf("about:srcdoc") === 0) {
      return u.slice("about:srcdoc".length) || "/";
    }
    return u;
  }
  function toAbs(u) {
    try { return new URL(stripOwnOrigin(u), BASE_URL).href; } catch (e) { return u; }
  }
  function unwrapProxyUrl(u) {
    if (!u || typeof u !== "string") return u;
    if (u.indexOf("/api/proxy?") !== -1) {
      try {
        var p = new URL(u, getOriginPrefix() || BASE_URL);
        var inner = p.searchParams.get("url");
        if (inner) return inner;
      } catch (e) {}
    }
    return toAbs(u);
  }
  function looksDownloadable(absUrl) {
    if (!absUrl || typeof absUrl !== "string") return false;
    if (/^(blob:|data:)/i.test(absUrl)) return true;
    try {
      var u = new URL(absUrl);
      if (DOWNLOAD_EXT_RE.test(u.pathname) || DOWNLOAD_PATH_RE.test(u.pathname)) return true;
      if (u.searchParams.get("dl") === "1" || u.searchParams.has("download")) return true;
    } catch (e) {
      if (DOWNLOAD_EXT_RE.test(absUrl) || DOWNLOAD_PATH_RE.test(absUrl)) return true;
    }
    return false;
  }
  function toProxied(u, isDownload, includeRef) {
    if (!u || typeof u !== "string") return u;
    var trimmed = u.trim();
    if (!trimmed || /^(#|javascript:|data:|blob:|mailto:|tel:|about:blank)/i.test(trimmed)) return u;
    if (trimmed.indexOf("/api/proxy?") !== -1) {
      var outExisting = trimmed.startsWith("/") ? getOriginPrefix() + trimmed : trimmed;
      if (PROXY_SESSION && outExisting.indexOf("ps=") === -1) {
        outExisting += (outExisting.indexOf("?") !== -1 ? "&" : "?") + "ps=" + encodeURIComponent(PROXY_SESSION);
      }
      if (PROXY_TOKEN && outExisting.indexOf("pt=") === -1) {
        outExisting += (outExisting.indexOf("?") !== -1 ? "&" : "?") + "pt=" + encodeURIComponent(PROXY_TOKEN);
      }
      return outExisting;
    }
    try {
      var parsed = new URL(stripOwnOrigin(trimmed), BASE_URL);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return u;
      var out = getOriginPrefix() + "/api/proxy?url=" + encodeURIComponent(parsed.href);
      if (PROXY_SESSION) out += "&ps=" + encodeURIComponent(PROXY_SESSION);
      if (PROXY_TOKEN) out += "&pt=" + encodeURIComponent(PROXY_TOKEN);
      if (isDownload) out += "&dl=1";
      if (includeRef) {
        try {
          if (new URL(BASE_URL).origin === parsed.origin) {
            out += "&ref=" + encodeURIComponent(BASE_URL);
          }
        } catch (err) {}
      }
      return out;
    } catch (e) {
      return u;
    }
  }
  function triggerDownload(rawUrl, filename) {
    var absUrl = unwrapProxyUrl(rawUrl);
    if (!absUrl) return;
    if (/^blob:/i.test(absUrl)) {
      try {
        if (rawFetch) {
          rawFetch(absUrl).then(function (r) { return r.blob(); }).then(function (blob) {
            if (blob.size > 16 * 1024 * 1024) return;
            var reader = new FileReader();
            reader.onload = function () {
              try {
                window.parent.postMessage({ type: "vesper-proxy-download", dataUrl: String(reader.result || ""), filename: filename || "" }, "*");
              } catch (e) {}
            };
            reader.readAsDataURL(blob);
          }).catch(function () {});
          return;
        }
      } catch (e) {}
    }
    if (/^data:/i.test(absUrl)) {
      try {
        window.parent.postMessage({ type: "vesper-proxy-download", dataUrl: absUrl, filename: filename || "" }, "*");
      } catch (e) {}
      return;
    }
    if (/^https?:/i.test(absUrl)) {
      try {
        window.parent.postMessage({ type: "vesper-proxy-download", url: absUrl, ref: BASE_URL, filename: filename || "" }, "*");
        return;
      } catch (e) {}
      location.href = toProxied(absUrl, true, true);
    }
  }
  window.__vesperGo = function (u) {
    if (typeof u !== "string") return;
    var trimmed = u.trim();
    if (!trimmed || /^javascript:/i.test(trimmed)) return;
    if (trimmed.charAt(0) === "#") {
      try { location.hash = trimmed; } catch (e) {}
      return;
    }
    var absUrl = unwrapProxyUrl(trimmed);
    if (looksDownloadable(absUrl)) {
      triggerDownload(absUrl, "");
      return;
    }
    if (/^https?:/i.test(absUrl)) {
      try {
        window.parent.postMessage({ type: "vesper-proxy-nav", url: absUrl, title: "", navigate: true }, "*");
        return;
      } catch (e) {}
      location.href = toProxied(absUrl);
    }
  };
  try {
    Object.defineProperty(window, "__vesperHref", {
      configurable: true,
      get: function () { return BASE_URL; },
      set: function (val) { window.__vesperGo(String(val == null ? "" : val)); return val; }
    });
  } catch (e) {}
  var __vesperLoc = {
    href: BASE_URL, origin: "", protocol: "https:", host: "", hostname: "", port: "", pathname: "/", search: "", hash: "",
    assign: function (u) { window.__vesperGo(String(u == null ? "" : u)); },
    replace: function (u) { window.__vesperGo(String(u == null ? "" : u)); },
    reload: function () { window.__vesperGo(BASE_URL); },
    toString: function () { return BASE_URL; }
  };
  function syncVesperLoc() {
    try {
      var u = new URL(BASE_URL);
      __vesperLoc.href = u.href;
      __vesperLoc.origin = u.origin;
      __vesperLoc.protocol = u.protocol;
      __vesperLoc.host = u.host;
      __vesperLoc.hostname = u.hostname;
      __vesperLoc.port = u.port;
      __vesperLoc.pathname = u.pathname;
      __vesperLoc.search = u.search;
      __vesperLoc.hash = u.hash;
    } catch (e) {}
  }
  syncVesperLoc();
  window.__vesperLoc = __vesperLoc;
  try {
    Object.defineProperty(document, "baseURI", {
      configurable: true,
      get: function () { return BASE_URL; }
    });
  } catch (e) {}
  function rewriteSrcset(val) {
    if (!val || typeof val !== "string") return val;
    return val.split(",").map(function (part) {
      var pieces = part.trim().split(/\\s+/);
      if (!pieces[0]) return part;
      pieces[0] = toProxied(pieces[0]);
      return pieces.join(" ");
    }).join(", ");
  }
  var initialStorage = { local: null, session: null };
  try {
    var stIdx = typeof window.name === "string" ? window.name.indexOf("__VESPER_STORAGE__:") : -1;
    if (stIdx >= 0) {
      var parsedInit = JSON.parse(window.name.slice(stIdx + "__VESPER_STORAGE__:".length));
      if (parsedInit && parsedInit.scope === __vesperLoc.origin) {
        initialStorage.local = parsedInit.local || null;
        initialStorage.session = parsedInit.session || null;
      }
      window.name = "";
    }
  } catch (e) {}
  function makeSyncedStorage(kind, seedMap) {
    var map = Object.create(null);
    if (seedMap && typeof seedMap === "object") {
      Object.keys(seedMap).forEach(function (k) { map[k] = String(seedMap[k]); });
    }
    var notify = function (op, key, value) {
      try {
        window.parent.postMessage({
          type: "vesper-proxy-storage",
          scope: __vesperLoc.origin,
          kind: kind,
          op: op,
          key: key || "",
          value: value == null ? "" : String(value)
        }, "*");
      } catch (e) {}
    };
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(map, String(k)) ? map[String(k)] : null; },
      setItem: function (k, v) { var sk = String(k), sv = String(v); map[sk] = sv; notify("set", sk, sv); },
      removeItem: function (k) { var sk = String(k); delete map[sk]; notify("remove", sk, ""); },
      clear: function () { map = Object.create(null); notify("clear", "", ""); },
      key: function (i) { var keys = Object.keys(map); return i >= 0 && i < keys.length ? keys[i] : null; },
      get length() { return Object.keys(map).length; }
    };
  }
  try { void window.localStorage.length; } catch (e) {
    try { Object.defineProperty(window, "localStorage", { value: makeSyncedStorage("local", initialStorage.local), configurable: true }); } catch (err) {}
  }
  try { void window.sessionStorage.length; } catch (e) {
    try { Object.defineProperty(window, "sessionStorage", { value: makeSyncedStorage("session", initialStorage.session), configurable: true }); } catch (err) {}
  }
  try { void document.cookie; } catch (e) {
    try {
      var memCookie = "";
      Object.defineProperty(document, "cookie", {
        get: function () { return memCookie; },
        set: function (v) { memCookie = String(v || ""); },
        configurable: true
      });
    } catch (err) {}
  }
  try {
    if (navigator && !navigator.serviceWorker) {
      Object.defineProperty(navigator, "serviceWorker", {
        value: {
          register: function () { return Promise.resolve({ scope: BASE_URL, active: null, unregister: function () { return Promise.resolve(true); } }); },
          getRegistration: function () { return Promise.resolve(undefined); },
          getRegistrations: function () { return Promise.resolve([]); },
          addEventListener: function () {},
          removeEventListener: function () {},
          ready: new Promise(function () {})
        },
        configurable: true
      });
    }
  } catch (e) {}
  try {
    var origPush = history.pushState.bind(history);
    var origReplace = history.replaceState.bind(history);
    history.pushState = function (s, t, u) {
      if (typeof u === "string") {
        BASE_URL = toAbs(u);
        syncVesperLoc();
        try { window.parent.postMessage({ type: "vesper-proxy-nav", url: BASE_URL, title: document.title || "" }, "*"); } catch (e) {}
      }
      try { return origPush(s, t, toProxied(typeof u === "string" ? u : BASE_URL)); } catch (e) {}
    };
    history.replaceState = function (s, t, u) {
      if (typeof u === "string") {
        BASE_URL = toAbs(u);
        syncVesperLoc();
        try { window.parent.postMessage({ type: "vesper-proxy-nav", url: BASE_URL, title: document.title || "" }, "*"); } catch (e) {}
      }
      try { return origReplace(s, t, toProxied(typeof u === "string" ? u : BASE_URL)); } catch (e) {}
    };
  } catch (e) {}

  // Intercept dynamic element URL setters (script.src, img.src, link.href, iframe.src, setAttribute)
  try {
    function patchUrlProp(Proto, prop, unwrapOnGet) {
      if (!Proto) return;
      var desc = Object.getOwnPropertyDescriptor(Proto, prop);
      if (!desc || !desc.set || !desc.get) return;
      Object.defineProperty(Proto, prop, {
        configurable: true,
        enumerable: desc.enumerable,
        get: function () {
          var v = desc.get.call(this);
          return unwrapOnGet && typeof v === "string" && v.indexOf("/api/proxy?") !== -1 ? unwrapProxyUrl(v) : v;
        },
        set: function (val) { return desc.set.call(this, typeof val === "string" ? toProxied(val) : val); }
      });
    }
    patchUrlProp(window.HTMLScriptElement && HTMLScriptElement.prototype, "src", true);
    patchUrlProp(window.HTMLImageElement && HTMLImageElement.prototype, "src");
    patchUrlProp(window.HTMLIFrameElement && HTMLIFrameElement.prototype, "src");
    patchUrlProp(window.HTMLSourceElement && HTMLSourceElement.prototype, "src");
    patchUrlProp(window.HTMLMediaElement && HTMLMediaElement.prototype, "src");
    patchUrlProp(window.HTMLLinkElement && HTMLLinkElement.prototype, "href");
    if (window.HTMLImageElement) {
      var imgSrcset = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "srcset");
      if (imgSrcset && imgSrcset.set && imgSrcset.get) {
        Object.defineProperty(HTMLImageElement.prototype, "srcset", {
          configurable: true,
          enumerable: imgSrcset.enumerable,
          get: function () { return imgSrcset.get.call(this); },
          set: function (val) { return imgSrcset.set.call(this, rewriteSrcset(val)); }
        });
      }
    }
    var origSetAttr = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (name, value) {
      var lower = String(name || "").toLowerCase();
      if (typeof value === "string") {
        if (lower === "src" || lower === "poster" || lower === "data-src" || lower === "action") {
          value = toProxied(value);
        } else if (lower === "srcset") {
          value = rewriteSrcset(value);
        } else if (lower === "href" && (this.tagName === "LINK" || this.tagName === "AREA")) {
          value = toProxied(value);
        }
      }
      return origSetAttr.call(this, name, value);
    };
  } catch (e) {}

  try {
    window.parent.postMessage({ type: "vesper-proxy-nav", url: BASE_URL, title: document.title || "" }, "*");
  } catch (e) {}
  document.addEventListener("DOMContentLoaded", function () {
    try {
      window.parent.postMessage({ type: "vesper-proxy-nav", url: BASE_URL, title: document.title || "" }, "*");
    } catch (e) {}
  });
  document.addEventListener("click", function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest("a[href]") : null;
    if (!el) return;
    var rawHref = el.getAttribute("href");
    if (!rawHref || rawHref.startsWith("#") || /^javascript:/i.test(rawHref)) return;
    var tAttr = (el.getAttribute("target") || "").toLowerCase();
    if (tAttr === "_blank" || tAttr === "_top" || tAttr === "_parent") {
      el.removeAttribute("target");
    }
    var absUrl = unwrapProxyUrl(rawHref);
    if (el.hasAttribute("download") || looksDownloadable(absUrl)) {
      ev.preventDefault();
      triggerDownload(absUrl, el.getAttribute("download") || "");
      return;
    }
    if (/^https?:/i.test(absUrl)) {
      ev.preventDefault();
      try {
        window.parent.postMessage({ type: "vesper-proxy-nav", url: absUrl, title: "", navigate: true }, "*");
      } catch (e) {
        location.href = toProxied(absUrl);
      }
    }
  }, true);
  try {
    if (window.HTMLAnchorElement && HTMLAnchorElement.prototype && HTMLAnchorElement.prototype.click) {
      var origAnchorClick = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        var raw = this.getAttribute ? this.getAttribute("href") : "";
        if (raw && !raw.startsWith("#") && !/^javascript:/i.test(raw)) {
          var abs = unwrapProxyUrl(raw);
          if ((this.hasAttribute && this.hasAttribute("download")) || looksDownloadable(abs)) {
            triggerDownload(abs, (this.getAttribute && this.getAttribute("download")) || "");
            return;
          }
          if (/^https?:/i.test(abs)) {
            try {
              window.parent.postMessage({ type: "vesper-proxy-nav", url: abs, title: "", navigate: true }, "*");
              return;
            } catch (e) {}
          }
        }
        return origAnchorClick.apply(this, arguments);
      };
    }
  } catch (e) {}
  document.addEventListener("submit", function (ev) {
    var form = ev.target;
    if (!form || form.tagName !== "FORM") return;
    var rawAction = form.getAttribute("action") || BASE_URL;
    var actionAbs = unwrapProxyUrl(rawAction);
    var method = (form.getAttribute("method") || "GET").toUpperCase();
    if (method === "GET") {
      ev.preventDefault();
      try {
        var target = new URL(actionAbs);
        var fd = new FormData(form);
        fd.forEach(function (v, k) {
          if (typeof v === "string") target.searchParams.set(k, v);
        });
        window.parent.postMessage({ type: "vesper-proxy-nav", url: target.href, title: "", navigate: true }, "*");
      } catch (e) {}
    } else {
      form.setAttribute("action", toProxied(actionAbs, false, true));
    }
  }, true);
  if (rawFetch) {
    window.fetch = function (input, init) {
      var nextInit = init;
      if (nextInit && nextInit.mode === "same-origin") {
        nextInit = Object.assign({}, nextInit, { mode: "cors" });
      }
      if (typeof input === "string") {
        input = toProxied(input, false, true);
      } else if (typeof URL !== "undefined" && input instanceof URL) {
        input = toProxied(input.href, false, true);
      } else if (input && typeof Request !== "undefined" && input instanceof Request) {
        try {
          input = new Request(toProxied(input.url, false, true), input);
        } catch (e) {}
      }
      return rawFetch(input, nextInit);
    };
  }
  if (window.XMLHttpRequest) {
    var origOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      var args = Array.prototype.slice.call(arguments);
      if (typeof url === "string") args[1] = toProxied(url, false, true);
      else if (typeof URL !== "undefined" && url instanceof URL) args[1] = toProxied(url.href, false, true);
      return origOpen.apply(this, args);
    };
  }
  if (navigator && navigator.sendBeacon) {
    navigator.sendBeacon = function (url, data) {
      try {
        if (window.fetch) {
          window.fetch(toProxied(String(url)), { method: "POST", body: data, keepalive: true }).catch(function () {});
        }
      } catch (e) {}
      return true;
    };
  }
  var popupHandles = {};
  var popupSeq = 0;
  var myPopupId = "";
  try {
    if (typeof window.name === "string" && window.name.indexOf("__VESPER_POPUP__:") === 0) {
      var pPipe = window.name.indexOf("|");
      myPopupId = pPipe > 17 ? window.name.slice(17, pPipe) : window.name.slice(17);
    }
  } catch (e) {}

  if (myPopupId) {
    try {
      var origClose = window.close;
      window.close = function () {
        try {
          window.parent.postMessage({ type: "vesper-proxy-popup-close", popupId: myPopupId }, "*");
        } catch (e) {}
        try { if (origClose) origClose.call(window); } catch (e) {}
      };
    } catch (e) {}
    try {
      var fakeOpener = {
        closed: false,
        focus: function () {},
        postMessage: function (msg, targetOrigin) {
          try {
            window.parent.postMessage({
              type: "vesper-proxy-opener-msg",
              popupId: myPopupId,
              payload: msg,
              origin: BASE_ORIGIN,
              targetOrigin: typeof targetOrigin === "string" ? targetOrigin : "*",
            }, "*");
          } catch (e) {}
        },
        location: {
          get href() { return BASE_URL; },
          set href(v) {
            if (typeof v === "string" && v) {
              var nextAbs = unwrapProxyUrl(v);
              try {
                window.parent.postMessage({ type: "vesper-proxy-opener-nav", popupId: myPopupId, url: nextAbs }, "*");
              } catch (e) {}
            }
          },
          replace: function (v) { this.href = v; },
          assign: function (v) { this.href = v; },
        },
      };
      Object.defineProperty(window, "opener", {
        configurable: true,
        get: function () { return fakeOpener; },
      });
    } catch (e) {}
  }

  window.addEventListener("message", function (ev) {
    var d = ev && ev.data;
    if (!d || typeof d !== "object") return;
    if (d.type === "vesper-proxy-popup-closed" && d.popupId && popupHandles[d.popupId]) {
      popupHandles[d.popupId].closed = true;
      delete popupHandles[d.popupId];
    } else if (d.type === "vesper-proxy-deliver-opener-msg") {
      try {
        window.dispatchEvent(new MessageEvent("message", {
          data: d.payload,
          origin: typeof d.origin === "string" ? d.origin : BASE_ORIGIN,
        }));
      } catch (e) {}
    } else if (d.type === "vesper-proxy-deliver-popup-msg") {
      try {
        window.dispatchEvent(new MessageEvent("message", {
          data: d.payload,
          origin: typeof d.origin === "string" ? d.origin : BASE_ORIGIN,
        }));
      } catch (e) {}
    }
  });

  window.open = function (u, winName) {
    var raw = typeof u === "string" ? u.trim() : (u && typeof u.href === "string" ? u.href.trim() : "");
    var isBlank = !raw || raw === "about:blank";
    var abs = isBlank ? "" : unwrapProxyUrl(raw);
    if (abs && looksDownloadable(abs)) {
      triggerDownload(abs, "");
      return null;
    }
    var pid = "vp_" + (++popupSeq) + "_" + Date.now().toString(36);
    var titleStr = typeof winName === "string" && winName !== "_blank" ? winName : "";
    var currentPopupUrl = abs || "about:blank";
    var sendOpen = function (targetUrl) {
      if (!targetUrl || targetUrl === "about:blank") return;
      var resolved = unwrapProxyUrl(targetUrl);
      if (looksDownloadable(resolved)) {
        triggerDownload(resolved, "");
        return;
      }
      currentPopupUrl = resolved;
      try {
        window.parent.postMessage({
          type: "vesper-proxy-popup",
          popupId: pid,
          url: resolved,
          title: titleStr,
        }, "*");
      } catch (e) {
        location.href = toProxied(resolved);
      }
    };

    var locObj = {
      get href() { return currentPopupUrl; },
      set href(v) { if (typeof v === "string") sendOpen(v); },
      assign: function (v) { if (typeof v === "string") sendOpen(v); },
      replace: function (v) { if (typeof v === "string") sendOpen(v); },
      toString: function () { return currentPopupUrl; },
    };

    var handle = {
      closed: false,
      name: titleStr,
      focus: function () {},
      blur: function () {},
      close: function () {
        this.closed = true;
        try {
          window.parent.postMessage({ type: "vesper-proxy-popup-close", popupId: pid }, "*");
        } catch (e) {}
      },
      postMessage: function (msg, targetOrigin) {
        try {
          window.parent.postMessage({
            type: "vesper-proxy-popup-msg",
            popupId: pid,
            payload: msg,
            origin: BASE_ORIGIN,
            targetOrigin: typeof targetOrigin === "string" ? targetOrigin : "*",
          }, "*");
        } catch (e) {}
      },
      get location() { return locObj; },
      set location(v) { if (typeof v === "string") sendOpen(v); },
    };
    popupHandles[pid] = handle;

    if (abs && /^https?:/i.test(abs)) {
      sendOpen(abs);
    }
    return handle;
  };
})();
</script>`;

  let effectiveBase = base;
  const baseMatch = html.match(/<base\b[^>]*href=["']([^"']+)["'][^>]*>/i);
  if (baseMatch?.[1]) {
    try {
      effectiveBase = new URL(baseMatch[1], base);
    } catch {
      effectiveBase = base;
    }
  }

  const preservedScripts: string[] = [];
  const tokenized = html.replace(
    /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
    (_m, attrs, body) => {
      const idx = preservedScripts.length;
      const rewrittenAttrs = String(attrs || "").replace(
        /\b(src)=["']([^"']+)["']/gi,
        (_a, attr, val) => `${attr}="${toProxyEndpoint(val, effectiveBase, proxyOrigin, proxySession, proxyToken)}"`,
      );
      const hasSrc = /\bsrc\s*=/i.test(String(attrs || ""));
      const typeMatch = String(attrs || "").match(/\btype\s*=\s*["']([^"']+)["']/i);
      const isJsScript =
        !hasSrc &&
        (!typeMatch ||
          /^(text\/javascript|application\/javascript|module)$/i.test(typeMatch[1].trim()));
      const nextBody = isJsScript
        ? rewriteLocationAssignments(String(body || ""))
        : String(body || "");
      preservedScripts.push(`<script${rewrittenAttrs}>${nextBody}</script>`);
      return `__VESPER_SCRIPT_SLOT_${idx}__`;
    },
  );

  let out = tokenized
    .replace(/<base\b[^>]*>/gi, "")
    .replace(/<meta\b[^>]*http-equiv=["']content-security-policy["'][^>]*>/gi, "")
    .replace(/\s+(integrity|crossorigin)=["'][^"']*["']/gi, "")
    .replace(
      /<meta\b([^>]*http-equiv=["']refresh["'][^>]*content=["']\s*\d+\s*;\s*url=)([^"']+)(["'][^>]*)>/gi,
      (_m, pre, targetUrl, post) =>
        `<meta${pre}${toProxyEndpoint(targetUrl, effectiveBase, proxyOrigin, proxySession, proxyToken)}${post}>`,
    )
    .replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_m, open, css, close) => {
      const rewrittenCss = String(css).replace(
        /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi,
        (_u, q, assetUrl) => `url(${q}${toProxyEndpoint(assetUrl, effectiveBase, proxyOrigin, proxySession, proxyToken)}${q})`,
      );
      return `${open}${rewrittenCss}${close}`;
    })
    .replace(/\b(href|src|action|poster|data-src)=["']([^"']+)["']/gi, (_m, attr, val) => {
      const next = toProxyEndpoint(val, effectiveBase, proxyOrigin, proxySession, proxyToken);
      return `${attr}="${next}"`;
    })
    .replace(/\bsrcset=["']([^"']+)["']/gi, (_m, val) => {
      const rewritten = String(val)
        .split(",")
        .map((part) => {
          const pieces = part.trim().split(/\s+/);
          if (!pieces[0]) return part;
          pieces[0] = toProxyEndpoint(pieces[0], effectiveBase, proxyOrigin, proxySession, proxyToken);
          return pieces.join(" ");
        })
        .join(", ");
      return `srcset="${rewritten}"`;
    })
    .replace(/\b(on[a-z]+)=(["'])([\s\S]*?)\2/gi, (_m, attr, quote, handler) => {
      const code = String(handler || "");
      if (!code.includes("location")) return `${attr}=${quote}${code}${quote}`;
      const rewritten = rewriteLocationAssignments(code);
      return `${attr}=${quote}${rewritten}${quote}`;
    });

  out = out.replace(/__VESPER_SCRIPT_SLOT_(\d+)__/g, (_m, n) => {
    const idx = Number(n);
    return preservedScripts[idx] ?? "";
  });

  if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head[^>]*>/i, (m) => `${m}${navShim}`);
  } else {
    out = `${navShim}${out}`;
  }
  return out;
}

function escapeSearchHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function decodeHtmlEntitiesQuick(str: string): string {
  return str
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#183;|&middot;/gi, "·")
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    });
}

function unwrapSearchRedirectHref(rawHref: string): string {
  const unescaped = rawHref.replace(/&amp;/gi, "&").trim();
  try {
    const parsed = new URL(unescaped);
    if (parsed.hostname.endsWith("bing.com") && parsed.pathname.startsWith("/ck/a")) {
      const b64 = parsed.searchParams.get("u");
      if (b64 && b64.startsWith("a1")) {
        const norm = b64.slice(2).replace(/-/g, "+").replace(/_/g, "/");
        const decoded = Buffer.from(norm, "base64").toString("utf8");
        if (/^https?:\/\//i.test(decoded)) {
          return decoded;
        }
      }
    }
    if (
      parsed.hostname.endsWith("duckduckgo.com") &&
      parsed.pathname.startsWith("/l/")
    ) {
      const uddg = parsed.searchParams.get("uddg");
      if (uddg && /^https?:\/\//i.test(uddg)) {
        return uddg;
      }
    }
  } catch {
    // Keep original if parsing fails
  }
  return unescaped;
}

interface FallbackSearchResult {
  title: string;
  url: string;
  snippet: string;
}

async function fetchFallbackSearchResults(
  query: string,
  signal?: AbortSignal,
): Promise<FallbackSearchResult[]> {
  const results: FallbackSearchResult[] = [];

  // 1. Try Bing Web Search HTML
  try {
    const resp = await fetch(
      `https://www.bing.com/search?q=${encodeURIComponent(query)}`,
      {
        headers: {
          "user-agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          "accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
          "accept-language": "en-US,en;q=0.9",
        },
        signal,
      },
    );
    if (resp.ok) {
      const html = await resp.text();
      for (const m of html.matchAll(/<li class="b_algo"[\s\S]*?<\/li>/gi)) {
        const block = m[0];
        const linkMatch = block.match(
          /<h2[^>]*>[\s\S]*?<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i,
        );
        if (!linkMatch) continue;
        const url = unwrapSearchRedirectHref(linkMatch[1]);
        if (!/^https?:\/\//i.test(url)) continue;
        const title = decodeHtmlEntitiesQuick(
          linkMatch[2].replace(/<[^>]+>/g, "").trim(),
        );
        if (!title) continue;
        const snipMatch =
          block.match(/<div class="b_caption"[^>]*>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i) ||
          block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
        const snippet = snipMatch
          ? decodeHtmlEntitiesQuick(snipMatch[1].replace(/<[^>]+>/g, "").trim())
          : "";
        results.push({ title, url, snippet });
        if (results.length >= 12) break;
      }
    }
  } catch {
    // Fall through to Wikipedia API fallback
  }

  if (results.length > 0) return results;

  // 2. Wikipedia OpenSearch / Query API fallback
  try {
    const resp = await fetch(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=10&format=json`,
      {
        headers: {
          "user-agent": "VesperWorkspace/2.0 (Browser Search Fallback)",
          "accept": "application/json",
        },
        signal,
      },
    );
    if (resp.ok) {
      const data = (await resp.json()) as {
        query?: {
          search?: Array<{ title?: string; snippet?: string; pageid?: number }>;
        };
      };
      for (const item of data.query?.search || []) {
        if (!item.title) continue;
        results.push({
          title: item.title,
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/\s+/g, "_"))}`,
          snippet: decodeHtmlEntitiesQuick(
            String(item.snippet || "").replace(/<[^>]+>/g, "").trim(),
          ),
        });
      }
    }
  } catch {
    // Return whatever results exist
  }

  return results;
}

function renderFallbackSearchHtml(
  query: string,
  results: FallbackSearchResult[],
): string {
  const safeQuery = escapeSearchHtml(query);
  const cards = results
    .map((item) => {
      let displayHost = item.url;
      try {
        const u = new URL(item.url);
        displayHost = `${u.hostname.replace(/^www\./, "")}${u.pathname !== "/" ? u.pathname : ""}`;
      } catch {
        // Keep raw URL
      }
      return `<article class="res"><a class="title" href="${escapeSearchHtml(item.url)}">${escapeSearchHtml(item.title)}</a><div class="url">${escapeSearchHtml(displayHost)}</div>${item.snippet ? `<p class="snip">${escapeSearchHtml(item.snippet)}</p>` : ""}</article>`;
    })
    .join("");

  const bodySection = !query
    ? `<div class="empty"><h2>Web Search</h2><p>Enter any query above to search the web privately through Vesper.</p></div>`
    : results.length > 0
      ? `<div class="meta">Showing ${results.length} results for &ldquo;${safeQuery}&rdquo;</div>${cards}`
      : `<div class="empty"><h2>No results for &ldquo;${safeQuery}&rdquo;</h2><p>Try a different search term or enter a full website URL like wikipedia.org in the address bar.</p></div>`;

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeQuery ? `${safeQuery} - Search` : "Web Search"}</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;background:#100f1a;color:#eceaf8;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.5}
  .top{position:sticky;top:0;z-index:10;background:rgba(20,18,32,.94);backdrop-filter:blur(12px);border-bottom:1px solid rgba(255,255,255,.09);padding:14px 20px}
  .wrap{max-width:760px;margin:0 auto}
  form{display:flex;gap:8px;max-width:760px;margin:0 auto}
  input{flex:1;height:40px;padding:0 14px;border-radius:999px;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.06);color:#fff;font-size:14px;outline:none}
  input:focus{border-color:#a78bfa}
  button{height:40px;padding:0 18px;border-radius:999px;border:1px solid rgba(167,139,250,.4);background:rgba(167,139,250,.24);color:#fff;font-size:13px;font-weight:600;cursor:pointer}
  button:hover{background:rgba(167,139,250,.36)}
  main{max-width:760px;margin:0 auto;padding:22px 20px 60px}
  .meta{font-size:12px;color:#9e9bb8;margin-bottom:16px}
  .res{padding:14px 16px;margin-bottom:12px;border-radius:14px;border:1px solid rgba(255,255,255,.08);background:rgba(24,22,38,.78);transition:border-color .15s,background .15s}
  .res:hover{border-color:rgba(167,139,250,.4);background:rgba(30,27,48,.94)}
  .title{display:inline-block;font-size:16px;font-weight:600;color:#c4b5fd;text-decoration:none;margin-bottom:2px}
  .title:hover{text-decoration:underline;color:#fff}
  .url{font-size:12px;color:#7ee787;word-break:break-all;margin-bottom:6px}
  .snip{margin:0;font-size:13px;color:#cbc7e3}
  .empty{margin:40px auto;max-width:460px;padding:28px;border-radius:16px;border:1px solid rgba(255,255,255,.1);background:rgba(24,22,38,.84);text-align:center}
  .empty h2{margin:0 0 8px;font-size:18px}
  .empty p{margin:0;font-size:13px;color:#a5a1c0}
</style></head>
<body>
  <header class="top">
    <form action="https://www.bing.com/search" method="GET">
      <input type="text" name="q" value="${safeQuery}" placeholder="Search the web..." />
      <button type="submit">Search</button>
    </form>
  </header>
  <main>${bodySection}</main>
</body></html>`;
}

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  const isProduction = process.env.NODE_ENV === "production";
  const distDir = path.resolve(ROOT_DIR, "dist");

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path === "/api/proxy") return next();
    return express.json({ limit: "512kb" })(req, res, next);
  });

  app.get("/robots.txt", (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.send(
      [
        "User-agent: *",
        "Disallow: /api/",
        "Disallow: /_assets_cdn/",
        "Disallow: /_gn_",
        "Disallow: /_seraph/",
        "Disallow: /_tglsc/",
        "Disallow: /misc/",
      ].join("\n"),
    );
  });

  // 1. Arcade & Proxy API Routes
  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true, runtime: IS_VERCEL ? "vercel" : "node" });
  });

  app.get("/api/proxy/info", (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");

    const ownHosts = getOwnHosts(req);
    if (
      isAutomatedBotRequest(req) ||
      isDisallowedOriginOrHotlink(req, ownHosts, { allowNullOrigin: false })
    ) {
      return res.status(403).json({ error: "Direct automated proxy access is blocked." });
    }

    const ip = getClientIp(req);
    const rate = checkEndpointRateLimit("proxy-info", ip, 40, 60_000);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSec));
      return res.status(429).json({ error: "Too many proxy session requests." });
    }

    const existingCookieToken = extractCookieValue(req, PROXY_PASS_COOKIE);
    const existingCheck = existingCookieToken
      ? verifyProxyToken(existingCookieToken, ip)
      : { valid: false, unlocked: false };

    const accessCodeRequired = Boolean(getConfiguredProxyAccessCode());
    const unlocked = !accessCodeRequired || (existingCheck.valid && existingCheck.unlocked);
    const proxyToken = mintProxyToken(ip, unlocked);
    setProxyPassCookie(req, res, proxyToken);

    return res.json({
      epoxyTls: true,
      wispAvailable: !IS_VERCEL,
      wispPath: "/wisp/",
      chatWsAvailable: !IS_VERCEL,
      chatWsPath: "/ws/chat",
      serverEnabled: isServerProxyEnabled(),
      accessCodeRequired,
      unlocked,
      strictTokenSigning: hasConfiguredProxySecret(),
      proxyToken,
    });
  });

  app.post("/api/proxy/unlock", (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    const ownHosts = getOwnHosts(req);
    if (
      isAutomatedBotRequest(req) ||
      isDisallowedOriginOrHotlink(req, ownHosts, { allowNullOrigin: false })
    ) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const ip = getClientIp(req);
    const rate = checkEndpointRateLimit("proxy-unlock", ip, 8, 15 * 60 * 1000);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSec));
      return res.status(429).json({ error: "Too many unlock attempts. Try again later." });
    }

    const candidate = typeof req.body?.code === "string" ? req.body.code.trim() : "";
    if (!verifyAccessCodeConstantTime(candidate)) {
      return res.status(403).json({ error: "Invalid proxy access code." });
    }

    const proxyToken = mintProxyToken(ip, true);
    setProxyPassCookie(req, res, proxyToken);
    return res.json({ unlocked: true, proxyToken });
  });

  // 1a. Custom Vesper Accounts & Chat API (No Firebase required)
  const extractBearerToken = (req: Request): string => {
    const authHeader = String(req.headers.authorization || "").trim();
    if (!authHeader.toLowerCase().startsWith("bearer ")) return "";
    return authHeader.slice(7).trim();
  };

  const requireChatAuth = (req: Request, res: Response): ChatUserProfile | null => {
    const token = extractBearerToken(req);
    const user = chatStore.verifyToken(token);
    if (!user) {
      res.status(401).json({ error: "Sign in to your Vesper account to continue." });
      return null;
    }
    return user;
  };

  const handleChatError = (res: Response, error: unknown) => {
    if (error instanceof ChatServiceError) {
      return res.status(error.status).json({ error: error.message });
    }
    const message = error instanceof Error ? error.message : "Chat request failed";
    return res.status(500).json({ error: message });
  };

  app.post("/api/auth/signup", async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        username?: string;
        password?: string;
        displayName?: string;
        avatarColor?: string;
        bio?: string;
      };
      const result = await chatStore.signup({
        username: String(body.username || ""),
        password: String(body.password || ""),
        displayName: typeof body.displayName === "string" ? body.displayName : undefined,
        avatarColor: typeof body.avatarColor === "string" ? body.avatarColor : undefined,
        bio: typeof body.bio === "string" ? body.bio : undefined,
      });
      return res.status(201).json(result);
    } catch (error) {
      return handleChatError(res, error);
    }
  });

  app.post("/api/auth/signin", async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as { username?: string; password?: string };
      const rateKey = String(req.ip || req.headers["x-forwarded-for"] || "client")
        .split(",")[0]
        .trim();
      const result = await chatStore.signin({
        username: String(body.username || ""),
        password: String(body.password || ""),
        rateKey,
      });
      return res.json(result);
    } catch (error) {
      return handleChatError(res, error);
    }
  });

  app.get("/api/auth/me", (req: Request, res: Response) => {
    const user = requireChatAuth(req, res);
    if (!user) return;
    return res.json({ profile: user });
  });

  app.post("/api/auth/profile", (req: Request, res: Response) => {
    const user = requireChatAuth(req, res);
    if (!user) return;
    try {
      const body = (req.body || {}) as {
        displayName?: string;
        avatarColor?: string;
        bio?: string;
      };
      const profile = chatStore.updateProfile(user.uid, {
        displayName: typeof body.displayName === "string" ? body.displayName : undefined,
        avatarColor: typeof body.avatarColor === "string" ? body.avatarColor : undefined,
        bio: typeof body.bio === "string" ? body.bio : undefined,
      });
      return res.json({ profile });
    } catch (error) {
      return handleChatError(res, error);
    }
  });

  app.post("/api/auth/signout", (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    chatStore.revokeToken(token);
    return res.json({ ok: true });
  });

  app.get("/api/chat/state", (req: Request, res: Response) => {
    const user = requireChatAuth(req, res);
    if (!user) return;
    try {
      const channelId =
        typeof req.query.channelId === "string" ? req.query.channelId.trim() : undefined;
      return res.json(chatStore.getFullStateForUser(user.uid, channelId));
    } catch (error) {
      return handleChatError(res, error);
    }
  });

  app.get("/api/chat/channels/:channelId/messages", (req: Request, res: Response) => {
    const user = requireChatAuth(req, res);
    if (!user) return;
    try {
      const channelId = String(req.params.channelId || "").trim();
      const messages = chatStore.getMessagesForChannel(channelId, user.uid);
      return res.json({ channelId, messages });
    } catch (error) {
      return handleChatError(res, error);
    }
  });

  app.post("/api/chat/channels", (req: Request, res: Response) => {
    const user = requireChatAuth(req, res);
    if (!user) return;
    try {
      const body = (req.body || {}) as { name?: string; description?: string };
      const channel = chatStore.createPublicChannel(user.uid, {
        name: String(body.name || ""),
        description: typeof body.description === "string" ? body.description : undefined,
      });
      return res.status(201).json({ channel });
    } catch (error) {
      return handleChatError(res, error);
    }
  });

  app.post("/api/chat/dm", (req: Request, res: Response) => {
    const user = requireChatAuth(req, res);
    if (!user) return;
    try {
      const body = (req.body || {}) as { targetUid?: string };
      const channel = chatStore.openOrCreateDm(user.uid, String(body.targetUid || ""));
      return res.json({ channel });
    } catch (error) {
      return handleChatError(res, error);
    }
  });

  app.post("/api/chat/channels/:channelId/messages", (req: Request, res: Response) => {
    const user = requireChatAuth(req, res);
    if (!user) return;
    try {
      const channelId = String(req.params.channelId || "").trim();
      const body = (req.body || {}) as { text?: string };
      const result = chatStore.sendMessage(user.uid, channelId, String(body.text || ""));
      return res.status(201).json(result);
    } catch (error) {
      return handleChatError(res, error);
    }
  });

  app.delete(
    "/api/chat/channels/:channelId/messages/:messageId",
    (req: Request, res: Response) => {
      const user = requireChatAuth(req, res);
      if (!user) return;
      try {
        const channelId = String(req.params.channelId || "").trim();
        const messageId = String(req.params.messageId || "").trim();
        const deleted = chatStore.deleteMessage(user.uid, channelId, messageId);
        if (!deleted) {
          return res.status(404).json({ error: "Message not found" });
        }
        return res.json({ deleted: true, channelId, messageId });
      } catch (error) {
        return handleChatError(res, error);
      }
    },
  );

  interface StoredProxyCookie {
    name: string;
    value: string;
    domain: string;
    hostOnly: boolean;
    path: string;
    secure: boolean;
    expiresAt: number | null;
  }
  const proxyCookieJars = new Map<string, StoredProxyCookie[]>();
  const MAX_COOKIE_SESSIONS = 120;
  const MAX_COOKIES_PER_SESSION = 80;

  const sanitizeProxySession = (raw: unknown): string => {
    const s = String(raw || "").trim();
    return /^[a-zA-Z0-9_-]{8,64}$/.test(s) ? s : "";
  };

  const storeSetCookies = (sessionId: string, reqUrl: URL, setCookies: string[]) => {
    if (!sessionId || !setCookies.length) return;
    if (!proxyCookieJars.has(sessionId) && proxyCookieJars.size >= MAX_COOKIE_SESSIONS) {
      const oldestKey = proxyCookieJars.keys().next().value;
      if (oldestKey) proxyCookieJars.delete(oldestKey);
    }
    const jar = proxyCookieJars.get(sessionId) || [];
    const reqHost = reqUrl.hostname.toLowerCase();
    for (const rawHeader of setCookies) {
      const parts = rawHeader.split(";").map((p) => p.trim()).filter(Boolean);
      if (!parts.length) continue;
      const eqIdx = parts[0].indexOf("=");
      if (eqIdx <= 0) continue;
      const name = parts[0].slice(0, eqIdx).trim();
      const value = parts[0].slice(eqIdx + 1).trim();
      let domain = reqHost;
      let hostOnly = true;
      let cookiePath = "/";
      let secure = false;
      let expiresAt: number | null = null;
      for (let idx = 1; idx < parts.length; idx++) {
        const attr = parts[idx];
        const aEq = attr.indexOf("=");
        const k = (aEq >= 0 ? attr.slice(0, aEq) : attr).trim().toLowerCase();
        const v = aEq >= 0 ? attr.slice(aEq + 1).trim() : "";
        if (k === "domain" && v) {
          const cleanDom = v.replace(/^\.+/, "").toLowerCase();
          if (reqHost === cleanDom || reqHost.endsWith(`.${cleanDom}`)) {
            domain = cleanDom;
            hostOnly = false;
          }
        } else if (k === "path" && v.startsWith("/")) {
          cookiePath = v;
        } else if (k === "secure") {
          secure = true;
        } else if (k === "max-age") {
          const secs = Number(v);
          if (Number.isFinite(secs)) expiresAt = Date.now() + secs * 1000;
        } else if (k === "expires" && v && expiresAt === null) {
          const parsed = Date.parse(v);
          if (Number.isFinite(parsed)) expiresAt = parsed;
        }
      }
      const existingIdx = jar.findIndex(
        (c) => c.name === name && c.domain === domain && c.path === cookiePath,
      );
      if (expiresAt !== null && expiresAt <= Date.now()) {
        if (existingIdx >= 0) jar.splice(existingIdx, 1);
        continue;
      }
      const entry: StoredProxyCookie = { name, value, domain, hostOnly, path: cookiePath, secure, expiresAt };
      if (existingIdx >= 0) {
        jar[existingIdx] = entry;
      } else {
        if (jar.length >= MAX_COOKIES_PER_SESSION) jar.shift();
        jar.push(entry);
      }
    }
    proxyCookieJars.set(sessionId, jar);
  };

  const buildCookieHeader = (sessionId: string, reqUrl: URL): string => {
    if (!sessionId) return "";
    const jar = proxyCookieJars.get(sessionId);
    if (!jar || !jar.length) return "";
    const now = Date.now();
    const host = reqUrl.hostname.toLowerCase();
    const reqPath = reqUrl.pathname || "/";
    const isHttps = reqUrl.protocol === "https:";
    const matched: string[] = [];
    for (let i = jar.length - 1; i >= 0; i--) {
      const c = jar[i];
      if (c.expiresAt !== null && c.expiresAt <= now) {
        jar.splice(i, 1);
        continue;
      }
      if (c.secure && !isHttps) continue;
      const domOk = c.hostOnly ? host === c.domain : host === c.domain || host.endsWith(`.${c.domain}`);
      if (!domOk) continue;
      if (!reqPath.startsWith(c.path)) continue;
      matched.push(`${c.name}=${c.value}`);
    }
    return matched.reverse().join("; ");
  };

  const applyProxyCorsHeaders = (
    req: Request,
    res: Response,
    ownHosts: Set<string>,
    isPreflight = false,
  ) => {
    const reqOrigin = typeof req.headers.origin === "string" ? req.headers.origin.trim() : "";
    const reqHeaders = String(
      req.headers["access-control-request-headers"] ||
        "Content-Type, Authorization, X-Requested-With, X-Vesper-Proxy-Token",
    );
    if (reqOrigin) {
      let allowedOrigin = "";
      if (reqOrigin === "null") {
        allowedOrigin = "null";
      } else {
        try {
          const parsedOrigin = new URL(reqOrigin);
          if (
            ownHosts.has(parsedOrigin.host.toLowerCase()) ||
            ownHosts.has(parsedOrigin.hostname.toLowerCase())
          ) {
            allowedOrigin = reqOrigin;
            res.setHeader("Access-Control-Allow-Credentials", "true");
          }
        } catch {
          allowedOrigin = "";
        }
      }
      if (allowedOrigin) {
        res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
        res.setHeader("Vary", "Origin");
      }
    }
    if (isPreflight) {
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS");
    }
    res.setHeader("Access-Control-Allow-Headers", reqHeaders);
    res.setHeader("Access-Control-Expose-Headers", "X-Vesper-Proxied-Url");
  };

  app.options("/api/proxy", (req: Request, res: Response) => {
    const ownHosts = getOwnHosts(req);
    if (isDisallowedOriginOrHotlink(req, ownHosts, { allowNullOrigin: true })) {
      return res.status(403).end();
    }
    applyProxyCorsHeaders(req, res, ownHosts, true);
    return res.status(204).end();
  });

  app.all(
    "/api/proxy",
    express.raw({ type: "*/*", limit: "1mb" }),
    async (req: Request, res: Response) => {
      const ownHosts = getOwnHosts(req);
      res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
      res.setHeader("Cache-Control", "no-store");

      if (!isServerProxyEnabled()) {
        return res.status(503).json({
          error:
            "Server HTTP proxy is paused to protect deployment capacity. Switch Proxy Mode to Epoxy TLS (Wisp) in Settings.",
          code: "PROXY_DISABLED",
        });
      }

      if (
        isAutomatedBotRequest(req) ||
        isDisallowedOriginOrHotlink(req, ownHosts, { allowNullOrigin: true })
      ) {
        return res.status(403).json({
          error: "External hotlinking and automated proxy requests are not allowed.",
          code: "PROXY_FORBIDDEN",
        });
      }

      applyProxyCorsHeaders(req, res, ownHosts, false);
      const reqOrigin = typeof req.headers.origin === "string" ? req.headers.origin.trim() : "";

      const ip = getClientIp(req);
      const queryToken = typeof req.query.pt === "string" ? req.query.pt.trim() : "";
      const headerToken =
        typeof req.headers["x-vesper-proxy-token"] === "string"
          ? req.headers["x-vesper-proxy-token"].trim()
          : "";
      const cookieToken = extractCookieValue(req, PROXY_PASS_COOKIE);

      const candidateTokens = [queryToken, headerToken, cookieToken].filter(Boolean);
      let tokenVerified = false;
      let tokenUnlocked = false;
      let instanceMismatch = false;

      for (const candidate of candidateTokens) {
        const checked = verifyProxyToken(candidate, ip);
        if (checked.valid) {
          tokenVerified = true;
          tokenUnlocked = checked.unlocked;
          break;
        }
        if (checked.reason === "instance-mismatch") {
          instanceMismatch = true;
        }
      }

      const accessCodeRequired = Boolean(getConfiguredProxyAccessCode());
      if (accessCodeRequired && (!tokenVerified || !tokenUnlocked)) {
        return res.status(401).json({
          error: "Enter the proxy access code in Proxy Settings to use the server proxy.",
          code: "ACCESS_CODE_REQUIRED",
        });
      }

      const allowCrossInstanceFallback =
        IS_VERCEL && !hasConfiguredProxySecret() && instanceMismatch && !accessCodeRequired;

      if (!tokenVerified && !allowCrossInstanceFallback) {
        return res.status(403).json({
          error: "A valid Vesper proxy session is required.",
          code: "PROXY_TOKEN_REQUIRED",
        });
      }

      const rawTarget = String(req.query.url || "").trim();
      if (!rawTarget) {
        return res.status(400).json({ error: "Missing url query parameter" });
      }
      if (rawTarget.length > PROXY_LIMITS.maxUrlLength) {
        return res.status(400).json({ error: "URL exceeds maximum length" });
      }

      const method = req.method.toUpperCase();
      if (!["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"].includes(method)) {
        return res.status(405).json({ error: "Method not allowed" });
      }

      const lease = acquireProxyLease(ip, method, tokenVerified ? 1 : 0.5);
      if (!lease.allowed) {
        if (lease.retryAfterSec) {
          res.setHeader("Retry-After", String(lease.retryAfterSec));
        }
        return res.status(lease.status).json({
          error: lease.error || "Proxy rate limit exceeded.",
          code: "PROXY_RATE_LIMITED",
        });
      }

      const proxySession = sanitizeProxySession(req.query.ps);
      const activeProxyToken = tokenVerified
        ? queryToken || headerToken || cookieToken
        : mintProxyToken(ip, !accessCodeRequired);
      const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https")
        .split(",")[0]
        .trim();
      const host = String(req.headers["x-forwarded-host"] || req.get("host") || "")
        .split(",")[0]
        .trim();
      const proxyOrigin = host ? `${proto}://${host}` : "";

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), PROXY_LIMITS.upstreamTimeoutMs);
      const onResClose = () => {
        if (!res.writableEnded) controller.abort();
      };
      res.on("close", onResClose);

      try {
        const unwrappedTarget = unwrapSearchRedirectHref(rawTarget);
        let currentUrl = await validateProxyUrl(unwrappedTarget, ownHosts);
        const isExplicitDownload = String(req.query.dl || "") === "1";
        let validatedReferer = `${currentUrl.origin}/`;
        const rawRef = String(req.query.ref || "").trim();
        if (rawRef) {
          try {
            const parsedRef = new URL(rawRef);
            if (
              (parsedRef.protocol === "http:" || parsedRef.protocol === "https:") &&
              !parsedRef.username &&
              !parsedRef.password &&
              parsedRef.origin === currentUrl.origin
            ) {
              validatedReferer = parsedRef.href;
            }
          } catch {
            // Keep default same-origin referer
          }
        }

        let upstream: globalThis.Response | null = null;
        let hops = 0;

        while (hops <= PROXY_LIMITS.maxRedirects) {
          const headers: Record<string, string> = {
            "user-agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
            "accept": String(
              req.headers.accept ||
                "text/html,application/xhtml+xml,application/xml;q=0.9,image/*,*/*;q=0.8",
            ),
            "accept-language": "en-US,en;q=0.9",
            "referer": hops === 0 ? validatedReferer : `${currentUrl.origin}/`,
          };
          const cookieHdr = buildCookieHeader(proxySession, currentUrl);
          if (cookieHdr) {
            headers.cookie = cookieHdr;
          }
          if (hops === 0) {
            if (req.headers["content-type"]) {
              headers["content-type"] = String(req.headers["content-type"]);
            }
            if (req.headers.authorization) {
              headers.authorization = String(req.headers.authorization);
            }
            if (req.headers.range) {
              headers.range = String(req.headers.range);
            }
            for (const [hdrKey, hdrVal] of Object.entries(req.headers)) {
              const lowerKey = hdrKey.toLowerCase();
              if (
                lowerKey.startsWith("x-") &&
                !lowerKey.startsWith("x-forwarded-") &&
                !lowerKey.startsWith("x-vercel-") &&
                lowerKey !== "x-vesper-proxy-token" &&
                typeof hdrVal === "string"
              ) {
                headers[lowerKey] = hdrVal;
              }
            }
            if (method === "POST" || method === "PUT" || method === "PATCH") {
              headers.origin = currentUrl.origin;
            }
          }

          const hasBody =
            hops === 0 &&
            method !== "GET" &&
            method !== "HEAD" &&
            Buffer.isBuffer(req.body) &&
            req.body.length > 0;

          upstream = await fetch(currentUrl.href, {
            method: hops === 0 ? method : "GET",
            headers,
            body: hasBody ? new Uint8Array(req.body as Buffer) : undefined,
            redirect: "manual",
            signal: controller.signal,
          });

          const setCookies =
            typeof upstream.headers.getSetCookie === "function"
              ? upstream.headers.getSetCookie()
              : [];
          if (setCookies.length) {
            storeSetCookies(proxySession, currentUrl, setCookies);
          }

          if (
            upstream.status >= 300 &&
            upstream.status < 400 &&
            upstream.headers.get("location")
          ) {
            const loc = upstream.headers.get("location")!;
            await upstream.body?.cancel().catch(() => {});
            currentUrl = await validateProxyUrl(new URL(loc, currentUrl).href, ownHosts);
            hops++;
            continue;
          }
          break;
        }

        clearTimeout(timer);
        if (!upstream) {
          return res.status(502).json({ error: "Upstream did not respond" });
        }

        const contentType =
          upstream.headers.get("content-type") || "application/octet-stream";
        const lowerCt = contentType.toLowerCase();
        const acceptsGzip = String(req.headers["accept-encoding"] || "").includes("gzip");

        const sendTextWithCompression = async (
          statusCode: number,
          ct: string,
          payload: string,
        ) => {
          const buf = Buffer.from(payload, "utf8");
          if (acceptsGzip && buf.length > 8192) {
            const gz = await gzipAsync(buf);
            if (!IS_VERCEL || gz.length <= PROXY_LIMITS.maxGzipOutputBytes) {
              res.status(statusCode);
              res.setHeader("Content-Type", ct);
              res.setHeader("Content-Encoding", "gzip");
              res.setHeader("Vary", reqOrigin ? "Origin, Accept-Encoding" : "Accept-Encoding");
              return res.send(gz);
            }
          }
          if (IS_VERCEL && buf.length > PROXY_LIMITS.maxGzipOutputBytes) {
            return res.status(413).json({
              error: "Proxied page exceeds deployment transfer limit.",
            });
          }
          res.status(statusCode);
          res.setHeader("Content-Type", ct);
          return res.send(buf);
        };

        res.setHeader("X-Vesper-Proxied-Url", currentUrl.href);

        const upstreamDisposition = upstream.headers.get("content-disposition") || "";
        const upstreamRanges = upstream.headers.get("accept-ranges") || "";
        const isAttachmentUpstream = /\battachment\b/i.test(upstreamDisposition);

        const applyDownloadHeaders = (targetRes: Response) => {
          if (upstreamRanges) {
            targetRes.setHeader("Accept-Ranges", upstreamRanges);
          }
          if (upstreamDisposition) {
            const safeDisp = upstreamDisposition.replace(/[\r\n]/g, "");
            if (isExplicitDownload && /^inline\b/i.test(safeDisp)) {
              targetRes.setHeader("Content-Disposition", safeDisp.replace(/^inline\b/i, "attachment"));
            } else {
              targetRes.setHeader("Content-Disposition", safeDisp);
            }
          } else if (isExplicitDownload) {
            const rawBase = path.posix.basename(currentUrl.pathname || "") || "download";
            const safeFile =
              rawBase.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "") || "download";
            targetRes.setHeader("Content-Disposition", `attachment; filename="${safeFile}"`);
          }
        };

        if (
          !isExplicitDownload &&
          !isAttachmentUpstream &&
          (lowerCt.includes("text/html") || lowerCt.includes("application/xhtml"))
        ) {
          const { buffer: htmlBuf, exceeded } = await readUpstreamBufferWithLimit(
            upstream,
            PROXY_LIMITS.maxTextBytes,
            lease.recordBytes,
          );
          if (exceeded) {
            return res.status(413).json({
              error: "Page exceeds proxy size limit.",
            });
          }
          let text = htmlBuf.toString("utf8");
          let statusCode = upstream.status;

          if (
            currentUrl.hostname.endsWith("duckduckgo.com") &&
            (statusCode === 202 ||
              statusCode === 403 ||
              statusCode === 429 ||
              text.includes("anonymized error code") ||
              text.includes("bots use DuckDuckGo") ||
              text.includes("challenge-form"))
          ) {
            const qParam = (
              currentUrl.searchParams.get("q") ||
              (method === "POST" && Buffer.isBuffer(req.body) && req.body.length > 0
                ? new URLSearchParams(Buffer.from(req.body).toString("utf8")).get("q") || ""
                : "")
            ).trim();
            if (qParam && currentUrl.hostname !== "lite.duckduckgo.com") {
              try {
                const liteUrl = new URL(
                  `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(qParam)}`,
                );
                const liteResp = await fetch(liteUrl.href, {
                  headers: {
                    "user-agent":
                      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
                    "accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
                    "accept-language": "en-US,en;q=0.9",
                  },
                  signal: controller.signal,
                });
                const liteRead = await readUpstreamBufferWithLimit(
                  liteResp,
                  PROXY_LIMITS.maxTextBytes,
                  lease.recordBytes,
                );
                const liteHtml = liteRead.buffer.toString("utf8");
                if (
                  !liteRead.exceeded &&
                  liteResp.ok &&
                  !liteHtml.includes("anonymized error code") &&
                  !liteHtml.includes("bots use DuckDuckGo")
                ) {
                  currentUrl = liteUrl;
                  text = liteHtml;
                  statusCode = liteResp.status;
                }
              } catch {
                // Fall through to live search fallback
              }
            }

            if (
              statusCode === 202 ||
              statusCode === 403 ||
              statusCode === 429 ||
              text.includes("anonymized error code") ||
              text.includes("bots use DuckDuckGo") ||
              text.includes("challenge-form")
            ) {
              const fallbackResults = qParam
                ? await fetchFallbackSearchResults(qParam, controller.signal)
                : [];
              const fallbackHtml = renderFallbackSearchHtml(qParam, fallbackResults);
              return await sendTextWithCompression(
                200,
                "text/html; charset=utf-8",
                rewriteProxyHtml(fallbackHtml, currentUrl, proxyOrigin, proxySession, activeProxyToken),
              );
            }
          }

          if (!tokenVerified) {
            setProxyPassCookie(req, res, activeProxyToken);
          }

          return await sendTextWithCompression(
            statusCode,
            "text/html; charset=utf-8",
            rewriteProxyHtml(text, currentUrl, proxyOrigin, proxySession, activeProxyToken),
          );
        }

        if (!isExplicitDownload && !isAttachmentUpstream && lowerCt.includes("text/css")) {
          const { buffer: cssBuf, exceeded } = await readUpstreamBufferWithLimit(
            upstream,
            PROXY_LIMITS.maxTextBytes,
            lease.recordBytes,
          );
          if (exceeded) {
            return res.status(413).json({ error: "Stylesheet exceeds proxy size limit" });
          }
          return await sendTextWithCompression(
            upstream.status,
            "text/css; charset=utf-8",
            rewriteProxyCss(
              cssBuf.toString("utf8"),
              currentUrl,
              proxyOrigin,
              proxySession,
              activeProxyToken,
            ),
          );
        }

        const isJsResource =
          !isExplicitDownload &&
          !isAttachmentUpstream &&
          (lowerCt.includes("javascript") || lowerCt.includes("ecmascript"));

        if (isJsResource && method !== "HEAD") {
          const { buffer: jsBuf, exceeded } = await readUpstreamBufferWithLimit(
            upstream,
            PROXY_LIMITS.maxTextBytes,
            lease.recordBytes,
          );
          if (exceeded) {
            return res.status(413).json({ error: "Script exceeds proxy size limit" });
          }
          const rewrittenJs = rewriteLocationAssignments(jsBuf.toString("utf8"));
          return await sendTextWithCompression(upstream.status, contentType, rewrittenJs);
        }

        const isCompressibleText =
          !isExplicitDownload &&
          !isAttachmentUpstream &&
          (lowerCt.includes("json") ||
            lowerCt.includes("svg") ||
            lowerCt.includes("xml") ||
            lowerCt.startsWith("text/"));

        if (isCompressibleText && method !== "HEAD") {
          const { buffer: buf, exceeded } = await readUpstreamBufferWithLimit(
            upstream,
            PROXY_LIMITS.maxTextBytes,
            lease.recordBytes,
          );
          if (exceeded) {
            return res.status(413).json({ error: "Proxied resource exceeds size limit" });
          }
          if (acceptsGzip && buf.length > 8192) {
            const gz = await gzipAsync(buf);
            if (!IS_VERCEL || gz.length <= PROXY_LIMITS.maxGzipOutputBytes) {
              res.status(upstream.status);
              res.setHeader("Content-Type", contentType);
              res.setHeader("Content-Encoding", "gzip");
              res.setHeader("Vary", reqOrigin ? "Origin, Accept-Encoding" : "Accept-Encoding");
              return res.send(gz);
            }
          }
          if (IS_VERCEL && buf.length > PROXY_LIMITS.maxGzipOutputBytes) {
            return res.status(413).json({ error: "Proxied resource exceeds size limit" });
          }
          res.status(upstream.status);
          res.setHeader("Content-Type", contentType);
          return res.send(buf);
        }

        const maxBytes = PROXY_LIMITS.maxBinaryBytes;
        const upstreamLength = upstream.headers.get("content-length") || "";
        const contentLength = Number(upstreamLength || 0);
        if (contentLength > maxBytes) {
          await upstream.body?.cancel().catch(() => {});
          return res.status(413).json({ error: "Proxied resource exceeds size limit" });
        }

        res.status(upstream.status);
        res.setHeader("Content-Type", contentType);
        if (upstreamLength && Number.isFinite(contentLength) && contentLength > 0) {
          res.setHeader("Content-Length", String(contentLength));
        }
        applyDownloadHeaders(res);
        if (method === "HEAD" || !upstream.body) {
          return res.end();
        }
        await pipeline(
          Readable.fromWeb(
            upstream.body as unknown as import("node:stream/web").ReadableStream,
          ),
          createByteLimitTransform(maxBytes, lease.recordBytes),
          res,
        );
      } catch (error) {
        clearTimeout(timer);
        if (!res.headersSent) {
          const isAbort =
            error instanceof Error &&
            (error.name === "AbortError" || error.message === "PROXY_BANDWIDTH_LIMIT_EXCEEDED");
          const message = isAbort
            ? "Proxy transfer stopped (timeout or size limit exceeded)."
            : error instanceof Error
              ? error.message
              : "Proxy request failed";
          res.status(isAbort ? 413 : 502).json({ error: message });
        }
      } finally {
        clearTimeout(timer);
        res.off("close", onResClose);
        lease.release();
      }
    },
  );

  // 1b. YouTube Direct Search, Channel & Subscriptions API
  interface YouTubeSearchItem {
    id: string;
    title: string;
    channel: string;
    channelId?: string;
    channelUrl?: string;
    channelAvatar?: string;
    thumbnail: string;
    duration: string;
    views: string;
    publishedTime: string;
    publishedAt?: string;
  }

  interface YouTubeChannelItem {
    id: string;
    name: string;
    handle?: string;
    subscribers?: string;
    description?: string;
    avatar: string;
    url: string;
  }

  const YOUTUBE_TOPIC_QUERIES: Record<string, string> = {
    trending: "trending videos today",
    music: "top music hits official video",
    gaming: "gaming gameplay highlights",
    lofi: "lofi hip hop chill beats",
    tech: "tech hardware reviews 2026",
    sports: "sports highlights",
    comedy: "funny viral clips",
  };

  const youtubeSearchCache = new Map<
    string,
    { channels: YouTubeChannelItem[]; items: YouTubeSearchItem[]; at: number }
  >();
  const youtubeFeedCache = new Map<
    string,
    { items: YouTubeSearchItem[]; at: number }
  >();
  const YOUTUBE_CACHE_TTL_MS = 10 * 60 * 1000;

  function extractYtInitialDataJson(html: string): Record<string, unknown> | null {
    const markers = ["var ytInitialData = ", 'window["ytInitialData"] = ', "ytInitialData = "];
    let startIdx = -1;
    for (const marker of markers) {
      const idx = html.indexOf(marker);
      if (idx >= 0) {
        startIdx = html.indexOf("{", idx + marker.length);
        if (startIdx >= 0) break;
      }
    }
    if (startIdx < 0) return null;

    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = startIdx; i < html.length; i++) {
      const ch = html[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === "{") {
        depth++;
      } else if (ch === "}") {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(html.slice(startIdx, i + 1)) as Record<string, unknown>;
          } catch {
            return null;
          }
        }
      }
    }
    return null;
  }

  function safeHttpsImageUrl(raw: unknown, fallback = ""): string {
    if (typeof raw !== "string" || !raw.trim()) return fallback;
    const trimmed = raw.trim();
    if (trimmed.startsWith("//")) return `https:${trimmed}`;
    if (trimmed.startsWith("https://")) return trimmed;
    return fallback;
  }

  function decodeXmlEntities(str: string): string {
    return str
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'");
  }

  function formatCompactViews(rawCount: string): string {
    const n = Number(rawCount);
    if (!Number.isFinite(n) || n <= 0) return "";
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M views`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}K views`;
    return `${n} views`;
  }

  function formatRelativeDate(iso: string): string {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "";
    const diffHours = Math.max(0, Math.floor((Date.now() - ms) / 3_600_000));
    if (diffHours < 1) return "Just now";
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 30) return `${diffDays}d ago`;
    const diffMonths = Math.floor(diffDays / 30);
    if (diffMonths < 12) return `${diffMonths}mo ago`;
    return `${Math.floor(diffMonths / 12)}y ago`;
  }

  function extractYouTubeSearchFromData(data: Record<string, unknown>): {
    channels: YouTubeChannelItem[];
    items: YouTubeSearchItem[];
  } {
    const channels: YouTubeChannelItem[] = [];
    const results: YouTubeSearchItem[] = [];
    const seenChannelIds = new Set<string>();
    const seenVideoIds = new Set<string>();

    const contentsRoot = (
      data?.contents as Record<string, any> | undefined
    )?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents;

    const sections = Array.isArray(contentsRoot) ? contentsRoot : [];
    const videoCandidates: any[] = [];
    const channelCandidates: any[] = [];

    for (const section of sections) {
      const sectionItems = section?.itemSectionRenderer?.contents;
      if (Array.isArray(sectionItems)) {
        for (const item of sectionItems) {
          if (item?.channelRenderer) channelCandidates.push(item.channelRenderer);
          if (item?.videoRenderer) videoCandidates.push(item.videoRenderer);
          if (item?.gridVideoRenderer) videoCandidates.push(item.gridVideoRenderer);
          const shelfItems =
            item?.shelfRenderer?.content?.verticalListRenderer?.items ||
            item?.shelfRenderer?.content?.horizontalListRenderer?.items;
          if (Array.isArray(shelfItems)) {
            for (const sItem of shelfItems) {
              if (sItem?.videoRenderer) videoCandidates.push(sItem.videoRenderer);
              if (sItem?.gridVideoRenderer) videoCandidates.push(sItem.gridVideoRenderer);
            }
          }
        }
      }
    }

    for (const c of channelCandidates) {
      const id = typeof c?.channelId === "string" ? c.channelId.trim() : "";
      if (!/^[A-Za-z0-9_-]{12,40}$/.test(id) || seenChannelIds.has(id)) continue;

      const name =
        c?.title?.simpleText ||
        c?.title?.runs?.map((r: any) => r?.text || "").join("") ||
        "";
      if (!name) continue;

      const subTextA = String(c?.subscriberCountText?.simpleText || "").trim();
      const subTextB = String(c?.videoCountText?.simpleText || "").trim();
      let handle = "";
      let subscribers = "";
      for (const piece of [subTextA, subTextB]) {
        if (!piece) continue;
        if (piece.startsWith("@") && !handle) handle = piece;
        else if (/subscriber/i.test(piece) && !subscribers) subscribers = piece;
      }

      const thumbs = c?.thumbnail?.thumbnails;
      const bestAvatar =
        Array.isArray(thumbs) && thumbs.length > 0
          ? thumbs[thumbs.length - 1]?.url
          : "";
      const avatar = safeHttpsImageUrl(bestAvatar);

      const description =
        c?.descriptionSnippet?.runs?.map((r: any) => r?.text || "").join("") || "";

      seenChannelIds.add(id);
      channels.push({
        id,
        name: name.trim(),
        handle: handle || undefined,
        subscribers: subscribers || undefined,
        description: description.trim() || undefined,
        avatar,
        url: `https://www.youtube.com/channel/${id}`,
      });

      if (channels.length >= 4) break;
    }

    for (const v of videoCandidates) {
      const id = typeof v?.videoId === "string" ? v.videoId.trim() : "";
      if (!/^[A-Za-z0-9_-]{11}$/.test(id) || seenVideoIds.has(id)) continue;

      const title =
        v?.title?.runs?.map((r: any) => r?.text || "").join("") ||
        v?.title?.simpleText ||
        "";
      if (!title) continue;

      const ownerRun = v?.ownerText?.runs?.[0] || v?.longBylineText?.runs?.[0] || v?.shortBylineText?.runs?.[0];
      const channel = ownerRun?.text || "YouTube Creator";
      const rawChannelId = ownerRun?.navigationEndpoint?.browseEndpoint?.browseId || "";
      const channelId =
        typeof rawChannelId === "string" && /^UC[A-Za-z0-9_-]{20,32}$/.test(rawChannelId)
          ? rawChannelId
          : undefined;

      const channelNavPath =
        ownerRun?.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url || "";
      const channelUrl =
        typeof channelNavPath === "string" && channelNavPath.startsWith("/")
          ? `https://www.youtube.com${channelNavPath}`
          : undefined;

      const thumbs = v?.thumbnail?.thumbnails;
      const bestThumb = Array.isArray(thumbs) && thumbs.length > 0
        ? thumbs[thumbs.length - 1]?.url
        : "";
      const thumbnail = safeHttpsImageUrl(
        bestThumb,
        `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      );

      const avatarThumbs =
        v?.channelThumbnailSupportedRenderers?.channelThumbnailWithLinkRenderer?.thumbnail?.thumbnails;
      const channelAvatar =
        Array.isArray(avatarThumbs) && avatarThumbs.length > 0
          ? safeHttpsImageUrl(avatarThumbs[avatarThumbs.length - 1]?.url)
          : undefined;

      const duration =
        v?.lengthText?.simpleText ||
        v?.thumbnailOverlays?.find((o: any) => o?.thumbnailOverlayTimeStatusRenderer)
          ?.thumbnailOverlayTimeStatusRenderer?.text?.simpleText ||
        "LIVE";

      const views =
        v?.shortViewCountText?.simpleText ||
        v?.viewCountText?.simpleText ||
        (Array.isArray(v?.viewCountText?.runs)
          ? v.viewCountText.runs.map((r: any) => r?.text || "").join("")
          : "") ||
        "";

      const publishedTime = v?.publishedTimeText?.simpleText || "";

      seenVideoIds.add(id);
      results.push({
        id,
        title: title.trim(),
        channel: channel.trim(),
        channelId,
        channelUrl,
        channelAvatar: channelAvatar || undefined,
        thumbnail,
        duration: String(duration).trim(),
        views: String(views).trim(),
        publishedTime: String(publishedTime).trim(),
      });

      if (results.length >= 24) break;
    }

    return { channels, items: results };
  }

  async function fetchChannelRssVideos(channelId: string): Promise<YouTubeSearchItem[]> {
    const cached = youtubeFeedCache.get(channelId);
    if (cached && Date.now() - cached.at < YOUTUBE_CACHE_TTL_MS) {
      return cached.items;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const resp = await fetch(
        `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`,
        {
          headers: {
            "user-agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          },
          signal: controller.signal,
        },
      );
      clearTimeout(timer);
      if (!resp.ok) return [];
      const xml = await resp.text();
      const authorMatch = xml.match(/<author>\s*<name>([\s\S]*?)<\/name>/);
      const feedChannelName = authorMatch ? decodeXmlEntities(authorMatch[1].trim()) : "YouTube Creator";

      const items: YouTubeSearchItem[] = [];
      const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
      let match: RegExpExecArray | null;
      while ((match = entryRegex.exec(xml)) !== null) {
        const block = match[1];
        const vidMatch = block.match(/<yt:videoId>([A-Za-z0-9_-]{11})<\/yt:videoId>/);
        if (!vidMatch) continue;
        const id = vidMatch[1];

        const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
        const title = titleMatch ? decodeXmlEntities(titleMatch[1].trim()) : "";
        if (!title) continue;

        const pubMatch = block.match(/<published>([^<]+)<\/published>/);
        const publishedAt = pubMatch ? pubMatch[1].trim() : "";

        const viewsMatch = block.match(/<media:statistics\b[^>]*views="(\d+)"/);
        const views = viewsMatch ? formatCompactViews(viewsMatch[1]) : "";

        items.push({
          id,
          title,
          channel: feedChannelName,
          channelId,
          channelUrl: `https://www.youtube.com/channel/${channelId}`,
          thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
          duration: "",
          views,
          publishedTime: publishedAt ? formatRelativeDate(publishedAt) : "",
          publishedAt,
        });
      }

      if (youtubeFeedCache.size >= 120) {
        const oldest = youtubeFeedCache.keys().next().value;
        if (oldest) youtubeFeedCache.delete(oldest);
      }
      if (items.length > 0) {
        youtubeFeedCache.set(channelId, { items, at: Date.now() });
      }
      return items;
    } catch {
      clearTimeout(timer);
      return [];
    }
  }

  app.get("/api/youtube/search", async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const rate = checkEndpointRateLimit("yt-search", ip, 35, 60_000);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSec));
      return res.status(429).json({ error: "Too many search requests. Slow down." });
    }
    const rawQuery = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const rawCategory =
      typeof req.query.category === "string"
        ? req.query.category.trim().toLowerCase()
        : "";

    const query =
      rawQuery.slice(0, 140) ||
      YOUTUBE_TOPIC_QUERIES[rawCategory] ||
      YOUTUBE_TOPIC_QUERIES.trending;

    const cacheKey = query.toLowerCase();
    const cached = youtubeSearchCache.get(cacheKey);
    if (cached && Date.now() - cached.at < YOUTUBE_CACHE_TTL_MS) {
      return res.json({ query, channels: cached.channels, items: cached.items });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

    try {
      const target = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=en&gl=US`;
      const upstream = await fetch(target, {
        headers: {
          "user-agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          "accept-language": "en-US,en;q=0.9",
        },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!upstream.ok) {
        return res.status(502).json({ error: `YouTube search returned ${upstream.status}` });
      }

      const html = await upstream.text();
      const data = extractYtInitialDataJson(html);
      const parsed = data
        ? extractYouTubeSearchFromData(data)
        : { channels: [], items: [] };

      if (youtubeSearchCache.size >= 60) {
        const oldest = youtubeSearchCache.keys().next().value;
        if (oldest) youtubeSearchCache.delete(oldest);
      }
      if (parsed.items.length > 0 || parsed.channels.length > 0) {
        youtubeSearchCache.set(cacheKey, {
          channels: parsed.channels,
          items: parsed.items,
          at: Date.now(),
        });
      }

      return res.json({ query, channels: parsed.channels, items: parsed.items });
    } catch (error) {
      clearTimeout(timer);
      const message =
        error instanceof Error ? error.message : "Unable to reach YouTube search";
      return res.status(502).json({ error: message });
    }
  });

  app.get("/api/youtube/channel/:channelId", async (req: Request, res: Response) => {
    const channelId = String(req.params.channelId || "").trim();
    if (!/^UC[A-Za-z0-9_-]{20,32}$/.test(channelId)) {
      return res.status(400).json({ error: "Invalid YouTube channel ID" });
    }
    const items = await fetchChannelRssVideos(channelId);
    return res.json({ channelId, items });
  });

  app.get("/api/youtube/subscriptions", async (req: Request, res: Response) => {
    const rawIds = typeof req.query.ids === "string" ? req.query.ids : "";
    const channelIds = Array.from(
      new Set(
        rawIds
          .split(",")
          .map((s) => s.trim())
          .filter((id) => /^UC[A-Za-z0-9_-]{20,32}$/.test(id)),
      ),
    ).slice(0, 16);

    if (channelIds.length === 0) {
      return res.json({ items: [] });
    }

    const settled = await Promise.allSettled(
      channelIds.map((cid) => fetchChannelRssVideos(cid)),
    );
    const merged: YouTubeSearchItem[] = [];
    const seen = new Set<string>();
    for (const r of settled) {
      if (r.status !== "fulfilled") continue;
      for (const vid of r.value) {
        if (!seen.has(vid.id)) {
          seen.add(vid.id);
          merged.push(vid);
        }
      }
    }

    merged.sort((a, b) => {
      const tA = a.publishedAt ? Date.parse(a.publishedAt) : 0;
      const tB = b.publishedAt ? Date.parse(b.publishedAt) : 0;
      return tB - tA;
    });

    return res.json({ items: merged.slice(0, 48) });
  });

  app.get("/api/youtube/video/:id", async (req: Request, res: Response) => {
    const id = String(req.params.id || "").trim();
    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) {
      return res.status(400).json({ error: "Invalid YouTube video ID" });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    try {
      const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
        `https://www.youtube.com/watch?v=${id}`,
      )}&format=json`;
      const resp = await fetch(oembedUrl, { signal: controller.signal });
      clearTimeout(timer);
      if (!resp.ok) {
        return res.json({
          id,
          title: `YouTube Video (${id})`,
          channel: "YouTube",
          thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
          duration: "",
          views: "",
          publishedTime: "",
        });
      }
      const data = (await resp.json()) as {
        title?: string;
        author_name?: string;
        author_url?: string;
        thumbnail_url?: string;
      };
      return res.json({
        id,
        title: (data.title || `YouTube Video (${id})`).trim(),
        channel: (data.author_name || "YouTube Creator").trim(),
        channelUrl:
          typeof data.author_url === "string" &&
          data.author_url.startsWith("https://www.youtube.com/")
            ? data.author_url
            : undefined,
        thumbnail: safeHttpsImageUrl(
          data.thumbnail_url,
          `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        ),
        duration: "",
        views: "",
        publishedTime: "",
      });
    } catch {
      clearTimeout(timer);
      return res.json({
        id,
        title: `YouTube Video (${id})`,
        channel: "YouTube",
        thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        duration: "",
        views: "",
        publishedTime: "",
      });
    }
  });

  const YT_VR_USER_AGENT =
    "com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip";
  const ytDirectStreamCache = new Map<
    string,
    { url: string; mimeType: string; at: number }
  >();
  const YT_STREAM_CACHE_TTL_MS = 20 * 60 * 1000;

  function isSafeGoogleVideoUrl(rawUrl: string): boolean {
    try {
      const u = new URL(rawUrl);
      return (
        u.protocol === "https:" &&
        (u.hostname === "googlevideo.com" || u.hostname.endsWith(".googlevideo.com"))
      );
    } catch {
      return false;
    }
  }

  async function resolveYouTubeDirectStream(
    videoId: string,
    bypassCache = false,
  ): Promise<{ url: string; mimeType: string } | null> {
    if (!bypassCache) {
      const cached = ytDirectStreamCache.get(videoId);
      if (cached && Date.now() - cached.at < YT_STREAM_CACHE_TTL_MS) {
        return { url: cached.url, mimeType: cached.mimeType };
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9_000);
    try {
      const resp = await fetch(
        "https://www.youtube.com/youtubei/v1/player?prettyPrint=false",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "user-agent": YT_VR_USER_AGENT,
          },
          body: JSON.stringify({
            videoId,
            context: {
              client: {
                clientName: "ANDROID_VR",
                clientVersion: "1.60.19",
                deviceMake: "Oculus",
                deviceModel: "Quest 3",
                osName: "Android",
                osVersion: "12L",
                hl: "en",
                gl: "US",
              },
            },
          }),
          signal: controller.signal,
        },
      );
      clearTimeout(timer);
      if (!resp.ok) return null;

      const data = (await resp.json()) as {
        playabilityStatus?: { status?: string };
        streamingData?: {
          formats?: Array<{ url?: string; mimeType?: string; itag?: number }>;
        };
      };

      const formats = Array.isArray(data?.streamingData?.formats)
        ? data.streamingData.formats
        : [];
      const best =
        formats.find(
          (f) =>
            typeof f?.url === "string" &&
            isSafeGoogleVideoUrl(f.url) &&
            String(f.mimeType || "").includes("video/mp4"),
        ) ||
        formats.find(
          (f) => typeof f?.url === "string" && isSafeGoogleVideoUrl(f.url),
        );

      if (!best?.url) return null;

      const mimeType =
        String(best.mimeType || "video/mp4").split(";")[0].trim() || "video/mp4";

      if (ytDirectStreamCache.size >= 80) {
        const oldest = ytDirectStreamCache.keys().next().value;
        if (oldest) ytDirectStreamCache.delete(oldest);
      }
      ytDirectStreamCache.set(videoId, {
        url: best.url,
        mimeType,
        at: Date.now(),
      });
      return { url: best.url, mimeType };
    } catch {
      clearTimeout(timer);
      return null;
    }
  }

  app.all("/api/youtube/stream/:id", async (req: Request, res: Response) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      return res.status(405).json({ error: "Method not allowed" });
    }
    const ownHosts = getOwnHosts(req);
    if (
      isAutomatedBotRequest(req) ||
      isDisallowedOriginOrHotlink(req, ownHosts, { allowNullOrigin: true })
    ) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const ip = getClientIp(req);
    const rate = checkEndpointRateLimit("yt-stream", ip, 40, 60_000);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSec));
      return res.status(429).json({ error: "Too many video stream requests." });
    }
    const id = String(req.params.id || "").trim();
    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) {
      return res.status(400).json({ error: "Invalid YouTube video ID" });
    }

    let resolved = await resolveYouTubeDirectStream(id);
    if (!resolved) {
      return res.status(404).json({ error: "Direct stream unavailable for this video" });
    }

    const chunkLimit = IS_VERCEL ? 2_500_000 : 4_000_000;
    const rawRange =
      typeof req.headers.range === "string" ? req.headers.range.trim() : "";

    let upstreamRangeHeader: string | undefined;
    if (req.method === "GET") {
      const match = /^bytes=(\d+)-(\d*)$/i.exec(rawRange);
      if (match) {
        const start = Number(match[1]);
        const requestedEnd = match[2] ? Number(match[2]) : undefined;
        const effectiveEnd =
          requestedEnd !== undefined && requestedEnd >= start
            ? Math.min(requestedEnd, start + chunkLimit - 1)
            : start + chunkLimit - 1;
        upstreamRangeHeader = `bytes=${start}-${effectiveEnd}`;
      } else {
        upstreamRangeHeader = `bytes=0-${chunkLimit - 1}`;
      }
    }

    const fetchSlice = async (targetUrl: string) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14_000);
      const onClose = () => {
        if (!res.writableEnded) controller.abort();
      };
      res.on("close", onClose);
      try {
        const headers: Record<string, string> = {
          "user-agent": YT_VR_USER_AGENT,
        };
        if (upstreamRangeHeader) {
          headers.range = upstreamRangeHeader;
        }
        const upstream = await fetch(targetUrl, {
          method: req.method === "HEAD" ? "HEAD" : "GET",
          headers,
          signal: controller.signal,
        });
        clearTimeout(timer);
        res.off("close", onClose);
        return upstream;
      } catch {
        clearTimeout(timer);
        res.off("close", onClose);
        return null;
      }
    };

    let upstream = await fetchSlice(resolved.url);
    if (upstream && (upstream.status === 403 || upstream.status === 410)) {
      ytDirectStreamCache.delete(id);
      const refreshed = await resolveYouTubeDirectStream(id, true);
      if (refreshed) {
        resolved = refreshed;
        upstream = await fetchSlice(resolved.url);
      }
    }

    if (!upstream || !upstream.ok) {
      return res
        .status(upstream?.status === 416 ? 416 : 502)
        .json({ error: "Unable to stream video" });
    }

    const contentType = upstream.headers.get("content-type") || resolved.mimeType;
    const contentLength = upstream.headers.get("content-length");
    const contentRange = upstream.headers.get("content-range");

    res.status(upstream.status);
    res.setHeader("Content-Type", contentType);
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Cache-Control", "no-store");
    if (contentLength) res.setHeader("Content-Length", contentLength);
    if (contentRange) res.setHeader("Content-Range", contentRange);

    if (req.method === "HEAD" || !upstream.body) {
      return res.end();
    }

    try {
      await pipeline(
        Readable.fromWeb(upstream.body as any),
        createByteLimitTransform(chunkLimit + 65_536),
        res,
      );
    } catch {
      if (!res.headersSent) {
        res.status(502).json({ error: "Video stream interrupted" });
      }
    }
  });

  // 1c. Vesper AI Chat Endpoint (Server-side Gemini API)
  app.post("/api/ai/chat", async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const rate = checkEndpointRateLimit("ai-chat", ip, 20, 60_000);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSec));
      return res.status(429).json({ error: "Too many AI requests. Please wait a moment." });
    }
    const apiKey = String(process.env.GEMINI_API_KEY || "").trim();
    if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
      return res.status(503).json({
        error: "Gemini API key is not configured on this server.",
      });
    }

    const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const normalizedMessages = rawMessages
      .filter(
        (m: unknown): m is { role: string; text: string } =>
          Boolean(m) &&
          typeof (m as { role?: unknown }).role === "string" &&
          typeof (m as { text?: unknown }).text === "string",
      )
      .slice(-20)
      .map((m: { role: string; text: string }) => ({
        role: m.role === "assistant" ? ("model" as const) : ("user" as const),
        parts: [{ text: m.text.trim().slice(0, 6000) }],
      }))
      .filter((m: { parts: { text: string }[] }) => m.parts[0].text.length > 0);

    if (normalizedMessages.length === 0) {
      return res.status(400).json({ error: "Please enter a message." });
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { "User-Agent": "aistudio-build" },
        },
      });

      const formatGeminiError = (err: unknown): string => {
        const raw = err instanceof Error ? err.message : "Unable to reach Gemini AI";
        const jsonStart = raw.indexOf("{");
        if (jsonStart >= 0) {
          try {
            const parsed = JSON.parse(raw.slice(jsonStart)) as {
              error?: { message?: string; status?: string; code?: number };
              message?: string;
            };
            const cleanMsg = parsed?.error?.message || parsed?.message;
            if (cleanMsg) return cleanMsg;
          } catch {
            // Keep raw message if not JSON
          }
        }
        return raw;
      };

      const isTransientDemandError = (err: unknown): boolean => {
        const txt = (err instanceof Error ? err.message : String(err || "")).toLowerCase();
        return (
          txt.includes("503") ||
          txt.includes("429") ||
          txt.includes("unavailable") ||
          txt.includes("high demand") ||
          txt.includes("overloaded") ||
          txt.includes("resource_exhausted")
        );
      };

      const candidateModels = ["gemini-4-hydrogen", "gemini-3.1-flash-lite"];
      let lastError: unknown = null;

      for (let i = 0; i < candidateModels.length; i++) {
        const model = candidateModels[i];
        try {
          const response = await ai.models.generateContent({
            model,
            contents: normalizedMessages,
            config: {
              systemInstruction:
                "You are Vesper AI, a helpful, concise, friendly study, coding, and gaming assistant inside the Vesper web workspace. Keep answers clear, accurate, and easy to scan.",
              temperature: 0.7,
              maxOutputTokens: 2048,
            },
          });

          const reply = (response.text || "").trim();
          if (reply) {
            return res.json({
              reply,
              model,
            });
          }
          lastError = new Error("No response generated. Please try rephrasing your prompt.");
        } catch (err) {
          lastError = err;
          if (!isTransientDemandError(err)) {
            break;
          }
          if (i < candidateModels.length - 1) {
            await new Promise((resolve) => setTimeout(resolve, 400));
          }
        }
      }

      const statusCode = isTransientDemandError(lastError) ? 503 : 502;
      return res.status(statusCode).json({ error: formatGeminiError(lastError) });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unable to reach Gemini AI";
      return res.status(502).json({ error: message });
    }
  });

  // 1d. Vesper Music API (Spotify-style catalog via Deezer, Audius, iTunes & YouTube full audio)
  interface NormalizedMusicTrack {
    id: string;
    title: string;
    artist: string;
    album: string;
    albumId?: string;
    cover: string;
    duration: number;
    provider: "audius" | "deezer" | "itunes";
    streamUrl: string;
    isPreview?: boolean;
  }

  interface NormalizedMusicAlbum {
    id: string;
    title: string;
    artist: string;
    cover: string;
    trackCount?: number;
  }

  const AUDIUS_DISCOVERY_BASES = [
    "https://discoveryprovider.audius.co",
    "https://discoveryprovider2.audius.co",
  ];
  const musicSearchCache = new Map<
    string,
    {
      tracks: NormalizedMusicTrack[];
      albums: NormalizedMusicAlbum[];
      at: number;
    }
  >();
  let musicHomeCache: {
    tracks: NormalizedMusicTrack[];
    albums: NormalizedMusicAlbum[];
    at: number;
  } | null = null;
  const MUSIC_CACHE_TTL_MS = 5 * 60 * 1000;

  async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 4500): Promise<T | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, {
        headers: {
          Accept: "application/json",
          "User-Agent": "vesper-music/1.0",
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!resp.ok) return null;
      return (await resp.json()) as T;
    } catch {
      clearTimeout(timer);
      return null;
    }
  }

  function normalizeDeezerTrack(item: any, fallbackAlbum?: { id?: string; title?: string; cover?: string }): NormalizedMusicTrack | null {
    const id = String(item?.id || "").trim();
    const title = String(item?.title_short || item?.title || "").trim();
    if (!id || !title) return null;
    const artist = String(item?.artist?.name || "Unknown Artist");
    const cover = safeHttpsImageUrl(
      item?.album?.cover_big ||
        item?.album?.cover_medium ||
        item?.album?.cover ||
        fallbackAlbum?.cover,
    );
    return {
      id: `deezer:${id}`,
      title,
      artist,
      album: String(item?.album?.title || fallbackAlbum?.title || "Single"),
      albumId: item?.album?.id ? String(item.album.id) : fallbackAlbum?.id,
      cover,
      duration: Math.round(Number(item?.duration || 0)),
      provider: "deezer",
      streamUrl: `/api/music/stream?provider=deezer&id=${encodeURIComponent(id)}`,
      isPreview: true,
    };
  }

  async function searchAudiusTracks(query: string): Promise<NormalizedMusicTrack[]> {
    for (const base of AUDIUS_DISCOVERY_BASES) {
      const data = await fetchJsonWithTimeout<{ data?: any[] }>(
        `${base}/v1/tracks/search?query=${encodeURIComponent(query)}&limit=10&app_name=vesper`,
        4500,
      );
      if (data && Array.isArray(data.data) && data.data.length > 0) {
        return data.data
          .map((t): NormalizedMusicTrack | null => {
            const id = String(t?.id || "").trim();
            const title = String(t?.title || "").trim();
            if (!id || !title) return null;
            const artist = String(t?.user?.name || t?.user?.handle || "Independent Artist");
            const cover = safeHttpsImageUrl(
              t?.artwork?.["480x480"] || t?.artwork?.["150x150"] || t?.artwork?.["1000x1000"],
            );
            const duration = Math.round(Number(t?.duration || 0));
            return {
              id: `audius:${id}`,
              title,
              artist,
              album: String(t?.genre || "Single"),
              cover,
              duration: Number.isFinite(duration) ? duration : 0,
              provider: "audius",
              streamUrl: `/api/music/stream?provider=audius&id=${encodeURIComponent(id)}`,
            };
          })
          .filter((t): t is NormalizedMusicTrack => Boolean(t));
      }
    }
    return [];
  }

  async function searchCatalogMusic(query: string): Promise<{
    tracks: NormalizedMusicTrack[];
    albums: NormalizedMusicAlbum[];
  }> {
    const [deezerData, deezerAlbumsData, itunesData] = await Promise.all([
      fetchJsonWithTimeout<{ data?: any[] }>(
        `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=20`,
        4500,
      ),
      fetchJsonWithTimeout<{ data?: any[] }>(
        `https://api.deezer.com/search/album?q=${encodeURIComponent(query)}&limit=8`,
        4500,
      ),
      fetchJsonWithTimeout<{ results?: any[] }>(
        `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&limit=10`,
        4500,
      ),
    ]);

    const seen = new Set<string>();
    const tracks: NormalizedMusicTrack[] = [];

    if (deezerData && Array.isArray(deezerData.data)) {
      for (const item of deezerData.data) {
        const norm = normalizeDeezerTrack(item);
        if (!norm) continue;
        const dedupeKey = `${norm.title.toLowerCase()}::${norm.artist.toLowerCase()}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        tracks.push(norm);
      }
    }

    if (itunesData && Array.isArray(itunesData.results)) {
      for (const item of itunesData.results) {
        const id = String(item?.trackId || "").trim();
        const title = String(item?.trackName || "").trim();
        if (!id || !title) continue;
        const artist = String(item?.artistName || "Unknown Artist");
        const dedupeKey = `${title.toLowerCase()}::${artist.toLowerCase()}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        const rawArt = String(item?.artworkUrl100 || "").replace("100x100bb", "400x400bb");
        tracks.push({
          id: `itunes:${id}`,
          title,
          artist,
          album: String(item?.collectionName || "Single"),
          cover: safeHttpsImageUrl(rawArt),
          duration: Math.round(Number(item?.trackTimeMillis || 0) / 1000),
          provider: "itunes",
          streamUrl: safeHttpsImageUrl(item?.previewUrl),
          isPreview: true,
        });
      }
    }

    const albums: NormalizedMusicAlbum[] = [];
    if (deezerAlbumsData && Array.isArray(deezerAlbumsData.data)) {
      for (const a of deezerAlbumsData.data) {
        const id = String(a?.id || "").trim();
        const title = String(a?.title || "").trim();
        if (!id || !title) continue;
        albums.push({
          id,
          title,
          artist: String(a?.artist?.name || "Artist"),
          cover: safeHttpsImageUrl(a?.cover_big || a?.cover_medium || a?.cover),
          trackCount: typeof a?.nb_tracks === "number" ? a.nb_tracks : undefined,
        });
      }
    }

    return { tracks: tracks.slice(0, 24), albums: albums.slice(0, 8) };
  }

  app.get("/api/music/home", async (_req: Request, res: Response) => {
    if (musicHomeCache && Date.now() - musicHomeCache.at < MUSIC_CACHE_TTL_MS) {
      return res.json({
        tracks: musicHomeCache.tracks,
        albums: musicHomeCache.albums,
      });
    }

    try {
      const chart = await fetchJsonWithTimeout<{
        tracks?: { data?: any[] };
        albums?: { data?: any[] };
      }>("https://api.deezer.com/chart/0?limit=16", 5000);

      const tracks = (chart?.tracks?.data || [])
        .map((item) => normalizeDeezerTrack(item))
        .filter((t): t is NormalizedMusicTrack => Boolean(t));

      const albums: NormalizedMusicAlbum[] = (chart?.albums?.data || [])
        .map((a): NormalizedMusicAlbum | null => {
          const id = String(a?.id || "").trim();
          const title = String(a?.title || "").trim();
          if (!id || !title) return null;
          return {
            id,
            title,
            artist: String(a?.artist?.name || "Artist"),
            cover: safeHttpsImageUrl(a?.cover_big || a?.cover_medium || a?.cover),
            trackCount: typeof a?.nb_tracks === "number" ? a.nb_tracks : undefined,
          };
        })
        .filter((a): a is NormalizedMusicAlbum => Boolean(a));

      if (tracks.length > 0 || albums.length > 0) {
        musicHomeCache = { tracks, albums, at: Date.now() };
      }

      return res.json({ tracks, albums });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unable to load music charts";
      return res.status(502).json({ error: message });
    }
  });

  app.get("/api/music/album/:id", async (req: Request, res: Response) => {
    const id = String(req.params.id || "").trim();
    if (!/^\d{1,18}$/.test(id)) {
      return res.status(400).json({ error: "Invalid album ID" });
    }
    const albumData = await fetchJsonWithTimeout<any>(
      `https://api.deezer.com/album/${encodeURIComponent(id)}`,
      5000,
    );
    if (!albumData || albumData.error || !albumData.title) {
      return res.status(404).json({ error: "Album not found" });
    }
    const cover = safeHttpsImageUrl(
      albumData.cover_big || albumData.cover_medium || albumData.cover,
    );
    const album: NormalizedMusicAlbum = {
      id: String(albumData.id),
      title: String(albumData.title),
      artist: String(albumData.artist?.name || "Artist"),
      cover,
      trackCount: typeof albumData.nb_tracks === "number" ? albumData.nb_tracks : undefined,
    };
    const rawTracks = Array.isArray(albumData.tracks?.data) ? albumData.tracks.data : [];
    const tracks = rawTracks
      .map((item: any) =>
        normalizeDeezerTrack(item, { id: album.id, title: album.title, cover }),
      )
      .filter((t: NormalizedMusicTrack | null): t is NormalizedMusicTrack => Boolean(t));

    return res.json({ album, tracks });
  });

  app.get("/api/music/search", async (req: Request, res: Response) => {
    const rawQuery = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const query = rawQuery.slice(0, 120) || "today's top hits";
    const cacheKey = query.toLowerCase();

    const cached = musicSearchCache.get(cacheKey);
    if (cached && Date.now() - cached.at < MUSIC_CACHE_TTL_MS) {
      return res.json({
        query,
        tracks: cached.tracks,
        albums: cached.albums,
      });
    }

    try {
      const [catalog, audiusTracks] = await Promise.all([
        searchCatalogMusic(query),
        searchAudiusTracks(query),
      ]);

      const merged: NormalizedMusicTrack[] = [];
      const seen = new Set<string>();
      for (const t of [...catalog.tracks, ...audiusTracks]) {
        const key = `${t.title.toLowerCase()}::${t.artist.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(t);
      }

      const finalTracks = merged.slice(0, 30);
      if (musicSearchCache.size >= 80) {
        const oldest = musicSearchCache.keys().next().value;
        if (oldest) musicSearchCache.delete(oldest);
      }
      if (finalTracks.length > 0 || catalog.albums.length > 0) {
        musicSearchCache.set(cacheKey, {
          tracks: finalTracks,
          albums: catalog.albums,
          at: Date.now(),
        });
      }

      return res.json({
        query,
        tracks: finalTracks,
        albums: catalog.albums,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Music search failed";
      return res.status(502).json({ error: message });
    }
  });

  app.get("/api/music/stream", async (req: Request, res: Response) => {
    const ownHosts = getOwnHosts(req);
    if (
      isAutomatedBotRequest(req) ||
      isDisallowedOriginOrHotlink(req, ownHosts, { allowNullOrigin: true })
    ) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const ip = getClientIp(req);
    const rate = checkEndpointRateLimit("music-stream", ip, 45, 60_000);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSec));
      return res.status(429).json({ error: "Too many music stream requests." });
    }
    const provider = String(req.query.provider || "").trim().toLowerCase();
    const id = String(req.query.id || "").trim();
    if (!provider || !id || !/^[A-Za-z0-9_.:-]{1,80}$/.test(id)) {
      return res.status(400).json({ error: "Invalid track stream parameters" });
    }

    let targetStreamUrl = "";
    const fallbackMime = "audio/mpeg";

    if (provider === "audius") {
      targetStreamUrl = `${AUDIUS_DISCOVERY_BASES[0]}/v1/tracks/${encodeURIComponent(id)}/stream?app_name=vesper`;
    } else if (provider === "deezer") {
      const deezerTrack = await fetchJsonWithTimeout<{ preview?: string }>(
        `https://api.deezer.com/track/${encodeURIComponent(id)}`,
        4500,
      );
      if (deezerTrack?.preview && deezerTrack.preview.startsWith("https://")) {
        targetStreamUrl = deezerTrack.preview;
      }
    }

    if (!targetStreamUrl) {
      return res.status(404).json({ error: "Track audio stream unavailable" });
    }

    const ok = await streamUpstream(targetStreamUrl, req, res, fallbackMime);
    if (!ok && !res.headersSent) {
      return res.status(502).json({ error: "Unable to stream track audio" });
    }
  });

  app.get("/api/music/cover", async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const rate = checkEndpointRateLimit("music-cover", ip, 60, 60_000);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSec));
      return res.status(429).json({ error: "Too many cover requests." });
    }
    const rawUrl = typeof req.query.url === "string" ? req.query.url.trim() : "";
    if (!rawUrl) {
      return res.status(400).json({ error: "Missing cover URL" });
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    const onClose = () => {
      if (!res.writableEnded) controller.abort();
    };
    res.on("close", onClose);
    try {
      const parsed = await validateProxyUrl(rawUrl, getOwnHosts(req));
      if (
        parsed.protocol !== "https:" ||
        (!parsed.hostname.includes("dzcdn.net") &&
          !parsed.hostname.includes("audius.co") &&
          !parsed.hostname.includes("apple.com") &&
          !parsed.hostname.includes("mzstatic.com"))
      ) {
        return res.status(403).json({ error: "Cover domain not allowed" });
      }
      const upstream = await fetch(parsed.href, {
        headers: { "user-agent": "VesperMusic/2.0" },
        signal: controller.signal,
      });
      if (!upstream.ok) {
        return res.status(502).json({ error: "Cover unavailable" });
      }
      const ct = upstream.headers.get("content-type") || "image/jpeg";
      const { buffer, exceeded } = await readUpstreamBufferWithLimit(upstream, 2_000_000);
      if (exceeded) {
        return res.status(413).json({ error: "Cover exceeds size limit" });
      }
      res.setHeader("Content-Type", ct);
      res.setHeader("Cache-Control", "public, max-age=86400");
      return res.send(buffer);
    } catch {
      if (!res.headersSent) {
        res.status(502).json({ error: "Cover proxy failed" });
      }
    } finally {
      clearTimeout(timer);
      res.off("close", onClose);
    }
  });

  app.get("/api/music/resolve-youtube", async (req: Request, res: Response) => {
    const rawQuery = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (!rawQuery) {
      return res.status(400).json({ error: "Missing query" });
    }
    const query = `${rawQuery.slice(0, 120)} official audio`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    try {
      const target = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=en&gl=US`;
      const upstream = await fetch(target, {
        headers: {
          "user-agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          "accept-language": "en-US,en;q=0.9",
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!upstream.ok) {
        return res.status(502).json({ error: "YouTube audio lookup failed" });
      }
      const html = await upstream.text();
      const data = extractYtInitialDataJson(html);
      const parsed = data ? extractYouTubeSearchFromData(data) : { channels: [], items: [] };
      const best = parsed.items[0] || null;
      return res.json({ videoId: best?.id || null, title: best?.title || null });
    } catch {
      clearTimeout(timer);
      return res.status(502).json({ error: "YouTube audio lookup timed out" });
    }
  });

  app.post("/api/1v1/token", (_req: Request, res: Response) => {
    res.json({ token: null, handle: "Guest" });
  });

  // 2. Game Catalog, Cover Art, Shims & Hosting Routes (modularized under api/_games/)
  registerPlayableRoutes(app);
  registerGameRoutes(app, { isProduction, distDir });

  app.use(
    (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      const message =
        err instanceof Error ? err.message : "Internal server error";
      if (!res.headersSent) {
        res.status(500).json({ error: message });
      }
    },
  );

  return app;
}

const app = createApp();
export default app;
