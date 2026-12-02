import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CharacterEmblem } from './CharacterThemeLayer';
import {
  isCharacterPalette,
  PALETTE_CONFIGS,
  type BackdropPalette,
} from '../types/preferences';

export type SplashPhase = 'loading' | 'zooming' | 'done';

interface LoadingScreenProps {
  visible: boolean;
  phase?: SplashPhase;
  progress?: number;
  palette?: BackdropPalette;
  statusText?: string;
  lowEnd?: boolean;
}

export function LoadingScreen({
  visible,
  phase = 'loading',
  progress = 0,
  palette = 'vesper',
  statusText = 'Loading game library...',
  lowEnd = false,
}: LoadingScreenProps) {
  const pal = PALETTE_CONFIGS[palette] || PALETTE_CONFIGS.vesper;
  const [glowR, glowG, glowB] = pal.glowRgb;
  const [dotR, dotG, dotB] = pal.dotRgb;
  const isZooming = phase === 'zooming';

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="vesper-loading-screen"
          initial={{ opacity: 1, scale: 1 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 1.06 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden"
          style={{
            background: `radial-gradient(ellipse 84% 72% at 54% 38%, ${pal.stops[0]} 0%, ${pal.stops[1]} 54%, ${pal.stops[2]} 100%)`,
          }}
        >
          {!lowEnd && (
            <>
              {/* Subtle diagonal volumetric sheen matching selected theme */}
              <motion.div
                aria-hidden="true"
                animate={{ opacity: [0.35, 0.6, 0.35], x: [-16, 16, -16] }}
                transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
                className="pointer-events-none absolute -inset-24 vesper-heavy-blur"
                style={{
                  background: `linear-gradient(120deg, transparent 24%, rgba(${dotR}, ${dotG}, ${dotB}, 0.12) 39%, transparent 52%, rgba(${glowR}, ${glowG}, ${glowB}, 0.1) 66%, transparent 80%)`,
                  filter: 'blur(42px)',
                }}
              />

              {/* Subtle ambient radial halo behind wordmark */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute w-[420px] h-[220px] rounded-full opacity-35 blur-3xl vesper-heavy-blur"
                style={{
                  background: `radial-gradient(circle, rgba(${glowR}, ${glowG}, ${glowB}, 0.24), transparent 70%)`,
                }}
              />
            </>
          )}

          {/* Compositor-only halo swell during zoomed-in Vesper finish */}
          <motion.div
            aria-hidden="true"
            initial={false}
            animate={
              isZooming
                ? { opacity: 0.55, scale: 1.45 }
                : { opacity: 0.18, scale: 0.9 }
            }
            transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-none absolute w-72 h-72 rounded-full"
            style={{
              background: `radial-gradient(circle, rgba(${glowR}, ${glowG}, ${glowB}, 0.38) 0%, rgba(${glowR}, ${glowG}, ${glowB}, 0.08) 45%, transparent 72%)`,
            }}
          />

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
            className="relative flex flex-col items-center px-6 text-center"
          >
            {/* Vesper lockup: zooms in cleanly once loading completes */}
            <motion.div
              initial={false}
              animate={
                isZooming
                  ? { scale: 1.38, y: 14 }
                  : { scale: 1, y: 0 }
              }
              transition={{ duration: 0.62, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col items-center will-change-transform"
            >
              {isCharacterPalette(palette) && (
                <div className="mb-3">
                  <CharacterEmblem palette={palette} size={64} />
                </div>
              )}
              <div className="flex items-baseline gap-2 select-none">
                <span className="font-display text-5xl sm:text-6xl font-bold tracking-[-0.04em] bg-gradient-to-b from-white/95 via-white/85 to-white/55 bg-clip-text text-transparent">
                  vesper
                </span>
                <span
                  className="font-display text-sm sm:text-base font-bold tracking-[0.06em] uppercase"
                  style={{ color: pal.swatch }}
                >
                  v2
                </span>
              </div>
            </motion.div>

            {/* Progress bar & status gently fade away as Vesper zooms in */}
            <motion.div
              initial={false}
              animate={
                isZooming
                  ? { opacity: 0, y: 8 }
                  : { opacity: 1, y: 0 }
              }
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col items-center"
            >
              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progress)}
                aria-label="Loading Vesper"
                className="mt-7 w-48 h-1.5 rounded-full bg-white/[0.12] border border-white/[0.08] overflow-hidden"
              >
                <div
                  className="h-full rounded-full transition-[width] duration-200 ease-out"
                  style={{
                    width: `${Math.min(100, Math.max(0, progress))}%`,
                    background: `linear-gradient(90deg, rgba(${glowR}, ${glowG}, ${glowB}, 0.9), rgba(${dotR}, ${dotG}, ${dotB}, 0.98))`,
                    boxShadow: `0 0 12px rgba(${glowR}, ${glowG}, ${glowB}, 0.55)`,
                  }}
                />
              </div>

              <motion.p
                key={statusText}
                initial={{ opacity: 0, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2 }}
                className="mt-3 text-xs font-medium text-[#b8b4d4] tracking-wide"
              >
                {statusText}
              </motion.p>
            </motion.div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
