import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Sparkles, X } from 'lucide-react';
import { VESPER_CURRENT_VERSION, VESPER_UPDATE_LOGS } from '../lib/updateLogs';

interface UpdateLogsModalProps {
  open: boolean;
  onClose: () => void;
}

export function UpdateLogsModal({ open, onClose }: UpdateLogsModalProps) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Vesper V2 Update Logs"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-[#0b0a14]/75 backdrop-blur-md"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-xl max-h-[82vh] flex flex-col rounded-2xl border border-white/[0.14] bg-[rgb(var(--vesper-surface-rgb)/0.97)] backdrop-blur-2xl shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-white/[0.08]">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[rgb(var(--vesper-glow-rgb)/0.16)] border border-[rgb(var(--vesper-glow-rgb)/0.3)] flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4 text-[var(--vesper-accent)]" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="font-display text-lg font-bold text-white tracking-tight">
                    Update Logs
                  </h2>
                  <p className="text-xs text-[#9e9bb8]">
                    Release history · Current build {VESPER_CURRENT_VERSION}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close update logs"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#9e9bb8] hover:text-white hover:bg-white/[0.08] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
              {VESPER_UPDATE_LOGS.map((release, idx) => (
                <section
                  key={release.version}
                  className={idx > 0 ? 'pt-6 border-t border-white/[0.08]' : ''}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1.5">
                    <h3 className="font-display text-base font-bold text-white">
                      {release.version}
                    </h3>
                    <span className="text-xs text-[#9e9bb8] tabular-nums">
                      {release.date}
                    </span>
                  </div>
                  <p className="text-xs font-medium text-[var(--vesper-accent)] mb-3">
                    {release.headline}
                  </p>
                  <ul className="space-y-2">
                    {release.highlights.map((item) => (
                      <li
                        key={item}
                        className="flex items-start gap-2.5 text-xs sm:text-sm text-[#d4d0ea] leading-relaxed"
                      >
                        <span
                          aria-hidden="true"
                          className="w-1.5 h-1.5 rounded-full bg-[var(--vesper-accent)] mt-2 shrink-0"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>

            <div className="px-6 py-3.5 border-t border-white/[0.08] bg-white/[0.02] flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 rounded-xl bg-white/[0.14] hover:bg-white/[0.22] text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
