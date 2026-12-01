import React, { useState } from 'react';
import { motion } from 'motion/react';

interface WelcomeModalProps {
  onComplete: (name: string) => void;
  onSkip: () => void;
}

export function WelcomeModal({ onComplete, onSkip }: WelcomeModalProps) {
  const [name, setName] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed) {
      onComplete(trimmed);
    } else {
      onSkip();
    }
  };

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-heading"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.22 }}
      className="fixed inset-0 z-40 flex items-center justify-center px-4 bg-[var(--vesper-bg-deep)]/65 backdrop-blur-sm"
    >
      <motion.form
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 8 }}
        transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
        onSubmit={handleSubmit}
        className="w-full max-w-[400px] rounded-2xl border border-white/[0.12] bg-[rgb(var(--vesper-surface-rgb)/0.9)] backdrop-blur-2xl p-6 shadow-2xl"
      >
        <h2
          id="welcome-heading"
          className="font-display text-lg font-semibold text-white tracking-tight mb-1"
        >
          Welcome to Vesper
        </h2>
        <p className="text-sm text-[#a8a4c2] mb-5">
          Let&apos;s set things up. What should we call you?
        </p>

        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your name"
          autoFocus
          maxLength={32}
          aria-label="Your name"
          className="w-full h-11 px-3.5 rounded-xl bg-white/[0.05] border border-[rgb(var(--vesper-glow-rgb)/0.45)] text-sm text-white placeholder:text-[#8480a1] focus:outline-none focus:border-[var(--vesper-accent)] focus:ring-2 focus:ring-[rgb(var(--vesper-glow-rgb)/0.2)] transition-colors"
        />

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onSkip}
            className="px-4 py-2 rounded-lg text-sm font-medium text-[#cbc7e3] hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            Skip
          </button>
          <motion.button
            whileTap={{ scale: 0.96 }}
            type="submit"
            className="px-4 py-2 rounded-lg text-sm font-medium text-white bg-white/[0.12] hover:bg-white/[0.2] border border-white/[0.1] transition-colors cursor-pointer"
          >
            Continue
          </motion.button>
        </div>
      </motion.form>
    </motion.div>
  );
}
