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
}

export interface ProxyRequestOptions {
  method?: 'GET' | 'POST';
  body?: string | null;
  contentType?: string;
}

export interface ProxyServerInfo {
  epoxyTls: boolean;
  wispAvailable: boolean;
  wispPath: string;
}

let cachedServerInfo: ProxyServerInfo | null = null;
const epoxyClients = new Map<string, Promise<EpoxyTransport>>();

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

export async function getProxyServerInfo(): Promise<ProxyServerInfo> {
  if (cachedServerInfo) return cachedServerInfo;
  try {
    const resp = await fetch('/api/proxy/info');
    if (resp.ok) {
      cachedServerInfo = (await resp.json()) as ProxyServerInfo;
      return cachedServerInfo;
    }
  } catch {
    // Fallback below
  }
  return { epoxyTls: true, wispAvailable: false, wispPath: '/wisp/' };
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
    await withTimeout(client.init(), 8000, 'Epoxy TLS init timeout');
    return client;
  })();

  epoxyClients.set(wispUrl, initPromise);
  try {
    return await initPromise;
  } catch (err) {
    epoxyClients.delete(wispUrl);
    throw err;
  }
}

async function readTransferrableText(
  body: ReadableStream<Uint8Array> | ArrayBuffer | Blob | string | null | undefined,
): Promise<string> {
  if (!body) return '';
  if (typeof body === 'string') return body;
  if (body instanceof ArrayBuffer) return new TextDecoder().decode(body);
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

function toSubresourceProxy(rawTarget: string, base: URL): string {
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
    return `${window.location.origin}/api/proxy?url=${encodeURIComponent(resolved.href)}`;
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

function rewriteEpoxyHtml(html: string, base: URL): { html: string; title: string } {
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
  function stripOwnOrigin(u) {
    if (!u || typeof u !== "string") return u;
    if (u.indexOf("/api/proxy?url=") !== -1) return u;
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
  function toProxied(u) {
    if (!u || typeof u !== "string") return u;
    var trimmed = u.trim();
    if (!trimmed || /^(#|javascript:|data:|blob:|mailto:|tel:|about:blank)/i.test(trimmed)) return u;
    if (trimmed.indexOf("/api/proxy?url=") !== -1) {
      if (trimmed.startsWith("/")) return ORIGIN + trimmed;
      return trimmed;
    }
    try {
      var parsed = new URL(stripOwnOrigin(trimmed), BASE_URL);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return u;
      return ORIGIN + "/api/proxy?url=" + encodeURIComponent(parsed.href);
    } catch (e) {
      return u;
    }
  }
  function rewriteSrcset(val) {
    if (!val || typeof val !== "string") return val;
    return val.split(",").map(function (part) {
      var pieces = part.trim().split(/\\s+/);
      if (!pieces[0]) return part;
      pieces[0] = toProxied(pieces[0]);
      return pieces.join(" ");
    }).join(", ");
  }
  function makeMemoryStorage() {
    var map = Object.create(null);
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
      setItem: function (k, v) { map[String(k)] = String(v); },
      removeItem: function (k) { delete map[String(k)]; },
      clear: function () { map = Object.create(null); },
      key: function (i) { return Object.keys(map)[i] || null; },
      get length() { return Object.keys(map).length; }
    };
  }
  try { void window.localStorage.length; } catch (e) {
    try { Object.defineProperty(window, "localStorage", { value: makeMemoryStorage(), configurable: true }); } catch (err) {}
  }
  try { void window.sessionStorage.length; } catch (e) {
    try { Object.defineProperty(window, "sessionStorage", { value: makeMemoryStorage(), configurable: true }); } catch (err) {}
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
        window.parent.postMessage({ type: "vesper-proxy-nav", url: BASE_URL, title: document.title || "" }, "*");
      }
    };
    history.replaceState = function (_s, _t, u) {
      if (typeof u === "string") {
        BASE_URL = toAbs(u);
        window.parent.postMessage({ type: "vesper-proxy-nav", url: BASE_URL, title: document.title || "" }, "*");
      }
    };
  } catch (e) {}
  try {
    function patchUrlProp(Proto, prop) {
      if (!Proto) return;
      var desc = Object.getOwnPropertyDescriptor(Proto, prop);
      if (!desc || !desc.set || !desc.get) return;
      Object.defineProperty(Proto, prop, {
        configurable: true,
        enumerable: desc.enumerable,
        get: function () { return desc.get.call(this); },
        set: function (val) { return desc.set.call(this, typeof val === "string" ? toProxied(val) : val); }
      });
    }
    patchUrlProp(window.HTMLScriptElement && HTMLScriptElement.prototype, "src");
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
    var absUrl = rawHref.indexOf("/api/proxy?url=") !== -1
      ? decodeURIComponent(rawHref.split("/api/proxy?url=")[1])
      : toAbs(rawHref);
    if (/^https?:/i.test(absUrl)) {
      ev.preventDefault();
      window.parent.postMessage({ type: "vesper-proxy-nav", url: absUrl, title: "", navigate: true }, "*");
    }
  }, true);
  document.addEventListener("submit", function (ev) {
    var form = ev.target;
    if (!form || form.tagName !== "FORM") return;
    var rawAction = form.getAttribute("action") || BASE_URL;
    var actionAbs = rawAction.indexOf("/api/proxy?url=") !== -1
      ? decodeURIComponent(rawAction.split("/api/proxy?url=")[1])
      : toAbs(rawAction);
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
  if (window.fetch) {
    var origFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      if (typeof input === "string") input = toProxied(input);
      else if (typeof URL !== "undefined" && input instanceof URL) input = toProxied(input.href);
      else if (input && typeof Request !== "undefined" && input instanceof Request) {
        input = new Request(toProxied(input.url), input);
      }
      return origFetch(input, init);
    };
  }
  if (window.XMLHttpRequest) {
    var origOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      var args = Array.prototype.slice.call(arguments);
      if (typeof url === "string") args[1] = toProxied(url);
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
      window.parent.postMessage({ type: "vesper-proxy-nav", url: toAbs(u), title: "", navigate: true }, "*");
    }
    return null;
  };
})();
</script>`;

  let out = html
    .replace(/<base\b[^>]*>/gi, '')
    .replace(/<meta\b[^>]*http-equiv=["']content-security-policy["'][^>]*>/gi, '')
    .replace(/\s+(integrity|crossorigin)=["'][^"']*["']/gi, '')
    .replace(
      /<meta\b([^>]*http-equiv=["']refresh["'][^>]*content=["']\s*\d+\s*;\s*url=)([^"']+)(["'][^>]*)>/gi,
      (_m, pre, targetUrl, post) =>
        `<meta${pre}${toSubresourceProxy(targetUrl, effectiveBase)}${post}>`,
    )
    .replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_m, open, css, close) => {
      const rewrittenCss = String(css).replace(
        /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi,
        (_u, q, assetUrl) => `url(${q}${toSubresourceProxy(assetUrl, effectiveBase)}${q})`,
      );
      return `${open}${rewrittenCss}${close}`;
    })
    .replace(/\b(href|src|action|poster|data-src)=["']([^"']+)["']/gi, (_m, attr, val) => {
      const next = toSubresourceProxy(val, effectiveBase);
      return `${attr}="${next}"`;
    })
    .replace(/\bsrcset=["']([^"']+)["']/gi, (_m, val) => {
      const rewritten = String(val)
        .split(',')
        .map((part) => {
          const pieces = part.trim().split(/\s+/);
          if (!pieces[0]) return part;
          pieces[0] = toSubresourceProxy(pieces[0], effectiveBase);
          return pieces.join(' ');
        })
        .join(', ');
      return `srcset="${rewritten}"`;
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
  const httpFallbackSrc = `/api/proxy?url=${encodeURIComponent(targetUrl)}`;

  const executeHttpFallback = async (
    fallbackReason?: string,
  ): Promise<ProxyLoadResult> => {
    if (method === 'POST') {
      const resp = await fetch(httpFallbackSrc, {
        method: 'POST',
        headers: {
          'content-type': reqOpts.contentType || 'application/x-www-form-urlencoded',
        },
        body: reqOpts.body || '',
      });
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
      iframeSrc: httpFallbackSrc,
    };
  };

  if (settings.mode === 'http') {
    return await executeHttpFallback();
  }

  const info = await getProxyServerInfo();
  const wispUrl = resolveWispUrl(settings.wispUrl, info);
  let fallbackReason: string | undefined;

  try {
    const client = await getEpoxyClient(wispUrl);
    let currentUrl = new URL(targetUrl);
    const baseHeaders: [string, string][] = [
      ['accept', 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'],
      ['accept-language', 'en-US,en;q=0.9'],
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
      10000,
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
            ['accept', 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'],
            ['accept-language', 'en-US,en;q=0.9'],
          ],
          undefined,
        ),
        10000,
        'Epoxy TLS redirect timeout',
      );
      hops++;
    }

    const contentType = getHeaderValue(response.headers, 'content-type').toLowerCase();
    if (
      contentType.includes('text/html') ||
      contentType.includes('application/xhtml') ||
      !contentType
    ) {
      let rawHtml = await withTimeout(
        readTransferrableText(response.body),
        10000,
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
              ['accept', 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'],
              ['accept-language', 'en-US,en;q=0.9'],
            ],
            undefined,
          ),
          10000,
          'Epoxy TLS meta-redirect timeout',
        );
        rawHtml = await withTimeout(
          readTransferrableText(nextResp.body),
          10000,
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
        const { html, title } = rewriteEpoxyHtml(rawHtml, currentUrl);
        return {
          transport: 'epoxy-tls',
          wispEndpoint: wispUrl,
          finalUrl: currentUrl.href,
          title,
          srcDoc: html,
        };
      }
    }

    return {
      transport: 'epoxy-tls',
      wispEndpoint: wispUrl,
      finalUrl: currentUrl.href,
      iframeSrc: `/api/proxy?url=${encodeURIComponent(currentUrl.href)}`,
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
