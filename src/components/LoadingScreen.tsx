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
          exit={{ opacity: 0, scale: 1.02 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center"
          style={{
            background:
              'radial-gradient(ellipse 80% 70% at 56% 38%, #2e2845 0%, #1a1729 52%, #100e19 100%)',
          }}
        >
          <motion.div
            aria-hidden="true"
            animate={{ opacity: [0.45, 0.7, 0.45] }}
            transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(118deg, transparent 22%, rgba(188, 174, 232, 0.14) 38%, transparent 52%, rgba(188, 174, 232, 0.12) 66%, transparent 80%)',
              filter: 'blur(36px)',
            }}
          />

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="relative flex flex-col items-center"
          >
            <span className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-white/50 select-none">
              vesper
            </span>

            <div className="mt-6 w-36 h-[3px] rounded-full bg-white/[0.1] overflow-hidden">
              <motion.div
                className="h-full w-1/2 rounded-full bg-violet-200/65"
                animate={{ x: ['-100%', '220%'] }}
                transition={{ duration: 1.15, repeat: Infinity, ease: [0.4, 0, 0.2, 1] }}
              />
            </div>

            <p className="mt-3 text-xs text-[#9e9bb8] tracking-wide">{statusText}</p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
