import EpoxyTransport, { epoxyInfo } from '@mercuryworkshop/epoxy-transport';
import type { ProxySettings, SearchEngineId } from '../types/preferences';

export const DEFAULT_PUBLIC_WISP_URL = 'wss://wisp.mercurywork.shop/';
export const EPOXY_TLS_VERSION = epoxyInfo?.version || '2.1';

export interface ProxyLoadResult {
  transport: 'epoxy-tls' | 'http-proxy';
  wispEndpoint?: string;
  fallbackReason?: string;
  finalUrl: string;
  title?: string;
  srcDoc?: string;
  iframeSrc?: string;
  downloadUrl?: string;
  downloadFilename?: string;
}

const DOWNLOAD_EXT_PATTERN =
  /\.(zip|7z|rar|tar|gz|tgz|bz2|xz|exe|msi|dmg|pkg|deb|rpm|appimage|apk|ipa|iso|bin|rom|nes|snes|gba|nds|pdf|docx?|xlsx?|pptx?|csv|mp3|wav|ogg|flac|mp4|webm|mov)(\?|$|#)/i;
const DOWNLOAD_PATH_PATTERN = /\/(download|downloads)(\/|$|\?)/i;

export function isDownloadableProxyUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (
      DOWNLOAD_EXT_PATTERN.test(parsed.pathname) ||
      DOWNLOAD_PATH_PATTERN.test(parsed.pathname)
    ) {
      return true;
    }
    return parsed.searchParams.get('dl') === '1' || parsed.searchParams.has('download');
  } catch {
    return DOWNLOAD_EXT_PATTERN.test(rawUrl) || DOWNLOAD_PATH_PATTERN.test(rawUrl);
  }
}

function parseContentDispositionFilename(disposition: string): string {
  if (!disposition) return '';
  const utf8Match = disposition.match(/filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;\r\n]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].replace(/["']/g, '').trim());
    } catch {
      return utf8Match[1].replace(/["']/g, '').trim();
    }
  }
  const quotedMatch = disposition.match(/filename\s*=\s*"([^"\r\n]+)"/i);
  if (quotedMatch?.[1]) return quotedMatch[1].trim();
  const bareMatch = disposition.match(/filename\s*=\s*([^;\r\n]+)/i);
  return bareMatch?.[1]?.replace(/["']/g, '').trim() || '';
}

export interface ProxyStorageSeed {
  local?: Record<string, string>;
  session?: Record<string, string>;
}

export interface ProxyRequestOptions {
  method?: 'GET' | 'POST';
  body?: string | null;
  contentType?: string;
  proxySessionId?: string;
  initialStorage?: ProxyStorageSeed;
}

export interface ProxyServerInfo {
  epoxyTls: boolean;
  wispAvailable: boolean;
  wispPath: string;
  serverEnabled?: boolean;
  accessCodeRequired?: boolean;
  unlocked?: boolean;
  proxyToken?: string;
}

let cachedServerInfo: ProxyServerInfo | null = null;
let cachedServerInfoAt = 0;
const epoxyClients = new Map<string, Promise<EpoxyTransport>>();
let epoxyWasmBroken = false;

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  message: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export function getCachedProxyToken(): string {
  return cachedServerInfo?.proxyToken || '';
}

export async function getProxyServerInfo(forceRefresh = false): Promise<ProxyServerInfo> {
  if (
    !forceRefresh &&
    cachedServerInfo &&
    Date.now() - cachedServerInfoAt < 30 * 60 * 1000
  ) {
    return cachedServerInfo;
  }
  try {
    const resp = await fetch('/api/proxy/info');
    if (resp.ok) {
      cachedServerInfo = (await resp.json()) as ProxyServerInfo;
      cachedServerInfoAt = Date.now();
      return cachedServerInfo;
    }
  } catch {
    // Fallback below
  }
  return { epoxyTls: true, wispAvailable: false, wispPath: '/wisp/' };
}

export async function ensureProxyToken(): Promise<string> {
  const info = await getProxyServerInfo(!cachedServerInfo?.proxyToken);
  return info.proxyToken || '';
}

export async function unlockProxyServer(code: string): Promise<{ unlocked: boolean; error?: string }> {
  try {
    const resp = await fetch('/api/proxy/unlock', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      unlocked?: boolean;
      proxyToken?: string;
      error?: string;
    };
    if (!resp.ok || !data.unlocked) {
      return { unlocked: false, error: data.error || 'Invalid access code' };
    }
    if (cachedServerInfo) {
      cachedServerInfo = {
        ...cachedServerInfo,
        unlocked: true,
        proxyToken: data.proxyToken || cachedServerInfo.proxyToken,
      };
      cachedServerInfoAt = Date.now();
    } else {
      await getProxyServerInfo(true);
    }
    return { unlocked: true };
  } catch {
    return { unlocked: false, error: 'Unable to verify access code' };
  }
}

export function resolveWispUrl(
  customWispUrl?: string,
  serverInfo?: ProxyServerInfo,
): string {
  const trimmed = (customWispUrl || '').trim();
  if (trimmed) {
    let normalized = trimmed;
    if (normalized.startsWith('https://')) {
      normalized = `wss://${normalized.slice(8)}`;
    } else if (normalized.startsWith('http://')) {
      normalized = `ws://${normalized.slice(7)}`;
    } else if (!normalized.startsWith('ws://') && !normalized.startsWith('wss://')) {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      normalized = normalized.startsWith('/')
        ? `${proto}//${window.location.host}${normalized}`
        : `wss://${normalized}`;
    }
    return normalized.endsWith('/') ? normalized : `${normalized}/`;
  }
  if (serverInfo && !serverInfo.wispAvailable) {
    return DEFAULT_PUBLIC_WISP_URL;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/wisp/`;
}

export function looksLikeUrl(rawInput: string): boolean {
  const s = rawInput.trim();
  if (!s || /\s/.test(s)) return false;
  if (/^https?:\/\//i.test(s)) return true;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#].*)?$/i.test(s) && !/^\d+(\.\d+)+$/.test(s);
}

export function resolveInputToUrl(
  rawInput: string,
  searchEngine: SearchEngineId = 'duckduckgo',
): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return 'https://html.duckduckgo.com/html/';
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (looksLikeUrl(trimmed)) {
    return `https://${trimmed}`;
  }
  const q = encodeURIComponent(trimmed);
  switch (searchEngine) {
    case 'wikipedia':
      return `https://en.wikipedia.org/w/index.php?search=${q}`;
    case 'bing':
      return `https://www.bing.com/search?q=${q}`;
    case 'brave':
      return `https://search.brave.com/search?q=${q}`;
    case 'duckduckgo':
    default:
      return `https://html.duckduckgo.com/html/?q=${q}`;
  }
}

async function getEpoxyClient(wispUrl: string): Promise<EpoxyTransport> {
  if (epoxyWasmBroken) {
    throw new Error('Epoxy WASM unavailable in current bundle');
  }
  const existing = epoxyClients.get(wispUrl);
  if (existing) {
    try {
      const client = await existing;
      if (client.ready) return client;
    } catch {
      epoxyClients.delete(wispUrl);
    }
  }

  const initPromise = (async () => {
    const client = new EpoxyTransport({
      wisp: wispUrl,
      wisp_v2: false,
      redirect_limit: 5,
    });
    await withTimeout(client.init(), 3500, 'Epoxy TLS init timeout');
    return client;
  })();

  epoxyClients.set(wispUrl, initPromise);
  try {
    return await initPromise;
  } catch (err) {
    epoxyClients.delete(wispUrl);
    const msg = err instanceof Error ? err.message : String(err || '');
    if (/wasm|WebAssembly|magic word|fetch/i.test(msg)) {
      epoxyWasmBroken = true;
    }
    throw err;
  }
}

async function readTransferrableText(
  body: ReadableStream<Uint8Array> | ArrayBuffer | ArrayBufferView | Blob | string | null | undefined,
): Promise<string> {
  if (!body) return '';
  if (typeof body === 'string') return body;
  if (body instanceof ArrayBuffer) return new TextDecoder().decode(body);
  if (ArrayBuffer.isView(body)) return new TextDecoder().decode(body);
  if (body instanceof Blob) return await body.text();
  if (typeof ReadableStream !== 'undefined' && body instanceof ReadableStream) {
    return await new Response(body).text();
  }
  return '';
}

function getHeaderValue(headers: [string, string][], key: string): string {
  const lower = key.toLowerCase();
  const match = headers.find(([k]) => k.toLowerCase() === lower);
  return match ? match[1] : '';
}

function toSubresourceProxy(
  rawTarget: string,
  base: URL,
  proxySessionId = '',
  proxyToken = '',
): string {
  const trimmed = rawTarget.trim();
  if (
    !trimmed ||
    trimmed.startsWith('#') ||
    /^(javascript:|data:|blob:|mailto:|tel:|about:)/i.test(trimmed)
  ) {
    return trimmed;
  }
  try {
    const resolved = new URL(trimmed, base);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return trimmed;
    }
    const psSuffix = proxySessionId ? `&ps=${encodeURIComponent(proxySessionId)}` : '';
    const ptSuffix = proxyToken ? `&pt=${encodeURIComponent(proxyToken)}` : '';
    return `${window.location.origin}/api/proxy?url=${encodeURIComponent(resolved.href)}${psSuffix}${ptSuffix}`;
  } catch {
    return trimmed;
  }
}

function extractMetaRefreshTarget(html: string, base: URL): URL | null {
  if (html.length > 12_000) return null;
  const match = html.match(
    /<meta\b[^>]*http-equiv=["']refresh["'][^>]*content=["']\s*\d+\s*;\s*url=([^"']+)["'][^>]*>/i,
  );
  if (!match?.[1]) return null;
  try {
    const resolved = new URL(match[1].replace(/&amp;/gi, '&').trim(), base);
    if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
      return resolved;
    }
  } catch {
    // Ignore invalid meta refresh URL
  }
  return null;
}

function rewriteEpoxyLocationAssignments(code: string): string {
  if (!code || !code.includes('location')) return code;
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
  let lastNonWs = '';

  const isIdentStartCode = (c: number) =>
    (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36;
  const isIdentCharCode = (c: number) =>
    isIdentStartCode(c) || (c >= 48 && c <= 57);
  const isWsCode = (c: number) => c === 32 || c === 9 || c === 13 || c === 10;
  const regexPrevKeywords = new Set([
    'return',
    'case',
    'throw',
    'else',
    'do',
    'typeof',
    'void',
    'delete',
    'in',
    'of',
    'instanceof',
    'new',
    'yield',
    'await',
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
      const end = code.indexOf('\n', i);
      if (end === -1) {
        chunks.push(code.slice(i));
        break;
      }
      chunks.push(code.slice(i, end));
      i = end;
      continue;
    }

    if (cc === 47 && code.charCodeAt(i + 1) === 42) {
      const end = code.indexOf('*/', i + 2);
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
      const tplChunks: string[] = ['`'];
      let segStart = j;
      while (j < n) {
        const c = code.charCodeAt(j);
        if (c === 92) {
          j += 2;
          continue;
        }
        if (c === 36 && code.charCodeAt(j + 1) === 123) {
          if (j > segStart) tplChunks.push(code.slice(segStart, j));
          tplChunks.push('${');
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
          tplChunks.push(inner.includes('location') ? rewriteEpoxyLocationAssignments(inner) : inner);
          if (k < n && code.charCodeAt(k) === 125) {
            tplChunks.push('}');
            j = k + 1;
          } else {
            j = k;
          }
          segStart = j;
          continue;
        }
        if (c === 96) {
          if (j > segStart) tplChunks.push(code.slice(segStart, j));
          tplChunks.push('`');
          j++;
          segStart = j;
          break;
        }
        j++;
      }
      if (j > segStart) tplChunks.push(code.slice(segStart, j));
      chunks.push(tplChunks.join(''));
      i = j;
      lastNonWs = '`';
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
      lastNonWs = '/';
      canStartRegex = false;
      continue;
    }

    if (isIdentStartCode(cc)) {
      let j = i + 1;
      while (j < n && isIdentCharCode(code.charCodeAt(j))) j++;
      const ident = code.slice(i, j);
      const isLocHost =
        ident === 'window' ||
        ident === 'self' ||
        ident === 'globalThis' ||
        (ident === 'document' && !hasLocalDocumentShadow);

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
    canStartRegex = '([=,!&|?:;{}'.includes(ch);
  }
  return chunks.join('');
}

function rewriteEpoxyHtml(
  html: string,
  base: URL,
  proxySessionId = '',
  initialStorage: ProxyStorageSeed = {},
  proxyToken = '',
): { html: string; title: string } {
  let effectiveBase = base;
  const baseMatch = html.match(/<base\b[^>]*href=["']([^"']+)["'][^>]*>/i);
  if (baseMatch?.[1]) {
    try {
      effectiveBase = new URL(baseMatch[1], base);
    } catch {
      effectiveBase = base;
    }
  }

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : base.hostname;

  const navShim = `
<script>
(function () {
  var BASE_URL = ${JSON.stringify(effectiveBase.href).replace(/</g, '\\u003c')};
  var ORIGIN = ${JSON.stringify(window.location.origin).replace(/</g, '\\u003c')};
  var PROXY_SESSION = ${JSON.stringify(proxySessionId).replace(/</g, '\\u003c')};
  var PROXY_TOKEN = ${JSON.stringify(proxyToken).replace(/</g, '\\u003c')};
  var INITIAL_STORAGE = ${JSON.stringify({
    local: initialStorage.local || null,
    session: initialStorage.session || null,
  }).replace(/</g, '\\u003c')};
  var DOWNLOAD_EXT_RE = /\\.(zip|7z|rar|tar|gz|tgz|bz2|xz|exe|msi|dmg|pkg|deb|rpm|appimage|apk|ipa|iso|bin|rom|nes|snes|gba|nds|pdf|docx?|xlsx?|pptx?|csv|mp3|wav|ogg|flac|mp4|webm|mov)(\\?|$|#)/i;
  var DOWNLOAD_PATH_RE = /\\/(download|downloads)(\\/|$|\\?)/i;
  var rawFetch = window.fetch ? window.fetch.bind(window) : null;
  function stripOwnOrigin(u) {
    if (!u || typeof u !== "string") return u;
    if (u.indexOf("/api/proxy?") !== -1) return u;
    if (ORIGIN && u.indexOf(ORIGIN + "/") === 0) {
      return u.slice(ORIGIN.length);
    }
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
        var p = new URL(u, ORIGIN || BASE_URL);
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
      var outExisting = trimmed.startsWith("/") ? ORIGIN + trimmed : trimmed;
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
      var out = ORIGIN + "/api/proxy?url=" + encodeURIComponent(parsed.href);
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
      } catch (e) {}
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
      window.parent.postMessage({ type: "vesper-proxy-nav", url: absUrl, title: "", navigate: true }, "*");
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
    try { Object.defineProperty(window, "localStorage", { value: makeSyncedStorage("local", INITIAL_STORAGE.local), configurable: true }); } catch (err) {}
  }
  try { void window.sessionStorage.length; } catch (e) {
    try { Object.defineProperty(window, "sessionStorage", { value: makeSyncedStorage("session", INITIAL_STORAGE.session), configurable: true }); } catch (err) {}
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
    history.pushState = function (_s, _t, u) {
      if (typeof u === "string") {
        BASE_URL = toAbs(u);
        syncVesperLoc();
        window.parent.postMessage({ type: "vesper-proxy-nav", url: BASE_URL, title: document.title || "" }, "*");
      }
    };
    history.replaceState = function (_s, _t, u) {
      if (typeof u === "string") {
        BASE_URL = toAbs(u);
        syncVesperLoc();
        window.parent.postMessage({ type: "vesper-proxy-nav", url: BASE_URL, title: document.title || "" }, "*");
      }
    };
  } catch (e) {}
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
  document.addEventListener("click", function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest("a[href]") : null;
    if (!el) return;
    var rawHref = el.getAttribute("href");
    if (!rawHref || rawHref.startsWith("#") || /^javascript:/i.test(rawHref)) return;
    var absUrl = unwrapProxyUrl(rawHref);
    if (el.hasAttribute("download") || looksDownloadable(absUrl)) {
      ev.preventDefault();
      triggerDownload(absUrl, el.getAttribute("download") || "");
      return;
    }
    if (/^https?:/i.test(absUrl)) {
      ev.preventDefault();
      window.parent.postMessage({ type: "vesper-proxy-nav", url: absUrl, title: "", navigate: true }, "*");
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
            window.parent.postMessage({ type: "vesper-proxy-nav", url: abs, title: "", navigate: true }, "*");
            return;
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
    ev.preventDefault();
    try {
      var fd = new FormData(form);
      if (method === "POST") {
        var params = new URLSearchParams();
        fd.forEach(function (v, k) {
          if (typeof v === "string") params.append(k, v);
        });
        window.parent.postMessage({
          type: "vesper-proxy-nav",
          url: actionAbs,
          method: "POST",
          formBody: params.toString(),
          title: "",
          navigate: true
        }, "*");
      } else {
        var target = new URL(actionAbs);
        fd.forEach(function (v, k) {
          if (typeof v === "string") target.searchParams.set(k, v);
        });
        window.parent.postMessage({
          type: "vesper-proxy-nav",
          url: target.href,
          method: "GET",
          title: "",
          navigate: true
        }, "*");
      }
    } catch (e) {}
  }, true);
  if (rawFetch) {
    window.fetch = function (input, init) {
      var nextInit = init;
      if (nextInit && nextInit.mode === "same-origin") {
        nextInit = Object.assign({}, nextInit, { mode: "cors" });
      }
      if (typeof input === "string") input = toProxied(input, false, true);
      else if (typeof URL !== "undefined" && input instanceof URL) input = toProxied(input.href, false, true);
      else if (input && typeof Request !== "undefined" && input instanceof Request) {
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
  window.open = function (u) {
    if (typeof u === "string") {
      var abs = unwrapProxyUrl(u);
      if (looksDownloadable(abs)) {
        triggerDownload(abs, "");
        return null;
      }
      window.parent.postMessage({ type: "vesper-proxy-nav", url: abs, title: "", navigate: true }, "*");
    }
    return null;
  };
})();
</script>`;

  const preservedScripts: string[] = [];
  const tokenized = html.replace(
    /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
    (_m, attrs, body) => {
      const idx = preservedScripts.length;
      const rewrittenAttrs = String(attrs || '').replace(
        /\b(src)=["']([^"']+)["']/gi,
        (_a, attr, val) => `${attr}="${toSubresourceProxy(val, effectiveBase, proxySessionId, proxyToken)}"`,
      );
      const hasSrc = /\bsrc\s*=/i.test(String(attrs || ''));
      const typeMatch = String(attrs || '').match(/\btype\s*=\s*["']([^"']+)["']/i);
      const isJsScript =
        !hasSrc &&
        (!typeMatch ||
          /^(text\/javascript|application\/javascript|module)$/i.test(typeMatch[1].trim()));
      const nextBody = isJsScript
        ? rewriteEpoxyLocationAssignments(String(body || ''))
        : String(body || '');
      preservedScripts.push(`<script${rewrittenAttrs}>${nextBody}</script>`);
      return `__VESPER_EPOXY_SCRIPT_${idx}__`;
    },
  );

  let out = tokenized
    .replace(/<base\b[^>]*>/gi, '')
    .replace(/<meta\b[^>]*http-equiv=["']content-security-policy["'][^>]*>/gi, '')
    .replace(/\s+(integrity|crossorigin)=["'][^"']*["']/gi, '')
    .replace(
      /<meta\b([^>]*http-equiv=["']refresh["'][^>]*content=["']\s*\d+\s*;\s*url=)([^"']+)(["'][^>]*)>/gi,
      (_m, pre, targetUrl, post) =>
        `<meta${pre}${toSubresourceProxy(targetUrl, effectiveBase, proxySessionId, proxyToken)}${post}>`,
    )
    .replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_m, open, css, close) => {
      const rewrittenCss = String(css).replace(
        /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi,
        (_u, q, assetUrl) => `url(${q}${toSubresourceProxy(assetUrl, effectiveBase, proxySessionId, proxyToken)}${q})`,
      );
      return `${open}${rewrittenCss}${close}`;
    })
    .replace(/\b(href|src|action|poster|data-src)=["']([^"']+)["']/gi, (_m, attr, val) => {
      const next = toSubresourceProxy(val, effectiveBase, proxySessionId, proxyToken);
      return `${attr}="${next}"`;
    })
    .replace(/\bsrcset=["']([^"']+)["']/gi, (_m, val) => {
      const rewritten = String(val)
        .split(',')
        .map((part) => {
          const pieces = part.trim().split(/\s+/);
          if (!pieces[0]) return part;
          pieces[0] = toSubresourceProxy(pieces[0], effectiveBase, proxySessionId, proxyToken);
          return pieces.join(' ');
        })
        .join(', ');
      return `srcset="${rewritten}"`;
    })
    .replace(/\b(on[a-z]+)=(["'])([\s\S]*?)\2/gi, (_m, attr, quote, handler) => {
      const code = String(handler || '');
      if (!code.includes('location')) return `${attr}=${quote}${code}${quote}`;
      const rewritten = rewriteEpoxyLocationAssignments(code);
      return `${attr}=${quote}${rewritten}${quote}`;
    });

  out = out.replace(/__VESPER_EPOXY_SCRIPT_(\d+)__/g, (_m, n) => {
    const idx = Number(n);
    return preservedScripts[idx] ?? '';
  });

  if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head[^>]*>/i, (m) => `${m}${navShim}`);
  } else {
    out = `${navShim}${out}`;
  }

  return { html: out, title };
}

export async function loadUrlViaProxy(
  targetUrl: string,
  settings: ProxySettings,
  reqOpts: ProxyRequestOptions = {},
): Promise<ProxyLoadResult> {
  const method = reqOpts.method || 'GET';
  const proxySessionId = reqOpts.proxySessionId || '';
  const psParam = proxySessionId ? `&ps=${encodeURIComponent(proxySessionId)}` : '';
  const info = await getProxyServerInfo(!cachedServerInfo?.proxyToken);
  const activeToken = info.proxyToken || '';

  const buildHttpProxyUrl = (token: string) => {
    const ptParam = token ? `&pt=${encodeURIComponent(token)}` : '';
    return `/api/proxy?url=${encodeURIComponent(targetUrl)}${psParam}${ptParam}`;
  };

  const executeHttpFallback = async (
    fallbackReason?: string,
  ): Promise<ProxyLoadResult> => {
    let latestInfo = info;
    if (!latestInfo.proxyToken) {
      latestInfo = await getProxyServerInfo(true);
    }
    if (latestInfo.serverEnabled === false) {
      throw new Error(
        'Server HTTP proxy is paused to protect deployment capacity. Switch Proxy Mode to Epoxy TLS (Wisp) in Settings.',
      );
    }
    if (latestInfo.accessCodeRequired && !latestInfo.unlocked) {
      throw new Error(
        'Server proxy access code required. Unlock it in Settings → Web Proxy & Epoxy TLS.',
      );
    }
    const token = latestInfo.proxyToken || '';
    const httpSrc = buildHttpProxyUrl(token);

    if (method === 'POST') {
      const resp = await fetch(httpSrc, {
        method: 'POST',
        headers: {
          'content-type': reqOpts.contentType || 'application/x-www-form-urlencoded',
          ...(token ? { 'x-vesper-proxy-token': token } : {}),
        },
        body: reqOpts.body || '',
      });
      const ct = (resp.headers.get('content-type') || '').toLowerCase();
      if (!resp.ok && ct.includes('application/json')) {
        const errData = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || `Proxy returned HTTP ${resp.status}`);
      }
      const finalUrl = resp.headers.get('x-vesper-proxied-url') || targetUrl;
      const html = await resp.text();
      return {
        transport: 'http-proxy',
        fallbackReason,
        finalUrl,
        srcDoc: html,
      };
    }
    return {
      transport: 'http-proxy',
      fallbackReason,
      finalUrl: targetUrl,
      iframeSrc: httpSrc,
    };
  };

  if (settings.mode === 'http') {
    return await executeHttpFallback();
  }

  const wispUrl = resolveWispUrl(settings.wispUrl, info);
  let fallbackReason: string | undefined;

  try {
    const client = await getEpoxyClient(wispUrl);
    let currentUrl = new URL(targetUrl);
    const browserUa =
      typeof navigator !== 'undefined' && navigator.userAgent
        ? navigator.userAgent
        : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
    const baseHeaders: [string, string][] = [
      ['user-agent', browserUa],
      ['accept', 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'],
      ['accept-language', 'en-US,en;q=0.9'],
      ['referer', `${currentUrl.origin}/`],
    ];
    if (method === 'POST') {
      baseHeaders.push([
        'content-type',
        reqOpts.contentType || 'application/x-www-form-urlencoded',
      ]);
    }

    let response = await withTimeout(
      client.request(
        currentUrl,
        method,
        method === 'POST' ? (reqOpts.body ?? '') : null,
        baseHeaders,
        undefined,
      ),
      5500,
      'Epoxy TLS request timeout',
    );

    let hops = 0;
    while (response.status >= 300 && response.status < 400 && hops < 5) {
      const loc = getHeaderValue(response.headers, 'location');
      if (!loc) break;
      currentUrl = new URL(loc, currentUrl);
      response = await withTimeout(
        client.request(
          currentUrl,
          'GET',
          null,
          [
            ['user-agent', browserUa],
            ['accept', 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'],
            ['accept-language', 'en-US,en;q=0.9'],
            ['referer', `${currentUrl.origin}/`],
          ],
          undefined,
        ),
        5500,
        'Epoxy TLS redirect timeout',
      );
      hops++;
    }

    const contentDisposition = getHeaderValue(response.headers, 'content-disposition');
    const contentType = getHeaderValue(response.headers, 'content-type').toLowerCase();
    const isAttachment = /\battachment\b/i.test(contentDisposition);
    const isDownloadContentType =
      !contentType.includes('text/html') &&
      /(application\/zip|application\/x-zip|application\/octet-stream|application\/x-msdownload|application\/pdf|application\/x-gzip|application\/x-7z|application\/x-rar|application\/vnd\.android\.package-archive|application\/x-apple-diskimage)/i.test(
        contentType,
      );

    if (isAttachment || isDownloadContentType) {
      return {
        transport: 'epoxy-tls',
        wispEndpoint: wispUrl,
        finalUrl: currentUrl.href,
        downloadUrl: currentUrl.href,
        downloadFilename: parseContentDispositionFilename(contentDisposition),
      };
    }

    if (
      contentType.includes('text/html') ||
      contentType.includes('application/xhtml') ||
      !contentType
    ) {
      let rawHtml = await withTimeout(
        readTransferrableText(response.body),
        5500,
        'Epoxy TLS body timeout',
      );
      let metaHops = 0;
      while (metaHops < 3) {
        const metaTarget = extractMetaRefreshTarget(rawHtml, currentUrl);
        if (!metaTarget) break;
        currentUrl = metaTarget;
        const nextResp = await withTimeout(
          client.request(
            currentUrl,
            'GET',
            null,
            [
              ['user-agent', browserUa],
              ['accept', 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'],
              ['accept-language', 'en-US,en;q=0.9'],
            ],
            undefined,
          ),
          5500,
          'Epoxy TLS meta-redirect timeout',
        );
        rawHtml = await withTimeout(
          readTransferrableText(nextResp.body),
          5500,
          'Epoxy TLS body timeout',
        );
        metaHops++;
      }

      if (rawHtml.trim()) {
        if (
          currentUrl.hostname.endsWith('duckduckgo.com') &&
          (response.status === 202 ||
            response.status === 403 ||
            response.status === 429 ||
            rawHtml.includes('anonymized error code') ||
            rawHtml.includes('bots use DuckDuckGo') ||
            rawHtml.includes('challenge-form'))
        ) {
          return await executeHttpFallback('DuckDuckGo challenge — loaded search fallback');
        }
        const { html, title } = rewriteEpoxyHtml(
          rawHtml,
          currentUrl,
          proxySessionId,
          reqOpts.initialStorage,
          activeToken,
        );
        return {
          transport: 'epoxy-tls',
          wispEndpoint: wispUrl,
          finalUrl: currentUrl.href,
          title,
          srcDoc: html,
        };
      }
    }

    const ptSuffix = activeToken ? `&pt=${encodeURIComponent(activeToken)}` : '';
    return {
      transport: 'epoxy-tls',
      wispEndpoint: wispUrl,
      finalUrl: currentUrl.href,
      iframeSrc: `/api/proxy?url=${encodeURIComponent(currentUrl.href)}${psParam}${ptSuffix}`,
    };
  } catch (err) {
    epoxyClients.delete(wispUrl);
    fallbackReason = err instanceof Error ? err.message : 'Unable to reach Wisp server';
    if (settings.mode === 'epoxy') {
      throw new Error(
        `Epoxy TLS connection to ${wispUrl} failed (${fallbackReason}). Set a reachable wss://.../wisp/ URL in Settings or switch Proxy Mode to Auto.`,
      );
    }
  }

  return await executeHttpFallback(fallbackReason);
}
