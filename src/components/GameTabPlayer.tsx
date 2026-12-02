import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  ExternalLink,
  Gamepad2,
  Maximize2,
  Pin,
  RotateCw,
  Save,
  Star,
  X,
} from 'lucide-react';
import type { GameItem } from '../types/game';

interface GameTabPlayerProps {
  game: GameItem;
  isActive: boolean;
  isResident?: boolean;
  restoredFromSession?: boolean;
  lowEnd?: boolean;
  isFavorite: boolean;
  isPinned: boolean;
  onToggleFavorite: (slug: string) => void;
  onTogglePin: (slug: string) => void;
  onCloseTab: () => void;
}

export function GameTabPlayer({
  game,
  isActive,
  isResident = true,
  restoredFromSession = false,
  lowEnd = false,
  isFavorite,
  isPinned,
  onToggleFavorite,
  onTogglePin,
  onCloseTab,
}: GameTabPlayerProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [loading, setLoading] = useState(true);
  const [showBypass, setShowBypass] = useState(false);
  const [imgErr, setImgErr] = useState(false);
  const [saveFlushed, setSaveFlushed] = useState(false);
  const [iframeMounted, setIframeMounted] = useState(true);
  const [resumedSession, setResumedSession] = useState(() => restoredFromSession);
  const [loadProgress, setLoadProgress] = useState(12);
  const [dismissedHeavyTip, setDismissedHeavyTip] = useState(false);

  const isHeavyWebglGame =
    game.slug.includes('brotato') ||
    game.slug.includes('hollow-knight') ||
    game.slug.includes('ultrakill') ||
    game.slug.includes('fnaf') ||
    game.slug.includes('balatro');

  useEffect(() => {
    if (!iframeMounted) return;
    setLoading(true);
    setShowBypass(false);
    setImgErr(false);
    setLoadProgress(12);
    const progressTimer = window.setInterval(() => {
      if (document.hidden) return;
      setLoadProgress((prev) => {
        if (prev >= 92) return prev;
        const step = prev < 45 ? 11 : prev < 75 ? 6 : 2;
        return Math.min(92, prev + step);
      });
    }, 180);
    const bypassTimer = window.setTimeout(() => setShowBypass(true), 3200);
    const maxTimer = window.setTimeout(() => setLoading(false), 7000);
    return () => {
      window.clearInterval(progressTimer);
      window.clearTimeout(bypassTimer);
      window.clearTimeout(maxTimer);
    };
  }, [game.slug, reloadNonce, iframeMounted]);

  // Suspend background WebGL/WASM iframe when evicted from resident pool to prevent OOM crashes
  useEffect(() => {
    if (game.isExternal) return;
    if (!isResident && iframeMounted) {
      try {
        iframeRef.current?.contentWindow?.postMessage(
          { type: 'vesper-flush-save' },
          window.location.origin,
        );
      } catch {
        // Ignore cross-frame timing
      }
      const disposeTimer = window.setTimeout(() => {
        if (iframeRef.current) {
          try {
            iframeRef.current.src = 'about:blank';
          } catch {
            // Ignore
          }
        }
        setIframeMounted(false);
      }, 280);
      return () => window.clearTimeout(disposeTimer);
    }
    if (isResident && isActive && !iframeMounted) {
      setResumedSession(true);
      setIframeMounted(true);
    }
  }, [isResident, isActive, iframeMounted, game.isExternal]);

  useEffect(() => {
    if (isActive && !loading && iframeMounted) {
      iframeRef.current?.focus();
    } else if (!isActive && !loading && iframeMounted && !game.isExternal) {
      try {
        iframeRef.current?.contentWindow?.postMessage(
          { type: 'vesper-flush-save' },
          window.location.origin,
        );
      } catch {
        // Ignore cross-frame timing
      }
    }
  }, [isActive, loading, iframeMounted, game.isExternal]);

  // Flush game save immediately when the browser tab goes hidden, frozen, or unloaded
  useEffect(() => {
    if (game.isExternal || !iframeMounted) return;
    const flushToGameFrame = () => {
      try {
        iframeRef.current?.contentWindow?.postMessage(
          { type: 'vesper-flush-save', source: 'lifecycle' },
          window.location.origin,
        );
      } catch {
        // Ignore cross-frame timing issues
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushToGameFrame();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('freeze', flushToGameFrame);
    window.addEventListener('pagehide', flushToGameFrame);
    window.addEventListener('beforeunload', flushToGameFrame);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('freeze', flushToGameFrame);
      window.removeEventListener('pagehide', flushToGameFrame);
      window.removeEventListener('beforeunload', flushToGameFrame);
    };
  }, [game.isExternal, iframeMounted]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;
      const data = event.data as { type?: string; source?: string } | undefined;
      if (data?.type === 'vesper-save-flushed' && data.source === 'manual') {
        setSaveFlushed(true);
        window.setTimeout(() => setSaveFlushed(false), 2000);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const triggerFlushSave = () => {
    try {
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'vesper-flush-save' },
        window.location.origin,
      );
      setSaveFlushed(true);
      window.setTimeout(() => setSaveFlushed(false), 1800);
    } catch {
      // Ignore cross-frame timing issues
    }
  };

  const handleFullscreen = () => {
    const el = iframeRef.current;
    if (el && el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    }
  };

  const handleReload = () => {
    triggerFlushSave();
    setLoading(true);
    setShowBypass(false);
    window.setTimeout(() => {
      setReloadNonce((n) => n + 1);
    }, 150);
  };

  const handleClose = () => {
    if (!game.isExternal && iframeMounted) {
      try {
        iframeRef.current?.contentWindow?.postMessage(
          { type: 'vesper-flush-save' },
          window.location.origin,
        );
      } catch {
        // Ignore
      }
    }
    window.setTimeout(() => {
      if (iframeRef.current) {
        try {
          iframeRef.current.src = 'about:blank';
        } catch {
          // Ignore
        }
      }
      onCloseTab();
    }, 100);
  };

  return (
    <motion.div
      initial={false}
      animate={isActive ? { opacity: 1, y: 0 } : { opacity: 0, y: 6 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className={`relative z-10 mx-auto max-w-[1340px] px-3 sm:px-6 pt-1 pb-24 flex-col h-[calc(100vh-56px)] ${
        isActive ? 'flex' : 'hidden'
      }`}
    >
      {/* Compact Game Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 sm:px-4 py-2 mb-2.5 rounded-2xl border border-white/[0.11] bg-[rgb(var(--vesper-surface-rgb)/0.84)] backdrop-blur-2xl shadow-lg">
        <div className="flex items-center gap-3 min-w-0">
          {game.image && !imgErr ? (
            <img
              src={game.image}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setImgErr(true)}
              className="w-8 h-8 rounded-lg object-cover bg-white/[0.06] shrink-0 ring-1 ring-white/10"
            />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-white/[0.08] flex items-center justify-center shrink-0">
              <Gamepad2 className="w-4 h-4 text-[var(--vesper-accent)]" aria-hidden="true" />
            </div>
          )}
          <div className="min-w-0">
            <h1 className="font-display text-sm sm:text-base font-semibold text-white truncate">
              {game.name}
            </h1>
            <p className="text-[11px] text-[#9e9bb8] truncate">
              By {game.author} <span aria-hidden="true">·</span> {game.category}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!game.isExternal && (
            <button
              type="button"
              onClick={triggerFlushSave}
              title="Flush in-game progress to browser storage"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                saveFlushed
                  ? 'bg-emerald-400/15 border-emerald-300/35 text-emerald-200'
                  : 'bg-white/[0.05] border-white/[0.1] text-[#cbc7e3] hover:text-white hover:bg-white/[0.1]'
              }`}
            >
              {saveFlushed ? (
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{saveFlushed ? 'Saved' : 'Save'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onToggleFavorite(game.slug)}
            aria-pressed={isFavorite}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isFavorite
                ? 'bg-amber-400/15 border-amber-300/35 text-amber-200'
                : 'bg-white/[0.05] border-white/[0.1] text-[#cbc7e3] hover:text-white hover:bg-white/[0.1]'
            }`}
          >
            <Star
              className={`w-3.5 h-3.5 ${isFavorite ? 'fill-amber-300 text-amber-300' : ''}`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">{isFavorite ? 'Favorited' : 'Favorite'}</span>
          </button>

          <button
            type="button"
            onClick={() => onTogglePin(game.slug)}
            aria-pressed={isPinned}
            className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isPinned
                ? 'bg-[rgb(var(--vesper-glow-rgb)/0.22)] border-[rgb(var(--vesper-glow-rgb)/0.4)] text-white'
                : 'bg-white/[0.05] border-white/[0.1] text-[#cbc7e3] hover:text-white hover:bg-white/[0.1]'
            }`}
          >
            <Pin className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isPinned ? 'Pinned' : 'Pin'}</span>
          </button>

          {!game.isExternal && (
            <>
              <button
                type="button"
                onClick={handleReload}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-white/[0.05] border border-white/[0.1] text-[#cbc7e3] hover:text-white hover:bg-white/[0.1] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Reload</span>
              </button>

              <button
                type="button"
                onClick={handleFullscreen}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium bg-white/[0.15] border border-white/[0.22] text-white hover:bg-white/[0.24] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Fullscreen</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close game tab"
            className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-white/[0.05] border border-white/[0.1] text-[#cbc7e3] hover:text-white hover:bg-white/[0.12] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {lowEnd && isHeavyWebglGame && !dismissedHeavyTip && !game.isExternal && (
        <div className="mb-2 flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl border border-amber-300/25 bg-amber-500/10 text-xs text-amber-100">
          <span>
            Large 100 MB+ WebGL games can hit iPad/tablet Safari memory limits. Keep extra browser tabs closed for best stability.
          </span>
          <button
            type="button"
            onClick={() => setDismissedHeavyTip(true)}
            aria-label="Dismiss tip"
            className="text-amber-200/80 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Play Viewport */}
      <div className="relative flex-1 min-h-[380px] rounded-2xl overflow-hidden border border-white/[0.12] bg-black shadow-2xl">
        {game.isExternal ? (
          <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-[var(--vesper-bg-mid)]">
            <h2 className="font-display text-2xl font-bold text-white mb-2">
              {game.name}
            </h2>
            <p className="text-sm text-[#a5a1c0] max-w-md mb-6">
              This title opens in its own dedicated browser tab. Click below to launch it.
            </p>
            {game.externalUrl && (
              <a
                href={game.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-medium bg-white/[0.16] hover:bg-white/[0.24] border border-white/[0.2] text-white transition-colors"
              >
                <span>Open Game</span>
                <ExternalLink className="w-4 h-4" aria-hidden="true" />
              </a>
            )}
          </div>
        ) : (
          <>
            <AnimatePresence>
              {loading && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.25 }}
                  className="absolute inset-0 z-10 flex flex-col items-center justify-center p-6 text-center overflow-hidden"
                  style={{
                    background:
                      'radial-gradient(circle at 55% 35%, var(--vesper-bg-top) 0%, var(--vesper-bg-mid) 55%, var(--vesper-bg-deep) 100%)',
                  }}
                >
                  {!lowEnd && game.image && !imgErr && (
                    <img
                      src={game.image}
                      alt=""
                      aria-hidden="true"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-22 blur-3xl scale-110 vesper-heavy-blur"
                    />
                  )}

                  <motion.div
                    initial={{ opacity: 0, scale: 0.94, y: 8 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                    className="relative w-full max-w-[340px] rounded-2xl border border-white/[0.14] bg-[rgb(var(--vesper-surface-rgb)/0.92)] backdrop-blur-2xl p-6 shadow-2xl flex flex-col items-center"
                  >
                    <div className="w-28 h-28 rounded-2xl overflow-hidden bg-white/[0.08] border border-white/[0.18] mb-4 flex items-center justify-center shadow-xl">
                      {game.image && !imgErr ? (
                        <img
                          src={game.image}
                          alt={`${game.name} cover`}
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onError={() => setImgErr(true)}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Gamepad2 className="w-10 h-10 text-[var(--vesper-accent)]" aria-hidden="true" />
                      )}
                    </div>
                    <p className="font-display text-lg font-semibold text-white mb-0.5 truncate max-w-full">
                      {game.name}
                    </p>
                    <p className="text-xs text-[#a5a1c0] mb-4">
                      {game.author} <span aria-hidden="true">·</span>{' '}
                      {resumedSession ? 'Restoring saved progress...' : 'Loading game...'}
                    </p>
                    <div className="w-full space-y-2">
                      <div
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={loadProgress}
                        aria-label={`Loading ${game.name}`}
                        className="w-full h-2 rounded-full bg-white/[0.13] border border-white/[0.08] overflow-hidden"
                      >
                        <div
                          className="h-full rounded-full transition-[width] duration-200 ease-out"
                          style={{
                            width: `${loadProgress}%`,
                            background:
                              'linear-gradient(90deg, var(--vesper-accent), rgba(255,255,255,0.92))',
                            boxShadow: '0 0 12px rgb(var(--vesper-glow-rgb) / 0.55)',
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-[#9e9bb8] tabular-nums">
                        <span>{loadProgress}%</span>
                        <span>{loadProgress >= 92 ? 'Starting engine...' : 'Preparing game...'}</span>
                      </div>
                    </div>
                    {showBypass && (
                      <button
                        type="button"
                        onClick={() => setLoading(false)}
                        className="mt-4 px-4 py-1.5 rounded-full text-xs font-medium text-[#cbc7e3] hover:text-white bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.12] cursor-pointer"
                      >
                        Show Game
                      </button>
                    )}
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
            {iframeMounted && (
              <iframe
                key={`${game.slug}-${reloadNonce}`}
                ref={iframeRef}
                src={game.playUrl}
                title={game.name}
                allow="fullscreen; autoplay; gamepad; clipboard-read; clipboard-write"
                allowFullScreen
                onLoad={() => {
                  setLoadProgress(100);
                  setLoading(false);
                  if (isActive) iframeRef.current?.focus();
                }}
                className="w-full h-full border-0 bg-black"
              />
            )}
          </>
        )}
      </div>
    </motion.div>
  );
}
