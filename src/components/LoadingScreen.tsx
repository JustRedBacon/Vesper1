import React from 'react';
import { AnimatePresence, motion } from 'motion/react';

interface LoadingScreenProps {
  visible: boolean;
  statusText?: string;
}

export function LoadingScreen({
  visible,
  statusText = 'Loading games...',
}: LoadingScreenProps) {
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="vesper-loading-screen"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.015 }}
          transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden"
          style={{
            background:
              'radial-gradient(ellipse 84% 72% at 54% 38%, #2a2442 0%, #191628 54%, #0f0d18 100%)',
          }}
        >
          {/* Subtle diagonal volumetric sheen */}
          <motion.div
            aria-hidden="true"
            animate={{ opacity: [0.35, 0.6, 0.35], x: [-16, 16, -16] }}
            transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
            className="pointer-events-none absolute -inset-24"
            style={{
              background:
                'linear-gradient(120deg, transparent 24%, rgba(206, 194, 246, 0.12) 39%, transparent 52%, rgba(190, 178, 238, 0.1) 66%, transparent 80%)',
              filter: 'blur(42px)',
            }}
          />

          {/* Subtle ambient radial halo behind wordmark */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute w-[420px] h-[220px] rounded-full opacity-35 blur-3xl"
            style={{
              background: 'radial-gradient(circle, rgba(167,139,250,0.22), transparent 70%)',
            }}
          />

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
            className="relative flex flex-col items-center px-6 text-center"
          >
            <span className="font-display text-5xl sm:text-6xl font-bold tracking-[-0.04em] bg-gradient-to-b from-white/95 via-white/80 to-violet-200/55 bg-clip-text text-transparent select-none">
              vesper
            </span>

            <div className="mt-7 w-40 h-[3px] rounded-full bg-white/[0.09] overflow-hidden">
              <motion.div
                className="h-full w-1/2 rounded-full bg-gradient-to-r from-violet-300/40 via-violet-100/85 to-violet-300/40"
                animate={{ x: ['-110%', '220%'] }}
                transition={{ duration: 1.15, repeat: Infinity, ease: [0.4, 0, 0.2, 1] }}
              />
            </div>

            <motion.p
              key={statusText}
              initial={{ opacity: 0, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className="mt-3.5 text-xs font-medium text-[#b1add0] tracking-wide"
            >
              {statusText}
            </motion.p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
