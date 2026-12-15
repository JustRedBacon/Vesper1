import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  ExternalLink,
  Globe,
  Lock,
  Maximize2,
  Minimize2,
  RotateCw,
  Search,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  EPOXY_TLS_VERSION,
  ensureProxyToken,
  getCachedProxyToken,
  isDownloadableProxyUrl,
  loadUrlViaProxy,
  resolveInputToUrl,
  type ProxyLoadResult,
  type ProxyRequestOptions,
} from '../lib/epoxyProxy';
import type { ProxySettings } from '../types/preferences';

interface ProxyBrowserViewProps {
  tabId: string;
  initialUrl?: string;
  isActive: boolean;
  suspendWhenInactive?: boolean;
  proxySettings: ProxySettings;
  onUpdateTabInfo: (title: string, url: string) => void;
  onOpenSettings: () => void;
  onCloseTab: () => void;
}

const QUICK_BOOKMARKS = [
  { label: 'nowgg.fun', url: 'https://nowgg.fun/' },
  { label: 'Bing', url: 'https://www.bing.com/' },
  { label: 'DuckDuckGo', url: 'https://html.duckduckgo.com/html/' },
  { label: 'Wikipedia', url: 'https://en.wikipedia.org/' },
  { label: 'Internet Archive', url: 'https://archive.org/' },
  { label: 'Hacker News', url: 'https://news.ycombinator.com/' },
  { label: 'Scratch', url: 'https://scratch.mit.edu/' },
  { label: 'W3Schools', url: 'https://www.w3schools.com/' },
];

export function ProxyBrowserView({
  tabId,
  initialUrl = '',
  isActive,
  suspendWhenInactive = false,
  proxySettings,
  onUpdateTabInfo,
  onOpenSettings,
  onCloseTab,
}: ProxyBrowserViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const [history, setHistory] = useState<string[]>(() =>
    initialUrl ? [initialUrl] : [],
  );
  const [historyIndex, setHistoryIndex] = useState(() => (initialUrl ? 0 : -1));
  const [addressInput, setAddressInput] = useState(initialUrl);
  const [pageState, setPageState] = useState<ProxyLoadResult | null>(null);
  const [loading, setLoading] = useState(Boolean(initialUrl));
  const [slowLoad, setSlowLoad] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [downloadBanner, setDownloadBanner] = useState<string | null>(null);
  const [popupState, setPopupState] = useState<{
    id: string;
    url: string;
    title: string;
    nonce: number;
  } | null>(null);
  const popupIframeRef = useRef<HTMLIFrameElement | null>(null);
  const downloadTimerRef = useRef<number | null>(null);
  const inFlightRef = useRef(false);
  const requestIdRef = useRef(0);
  const localStorageMapRef = useRef<Record<string, Record<string, string>>>({});
  const sessionStorageMapRef = useRef<Record<string, Record<string, string>>>({});

  const proxySessionId = useMemo(() => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().replace(/-/g, '');
    }
    return `ps_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  }, [tabId]);

  const getStorageSeedForUrl = useCallback((urlStr: string) => {
    try {
      const origin = new URL(urlStr).origin;
      let persistedLocal = localStorageMapRef.current[origin];
      if (!persistedLocal) {
        try {
          const raw = window.localStorage.getItem(`vesper:proxy-ls:${origin}`);
          if (raw) {
            const parsed = JSON.parse(raw) as Record<string, string>;
            if (parsed && typeof parsed === 'object') {
              persistedLocal = parsed;
              localStorageMapRef.current[origin] = parsed;
            }
          }
        } catch {
          // Ignore storage read errors
        }
      }
      return {
        scope: origin,
        local: persistedLocal || {},
        session: sessionStorageMapRef.current[origin] || {},
      };
    } catch {
      return { scope: '', local: {}, session: {} };
    }
  }, []);

  const currentUrl = historyIndex >= 0 ? history[historyIndex] : '';

  const showDownloadToast = useCallback((label: string) => {
    if (downloadTimerRef.current !== null) {
      window.clearTimeout(downloadTimerRef.current);
    }
    setDownloadBanner(label);
    downloadTimerRef.current = window.setTimeout(() => {
      setDownloadBanner(null);
      downloadTimerRef.current = null;
    }, 3600);
  }, []);

  useEffect(() => {
    return () => {
      if (downloadTimerRef.current !== null) {
        window.clearTimeout(downloadTimerRef.current);
      }
    };
  }, []);

  const triggerBrowserDownload = useCallback(
    async (opts: { url?: string; dataUrl?: string; ref?: string; filename?: string }) => {
      const cleanName = (opts.filename || '')
        .replace(/[/\\?%*:|"<>]/g, '_')
        .trim();

      if (opts.dataUrl && /^data:[a-z0-9.+-]+\/[a-z0-9.+-]+/i.test(opts.dataUrl)) {
        try {
          const blob = await (await fetch(opts.dataUrl)).blob();
          const blobUrl = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = blobUrl;
          a.download = cleanName || 'download';
          a.style.display = 'none';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          window.setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
          showDownloadToast(`Downloading ${cleanName || 'file'}...`);
        } catch {
          // Ignore malformed data URLs
        }
        return;
      }

      if (!opts.url) return;
      let parsedTarget: URL;
      try {
        parsedTarget = new URL(opts.url);
      } catch {
        return;
      }
      if (parsedTarget.protocol !== 'http:' && parsedTarget.protocol !== 'https:') {
        return;
      }

      let safeRef = '';
      if (opts.ref) {
        try {
          const parsedRef = new URL(opts.ref);
          if (
            (parsedRef.protocol === 'http:' || parsedRef.protocol === 'https:') &&
            parsedRef.origin === parsedTarget.origin
          ) {
            safeRef = parsedRef.href;
          }
        } catch {
          // Ignore invalid referer
        }
      }

      const token = await ensureProxyToken();
      const downloadEndpoint =
        `/api/proxy?url=${encodeURIComponent(parsedTarget.href)}&dl=1` +
        (token ? `&pt=${encodeURIComponent(token)}` : '') +
        (safeRef ? `&ref=${encodeURIComponent(safeRef)}` : '');

      const guessedName =
        cleanName ||
        decodeURIComponent(parsedTarget.pathname.split('/').filter(Boolean).pop() || '') ||
        'file';

      const a = document.createElement('a');
      a.href = downloadEndpoint;
      a.download = cleanName || '';
      a.rel = 'noopener noreferrer';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showDownloadToast(`Starting download (${guessedName})...`);
    },
    [showDownloadToast],
  );

  useEffect(() => {
    if (!loading) {
      setSlowLoad(false);
      return;
    }
    const slowTimer = window.setTimeout(() => setSlowLoad(true), 3200);
    // Only clear spinner via safety timeout once pageState actually exists (waiting for iframe subresources)
    const safetyTimer = pageState
      ? window.setTimeout(() => setLoading(false), 7500)
      : null;
    return () => {
      window.clearTimeout(slowTimer);
      if (safetyTimer !== null) window.clearTimeout(safetyTimer);
    };
  }, [loading, currentUrl, pageState]);

  const performLoad = useCallback(
    async (
      targetUrl: string,
      reqOpts?: ProxyRequestOptions,
      forceHttpFallback = false,
    ) => {
      const reqId = ++requestIdRef.current;
      inFlightRef.current = true;
      setLoading(true);
      setSlowLoad(false);
      setErrorMsg(null);
      setPageState(null);
      try {
        const effectiveSettings = forceHttpFallback
          ? { ...proxySettings, mode: 'http' as const }
          : proxySettings;
        const seed = getStorageSeedForUrl(targetUrl);
        const mergedOpts: ProxyRequestOptions = {
          ...reqOpts,
          proxySessionId,
          initialStorage: {
            local: seed.local,
            session: seed.session,
          },
        };
        const result = await loadUrlViaProxy(targetUrl, effectiveSettings, mergedOpts);
        if (reqId !== requestIdRef.current) return;
        if (result.downloadUrl) {
          inFlightRef.current = false;
          setLoading(false);
          void triggerBrowserDownload({
            url: result.downloadUrl,
            filename: result.downloadFilename,
          });
          return;
        }
        setPageState(result);
        setAddressInput(result.finalUrl);
        try {
          const host = new URL(result.finalUrl).hostname.replace(/^www\./, '');
          onUpdateTabInfo(result.title || host || 'Proxy', result.finalUrl);
        } catch {
          onUpdateTabInfo(result.title || 'Proxy', result.finalUrl);
        }
        inFlightRef.current = false;
        if (result.srcDoc) {
          setLoading(false);
        }
      } catch (err) {
        if (reqId !== requestIdRef.current) return;
        inFlightRef.current = false;
        setLoading(false);
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load site');
      }
    },
    [getStorageSeedForUrl, onUpdateTabInfo, proxySessionId, proxySettings, triggerBrowserDownload],
  );

  const navigateTo = useCallback(
    (rawInput: string, reqOpts?: ProxyRequestOptions) => {
      const targetUrl = resolveInputToUrl(rawInput, proxySettings.searchEngine);
      if (reqOpts?.method !== 'POST' && isDownloadableProxyUrl(targetUrl)) {
        void triggerBrowserDownload({ url: targetUrl, ref: currentUrl });
        return;
      }
      setHistory((prev) => {
        const next = [...prev.slice(0, historyIndex + 1), targetUrl];
        setHistoryIndex(next.length - 1);
        return next;
      });
      setAddressInput(targetUrl);
      void performLoad(targetUrl, reqOpts);
    },
    [currentUrl, historyIndex, performLoad, proxySettings.searchEngine, triggerBrowserDownload],
  );

  useEffect(() => {
    if (initialUrl) {
      void performLoad(initialUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId]);

  useEffect(() => {
    if (!suspendWhenInactive || !currentUrl) return;
    if (!isActive && pageState) {
      const t = window.setTimeout(() => {
        if (iframeRef.current) {
          try {
            iframeRef.current.src = 'about:blank';
          } catch {
            // Ignore
          }
        }
        setPageState(null);
      }, 300);
      return () => window.clearTimeout(t);
    }
    if (isActive && !pageState && !loading && !errorMsg && !inFlightRef.current) {
      void performLoad(currentUrl);
    }
  }, [suspendWhenInactive, isActive, currentUrl, pageState, loading, errorMsg, performLoad]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const fromPopup = Boolean(
        popupIframeRef.current?.contentWindow &&
          event.source === popupIframeRef.current.contentWindow,
      );
      const fromMain = Boolean(
        iframeRef.current?.contentWindow &&
          event.source === iframeRef.current.contentWindow,
      );
      if (!fromPopup && !fromMain) {
        return;
      }
      const data = event.data as
        | {
            type?: string;
            url?: string;
            dataUrl?: string;
            ref?: string;
            filename?: string;
            title?: string;
            navigate?: boolean;
            method?: 'GET' | 'POST';
            formBody?: string;
            scope?: string;
            kind?: 'local' | 'session';
            op?: 'set' | 'remove' | 'clear';
            key?: string;
            value?: string;
            popupId?: string;
            payload?: unknown;
            origin?: string;
          }
        | undefined;
      if (!data) return;

      if (data.type === 'vesper-proxy-storage' && data.scope) {
        const storeRef =
          data.kind === 'local' ? localStorageMapRef.current : sessionStorageMapRef.current;
        const bucket = storeRef[data.scope] || (storeRef[data.scope] = {});
        if (data.op === 'set' && data.key) {
          bucket[data.key] = String(data.value ?? '');
        } else if (data.op === 'remove' && data.key) {
          delete bucket[data.key];
        } else if (data.op === 'clear') {
          storeRef[data.scope] = {};
        }
        if (data.kind === 'local') {
          try {
            window.localStorage.setItem(
              `vesper:proxy-ls:${data.scope}`,
              JSON.stringify(storeRef[data.scope]),
            );
          } catch {
            // Ignore localStorage quota/restriction errors
          }
        }
        return;
      }

      if (data.type === 'vesper-proxy-download') {
        void triggerBrowserDownload({
          url: data.url,
          dataUrl: data.dataUrl,
          ref: data.ref || currentUrl,
          filename: data.filename,
        });
        return;
      }

      if (data.type === 'vesper-proxy-popup' && data.url) {
        setPopupState((prev) => ({
          id: data.popupId || prev?.id || `vp_${Date.now()}`,
          url: data.url!,
          title: data.title || 'Popup Window',
          nonce: (prev?.nonce || 0) + 1,
        }));
        return;
      }

      if (data.type === 'vesper-proxy-popup-close') {
        setPopupState((prev) => {
          if (!prev) return null;
          if (data.popupId && prev.id !== data.popupId) return prev;
          try {
            iframeRef.current?.contentWindow?.postMessage(
              { type: 'vesper-proxy-popup-closed', popupId: prev.id },
              '*',
            );
          } catch {
            // Ignore postMessage error
          }
          return null;
        });
        return;
      }

      if (data.type === 'vesper-proxy-opener-msg') {
        try {
          iframeRef.current?.contentWindow?.postMessage(
            {
              type: 'vesper-proxy-deliver-opener-msg',
              payload: data.payload,
              origin: data.origin,
            },
            '*',
          );
        } catch {
          // Ignore postMessage error
        }
        return;
      }

      if (data.type === 'vesper-proxy-popup-msg') {
        try {
          popupIframeRef.current?.contentWindow?.postMessage(
            {
              type: 'vesper-proxy-deliver-popup-msg',
              payload: data.payload,
              origin: data.origin,
            },
            '*',
          );
        } catch {
          // Ignore postMessage error
        }
        return;
      }

      if (data.type === 'vesper-proxy-opener-nav' && data.url) {
        setPopupState(null);
        navigateTo(data.url);
        return;
      }

      if (data.type !== 'vesper-proxy-nav' || !data.url) return;

      if (fromPopup) {
        if (data.navigate) {
          setPopupState((prev) =>
            prev
              ? { ...prev, url: data.url!, title: data.title || prev.title, nonce: prev.nonce + 1 }
              : null,
          );
        } else {
          setPopupState((prev) =>
            prev ? { ...prev, url: data.url!, title: data.title || prev.title } : null,
          );
        }
        return;
      }

      if (data.navigate) {
        navigateTo(
          data.url,
          data.method === 'POST'
            ? { method: 'POST', body: data.formBody || '' }
            : undefined,
        );
      } else {
        setAddressInput(data.url);
        try {
          const host = new URL(data.url).hostname.replace(/^www\./, '');
          onUpdateTabInfo(data.title || host || 'Proxy', data.url);
        } catch {
          if (data.title) onUpdateTabInfo(data.title, data.url);
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [currentUrl, navigateTo, onUpdateTabInfo, triggerBrowserDownload]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleBack = () => {
    if (historyIndex <= 0) return;
    const nextIdx = historyIndex - 1;
    const url = history[nextIdx];
    setHistoryIndex(nextIdx);
    setAddressInput(url);
    void performLoad(url);
  };

  const handleForward = () => {
    if (historyIndex >= history.length - 1) return;
    const nextIdx = historyIndex + 1;
    const url = history[nextIdx];
    setHistoryIndex(nextIdx);
    setAddressInput(url);
    void performLoad(url);
  };

  const handleReload = () => {
    if (!currentUrl) return;
    void performLoad(currentUrl);
  };

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    if (document.fullscreenElement === containerRef.current) {
      await document.exitFullscreen().catch(() => {});
    } else {
      await containerRef.current.requestFullscreen().catch(() => {});
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!addressInput.trim()) return;
    navigateTo(addressInput);
  };

  return (
    <motion.div
      ref={containerRef}
      initial={false}
      animate={isActive ? { opacity: 1, y: 0 } : { opacity: 0, y: 6 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className={`${
        isActive ? 'flex' : 'hidden'
      } relative z-10 flex-col w-full px-3 sm:px-5 pb-20`}
      style={{ height: 'calc(100vh - 60px)' }}
    >
      <div className="flex flex-col flex-1 min-h-0 rounded-2xl border border-white/[0.12] bg-[rgb(var(--vesper-surface-rgb)/0.9)] backdrop-blur-xl shadow-2xl overflow-hidden">
        {/* Browser Navigation Bar */}
        <div className="flex items-center gap-2 px-3 py-2 border-b border-white/[0.08] bg-white/[0.03] shrink-0">
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleBack}
              disabled={historyIndex <= 0}
              aria-label="Back"
              title="Back"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-[#b4b0cd] hover:text-white hover:bg-white/[0.08] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleForward}
              disabled={historyIndex >= history.length - 1}
              aria-label="Forward"
              title="Forward"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-[#b4b0cd] hover:text-white hover:bg-white/[0.08] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleReload}
              disabled={!currentUrl}
              aria-label="Reload page"
              title="Reload"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-[#b4b0cd] hover:text-white hover:bg-white/[0.08] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <RotateCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="relative flex-1 min-w-0">
            <Lock
              className="w-3.5 h-3.5 text-[var(--vesper-accent)] opacity-80 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={addressInput}
              onChange={(e) => setAddressInput(e.target.value)}
              placeholder="Enter URL or search the web..."
              aria-label="Proxy address bar"
              className="w-full h-9 pl-9 pr-3 rounded-xl bg-white/[0.06] border border-white/[0.11] text-xs sm:text-sm text-white placeholder:text-[#8e8aad] focus:outline-none focus:border-[rgb(var(--vesper-glow-rgb)/0.5)] transition-colors"
            />
          </form>

          <div className="flex items-center gap-1.5 shrink-0">
            {pageState && (
              <span
                title={
                  pageState.wispEndpoint
                    ? `Epoxy TLS v${EPOXY_TLS_VERSION} via ${pageState.wispEndpoint}`
                    : pageState.fallbackReason
                      ? `Server HTTP Proxy (Epoxy fallback: ${pageState.fallbackReason})`
                      : 'Server HTTP Proxy'
                }
                className="hidden md:inline-flex items-center gap-1.5 text-[11px] font-medium text-[#b4b0cd] px-2"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--vesper-accent)]" aria-hidden="true" />
                {pageState.transport === 'epoxy-tls' ? 'Epoxy TLS' : 'Server Proxy'}
              </span>
            )}
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Proxy settings"
              title="Proxy settings"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-[#b4b0cd] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <Settings className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-[#b4b0cd] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Maximize2 className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                if (iframeRef.current) {
                  try {
                    iframeRef.current.src = 'about:blank';
                  } catch {
                    // Ignore
                  }
                }
                onCloseTab();
              }}
              aria-label="Close proxy tab"
              title="Close tab"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-[#b4b0cd] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Viewport Stage */}
        <div className="relative flex-1 min-h-0 bg-[var(--vesper-bg-deep)]">
          {!currentUrl ? (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
              className="h-full flex flex-col items-center justify-center px-6 text-center"
            >
              <div className="w-14 h-14 rounded-2xl bg-white/[0.06] border border-white/[0.12] flex items-center justify-center mb-4">
                <Globe className="w-6 h-6 text-[var(--vesper-accent)]" aria-hidden="true" />
              </div>
              <h2 className="font-display text-xl font-bold text-white tracking-tight">
                Vesper Web Proxy
              </h2>
              <p className="text-xs sm:text-sm text-[#9e9bb8] mt-1.5 max-w-md">
                Browse privately inside Vesper with MercuryWorkshop Epoxy TLS over Wisp and automatic server fallback.
              </p>

              <form onSubmit={handleSubmit} className="relative w-full max-w-md mt-6">
                <Search
                  className="w-4 h-4 text-[#9e9bb8] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={addressInput}
                  onChange={(e) => setAddressInput(e.target.value)}
                  placeholder="Search or enter https://..."
                  className="w-full h-11 pl-11 pr-24 rounded-full bg-white/[0.06] border border-white/[0.14] text-sm text-white placeholder:text-[#8e8aad] focus:outline-none focus:border-[rgb(var(--vesper-glow-rgb)/0.5)] transition-colors"
                />
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  type="submit"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 px-4 h-8 rounded-full bg-white/[0.14] hover:bg-white/[0.22] text-xs font-medium text-white transition-colors cursor-pointer"
                >
                  Open
                </motion.button>
              </form>

              <div className="flex flex-wrap items-center justify-center gap-2 mt-6 max-w-lg">
                {QUICK_BOOKMARKS.map((site) => (
                  <motion.button
                    key={site.url}
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => navigateTo(site.url)}
                    className="px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.1] text-xs font-medium text-[#d7d4eb] hover:text-white transition-colors cursor-pointer"
                  >
                    {site.label}
                  </motion.button>
                ))}
              </div>
            </motion.div>
          ) : errorMsg ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="h-full flex flex-col items-center justify-center px-6 text-center"
            >
              <p className="text-sm font-medium text-rose-200 max-w-md">
                {errorMsg}
              </p>
              <div className="flex items-center gap-3 mt-4">
                <button
                  type="button"
                  onClick={handleReload}
                  className="px-4 py-2 rounded-xl bg-white/[0.12] hover:bg-white/[0.2] border border-white/[0.16] text-xs font-medium text-white transition-colors cursor-pointer"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] text-xs font-medium text-[#cbc7e3] hover:text-white transition-colors cursor-pointer"
                >
                  Proxy Settings
                </button>
              </div>
            </motion.div>
          ) : pageState && (pageState.srcDoc || pageState.iframeSrc) ? (
            <iframe
              key={`${pageState.srcDoc ? 'doc' : 'src'}:${pageState.finalUrl}`}
              ref={iframeRef}
              name={
                pageState.iframeSrc
                  ? `__VESPER_STORAGE__:${JSON.stringify(getStorageSeedForUrl(pageState.finalUrl))}`
                  : undefined
              }
              title={`Proxy: ${currentUrl}`}
              src={pageState.srcDoc ? undefined : pageState.iframeSrc}
              srcDoc={pageState.srcDoc}
              sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads"
              onLoad={() => setLoading(false)}
              className="w-full h-full border-0 bg-white"
            />
          ) : null}

          {/* Floating In-App Popup Window (preserves opener state & shares proxy session cookies) */}
          <AnimatePresence>
            {popupState && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                className="absolute inset-0 z-30 flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-sm"
              >
                <motion.div
                  initial={{ opacity: 0, scale: 0.96, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96, y: 8 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="w-full max-w-[560px] h-[min(86%,660px)] rounded-2xl border border-white/[0.16] bg-[rgb(var(--vesper-surface-rgb)/0.98)] shadow-2xl flex flex-col overflow-hidden"
                >
                  <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/[0.1] bg-black/25 shrink-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <Lock className="w-3.5 h-3.5 text-[var(--vesper-accent)] shrink-0" aria-hidden="true" />
                      <span className="text-xs text-white/90 font-medium truncate">
                        {popupState.url}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setPopupState((p) => (p ? { ...p, nonce: p.nonce + 1 } : null))
                        }
                        title="Reload popup"
                        aria-label="Reload popup"
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-[#b4b0cd] hover:text-white hover:bg-white/[0.1] cursor-pointer"
                      >
                        <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const target = popupState.url;
                          setPopupState(null);
                          navigateTo(target);
                        }}
                        title="Open inside main proxy tab"
                        className="px-2 h-7 rounded-lg text-[11px] font-medium text-[#cbc7e3] hover:text-white hover:bg-white/[0.1] cursor-pointer whitespace-nowrap"
                      >
                        Move to tab
                      </button>
                      {/^https?:\/\//i.test(popupState.url) && (
                        <a
                          href={popupState.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Open directly in browser (for Google/Apple sign-in)"
                          aria-label="Open directly in browser"
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-[#b4b0cd] hover:text-white hover:bg-white/[0.1]"
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const pid = popupState.id;
                          setPopupState(null);
                          try {
                            iframeRef.current?.contentWindow?.postMessage(
                              { type: 'vesper-proxy-popup-closed', popupId: pid },
                              '*',
                            );
                          } catch {
                            // Ignore postMessage error
                          }
                        }}
                        title="Close popup"
                        aria-label="Close popup"
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-[#b4b0cd] hover:text-white hover:bg-rose-500/20 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <iframe
                    key={`popup:${popupState.id}:${popupState.nonce}`}
                    ref={popupIframeRef}
                    name={`__VESPER_POPUP__:${popupState.id}|__VESPER_STORAGE__:${JSON.stringify(getStorageSeedForUrl(popupState.url))}`}
                    title={popupState.title || 'Proxy Popup'}
                    src={`/api/proxy?url=${encodeURIComponent(popupState.url)}&ps=${encodeURIComponent(proxySessionId)}${
                      getCachedProxyToken()
                        ? `&pt=${encodeURIComponent(getCachedProxyToken())}`
                        : ''
                    }`}
                    sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads"
                    className="w-full flex-1 border-0 bg-white"
                  />
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {downloadBanner && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                transition={{ duration: 0.18 }}
                className="absolute bottom-4 right-4 z-30 flex items-center gap-2 rounded-xl border border-white/[0.16] bg-[rgb(var(--vesper-surface-rgb)/0.95)] backdrop-blur-md px-3.5 py-2 text-xs font-medium text-white shadow-xl"
              >
                <Download className="w-3.5 h-3.5 text-[var(--vesper-accent)] shrink-0" aria-hidden="true" />
                <span className="max-w-[260px] truncate">{downloadBanner}</span>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {loading && currentUrl && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.22 }}
                className="absolute inset-0 z-20 flex flex-col items-center justify-center"
                style={{
                  background:
                    'radial-gradient(circle at 55% 35%, var(--vesper-bg-top) 0%, var(--vesper-bg-mid) 55%, var(--vesper-bg-deep) 100%)',
                }}
              >
                <div className="w-12 h-12 rounded-2xl bg-white/[0.07] border border-white/[0.14] flex items-center justify-center mb-4">
                  <Globe className="w-5 h-5 text-[var(--vesper-accent)] animate-pulse" aria-hidden="true" />
                </div>
                <p className="text-sm font-semibold text-white">
                  Connecting through proxy...
                </p>
                <p className="text-xs text-[#9e9bb8] mt-1 max-w-xs truncate px-4">
                  {currentUrl}
                </p>
                <div className="mt-4 w-44 h-[3px] rounded-full bg-white/[0.1] overflow-hidden">
                  <div
                    className="h-full w-1/2 rounded-full"
                    style={{
                      background:
                        'linear-gradient(90deg, transparent, var(--vesper-accent), rgba(255,255,255,0.85), var(--vesper-accent), transparent)',
                      animation: 'vesper-proxy-bar 1.1s cubic-bezier(0.4, 0, 0.2, 1) infinite',
                    }}
                  />
                </div>
                {slowLoad && (
                  <button
                    type="button"
                    onClick={() => void performLoad(currentUrl, undefined, true)}
                    className="mt-5 px-4 py-1.5 rounded-full bg-white/[0.1] hover:bg-white/[0.18] border border-white/[0.16] text-xs font-medium text-white transition-colors cursor-pointer"
                  >
                    Switch to Direct Server Proxy
                  </button>
                )}
                <style>{`
                  @keyframes vesper-proxy-bar {
                    0% { transform: translateX(-100%); }
                    100% { transform: translateX(220%); }
                  }
                `}</style>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </motion.div>
  );
}
