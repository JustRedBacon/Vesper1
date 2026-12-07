import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ArrowRight, Check, Sparkles } from 'lucide-react';
import {
  DEFAULT_BACKGROUND_SETTINGS,
  PALETTE_CONFIGS,
  THEME_PRESETS,
  type BackgroundSettings,
} from '../types/preferences';

interface WelcomeModalProps {
  currentSettings?: BackgroundSettings;
  onSelectPreset?: (settings: BackgroundSettings) => void;
  onComplete: (name: string) => void;
  onSkip: () => void;
}

const TOTAL_STEPS = 3;

export function WelcomeModal({
  currentSettings = DEFAULT_BACKGROUND_SETTINGS,
  onSelectPreset,
  onComplete,
  onSkip,
}: WelcomeModalProps) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [selectedPresetId, setSelectedPresetId] = useState<string>(() => {
    const match = THEME_PRESETS.find(
      (p) =>
        p.settings.palette === currentSettings.palette &&
        p.settings.style === currentSettings.style,
    );
    return match?.id || THEME_PRESETS[0].id;
  });

  const handlePickPreset = (presetId: string) => {
    setSelectedPresetId(presetId);
    const preset = THEME_PRESETS.find((p) => p.id === presetId);
    if (preset && onSelectPreset) {
      onSelectPreset({ ...preset.settings });
    }
  };

  const handleFinish = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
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
      className="fixed inset-0 z-40 flex items-center justify-center px-4 bg-[var(--vesper-bg-deep)]/70 backdrop-blur-md"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 8 }}
        transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-[460px] rounded-2xl border border-white/[0.12] bg-[rgb(var(--vesper-surface-rgb)/0.92)] backdrop-blur-2xl p-6 shadow-2xl overflow-hidden"
      >
        {/* Top Step Bar */}
        <div className="flex items-center justify-between gap-4 mb-5">
          <div className="flex items-center gap-1.5 flex-1" aria-label={`Step ${step + 1} of ${TOTAL_STEPS}`}>
            {Array.from({ length: TOTAL_STEPS }).map((_, idx) => (
              <div
                key={idx}
                className={`h-1 rounded-full transition-all duration-200 ${
                  idx <= step
                    ? 'flex-1 bg-[var(--vesper-accent)]'
                    : 'flex-1 bg-white/[0.12]'
                }`}
              />
            ))}
          </div>
          <span className="text-[11px] font-medium text-[#9e9bb8] tabular-nums shrink-0">
            {step + 1} / {TOTAL_STEPS}
          </span>
        </div>

        <AnimatePresence mode="wait">
          {step === 0 && (
            <motion.div
              key="step-welcome"
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -12 }}
              transition={{ duration: 0.18 }}
            >
              <div className="w-10 h-10 rounded-xl bg-[rgb(var(--vesper-glow-rgb)/0.16)] border border-[rgb(var(--vesper-glow-rgb)/0.35)] flex items-center justify-center mb-4">
                <Sparkles className="w-5 h-5 text-[var(--vesper-accent)]" aria-hidden="true" />
              </div>
              <h2
                id="welcome-heading"
                className="font-display text-xl font-bold text-white tracking-tight mb-1.5"
              >
                Welcome to Vesper 3.0
              </h2>
              <p className="text-sm text-[#a8a4c2] leading-relaxed mb-5">
                Over a thousand deduplicated games across 55GMS, gn-math, Seraph, and TGLSC, a dedicated Modded section, built-in Epoxy proxy, music, and community chat — all saved locally.
              </p>
              <div className="flex items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={onSkip}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium text-[#a8a4c2] hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  Skip setup
                </button>
                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-white text-[#100f1a] hover:bg-white/90 transition-colors cursor-pointer"
                >
                  <span>Choose Theme</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </motion.button>
              </div>
            </motion.div>
          )}

          {step === 1 && (
            <motion.div
              key="step-theme"
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -12 }}
              transition={{ duration: 0.18 }}
            >
              <h2
                id="welcome-heading"
                className="font-display text-xl font-bold text-white tracking-tight mb-1"
              >
                Pick a preset
              </h2>
              <p className="text-xs text-[#a8a4c2] mb-4">
                Preview live — you can customize pattern, density, and character themes anytime in Settings.
              </p>

              <div className="grid grid-cols-2 gap-2 mb-5">
                {THEME_PRESETS.slice(0, 6).map((preset) => {
                  const pal = PALETTE_CONFIGS[preset.settings.palette] || PALETTE_CONFIGS.fern;
                  const active = selectedPresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handlePickPreset(preset.id)}
                      className={`relative flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[rgb(var(--vesper-glow-rgb)/0.18)] border-[rgb(var(--vesper-glow-rgb)/0.55)]'
                          : 'bg-white/[0.04] border-white/[0.09] hover:bg-white/[0.08]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="w-7 h-7 rounded-lg shrink-0 border border-white/15"
                        style={{
                          background: `radial-gradient(circle at 30% 30%, ${pal.swatch}aa, ${pal.stops[0]} 55%, ${pal.stops[2]} 100%)`,
                        }}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-semibold text-white truncate">
                          {preset.name}
                        </span>
                        <span className="block text-[10px] text-[#9e9bb8] capitalize truncate">
                          {preset.settings.style}
                        </span>
                      </span>
                      {active && (
                        <Check className="w-3.5 h-3.5 text-[var(--vesper-accent)] shrink-0" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setStep(0)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-medium text-[#b4b0cd] hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Back</span>
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onSkip}
                    className="px-3 py-2 rounded-xl text-xs font-medium text-[#a8a4c2] hover:text-white transition-colors cursor-pointer"
                  >
                    Skip
                  </button>
                  <motion.button
                    whileTap={{ scale: 0.97 }}
                    type="button"
                    onClick={() => setStep(2)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-white text-[#100f1a] hover:bg-white/90 transition-colors cursor-pointer"
                  >
                    <span>Next</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </motion.button>
                </div>
              </div>
            </motion.div>
          )}

          {step === 2 && (
            <motion.form
              key="step-name"
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -12 }}
              transition={{ duration: 0.18 }}
              onSubmit={handleFinish}
            >
              <h2
                id="welcome-heading"
                className="font-display text-xl font-bold text-white tracking-tight mb-1"
              >
                What should we call you?
              </h2>
              <p className="text-xs text-[#a8a4c2] mb-4">
                Used only for your home screen greeting on this device.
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

              <div className="mt-5 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-medium text-[#b4b0cd] hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Back</span>
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onSkip}
                    className="px-3 py-2 rounded-xl text-xs font-medium text-[#a8a4c2] hover:text-white transition-colors cursor-pointer"
                  >
                    Skip
                  </button>
                  <motion.button
                    whileTap={{ scale: 0.97 }}
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-white text-[#100f1a] hover:bg-white/90 transition-colors cursor-pointer"
                  >
                    <span>Start Exploring</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </motion.button>
                </div>
              </div>
            </motion.form>
          )}
        </AnimatePresence>
      </motion.div>
    </motion.div>
  );
}
