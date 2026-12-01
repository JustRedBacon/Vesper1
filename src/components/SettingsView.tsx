import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { getProxyServerInfo, type ProxyServerInfo } from '../lib/epoxyProxy';
import {
  exportGameSavesBundle,
  getGameSaveSummary,
  importGameSavesBundle,
  type GameSaveSummary,
} from '../lib/gameSaves';
import { CharacterEmblem } from './CharacterThemeLayer';
import {
  CHARACTER_PALETTE_IDS,
  COLOR_PALETTE_IDS,
  DEFAULT_BACKGROUND_SETTINGS,
  PALETTE_CONFIGS,
  type BackdropDensity,
  type BackdropIntensity,
  type BackdropSpeed,
  type BackdropStyle,
  type BackgroundSettings,
  type PerformanceMode,
  type ProxySettings,
  type ProxyTransportMode,
  type SearchEngineId,
} from '../types/preferences';

interface SettingsViewProps {
  userName: string;
  use24Hour: boolean;
  backgroundSettings: BackgroundSettings;
  proxySettings: ProxySettings;
  performanceMode: PerformanceMode;
  isLowEndActive: boolean;
  detectedLowEnd: boolean;
  onSaveName: (name: string) => void;
  onToggle24Hour: (val: boolean) => void;
  onUpdateBackground: (next: BackgroundSettings) => void;
  onUpdateProxy: (next: ProxySettings) => void;
  onUpdatePerformanceMode: (mode: PerformanceMode) => void;
  onResetShortcuts: () => void;
}

const STYLE_OPTIONS: { id: BackdropStyle; label: string }[] = [
  { id: 'halftone', label: 'Halftone Waves' },
  { id: 'orbital', label: 'Orbital Rings' },
  { id: 'aurora', label: 'Aurora Glow' },
  { id: 'minimal', label: 'Clean Gradient' },
];

const SPEED_OPTIONS: { id: BackdropSpeed; label: string }[] = [
  { id: 'off', label: 'Static' },
  { id: 'slow', label: 'Slow' },
  { id: 'normal', label: 'Normal' },
  { id: 'lively', label: 'Lively' },
];

const DENSITY_OPTIONS: { id: BackdropDensity; label: string }[] = [
  { id: 'sparse', label: 'Sparse' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'dense', label: 'Dense' },
];

const INTENSITY_OPTIONS: { id: BackdropIntensity; label: string }[] = [
  { id: 'subtle', label: 'Subtle' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'vivid', label: 'Vivid' },
];

const TRANSPORT_OPTIONS: { id: ProxyTransportMode; label: string }[] = [
  { id: 'auto', label: 'Auto (Epoxy + Fallback)' },
  { id: 'epoxy', label: 'Epoxy TLS (Wisp)' },
  { id: 'http', label: 'Server Proxy' },
];

const SEARCH_ENGINES: { id: SearchEngineId; label: string }[] = [
  { id: 'duckduckgo', label: 'DuckDuckGo' },
  { id: 'wikipedia', label: 'Wikipedia' },
  { id: 'brave', label: 'Brave' },
  { id: 'bing', label: 'Bing' },
];

const PERFORMANCE_OPTIONS: { id: PerformanceMode; label: string }[] = [
  { id: 'auto', label: 'Auto (Recommended)' },
  { id: 'lite', label: 'Low-End / Battery Saver' },
  { id: 'standard', label: 'Full Effects' },
];

export function SettingsView({
  userName,
  use24Hour,
  backgroundSettings,
  proxySettings,
  performanceMode,
  isLowEndActive,
  detectedLowEnd,
  onSaveName,
  onToggle24Hour,
  onUpdateBackground,
  onUpdateProxy,
  onUpdatePerformanceMode,
  onResetShortcuts,
}: SettingsViewProps) {
  const [nameInput, setNameInput] = useState(userName);
  const [savedBanner, setSavedBanner] = useState(false);
  const [wispInput, setWispInput] = useState(proxySettings.wispUrl);
  const [wispSaved, setWispSaved] = useState(false);
  const [serverInfo, setServerInfo] = useState<ProxyServerInfo | null>(null);
  const [saveSummary, setSaveSummary] = useState<GameSaveSummary>({
    localKeysCount: 0,
    indexedDbCount: 0,
  });
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    getProxyServerInfo().then(setServerInfo).catch(() => {});
    getGameSaveSummary().then(setSaveSummary).catch(() => {});
  }, []);

  const handleExportSaves = () => {
    try {
      const bundle = exportGameSavesBundle();
      const blob = new Blob([JSON.stringify(bundle, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `vesper-game-saves-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setSaveMessage(
        `Exported ${Object.keys(bundle.localStorage).length} game save entries.`,
      );
      window.setTimeout(() => setSaveMessage(null), 3000);
    } catch {
      setSaveMessage('Unable to export game saves.');
    }
  };

  const handleImportSaves = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const restored = importGameSavesBundle(text);
      const summary = await getGameSaveSummary();
      setSaveSummary(summary);
      setSaveMessage(`Restored ${restored} game save entries.`);
      window.setTimeout(() => setSaveMessage(null), 3500);
    } catch (err) {
      setSaveMessage(err instanceof Error ? err.message : 'Invalid backup file.');
    }
  };

  const handleSubmitName = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveName(nameInput.trim());
    setSavedBanner(true);
    window.setTimeout(() => setSavedBanner(false), 1800);
  };

  const handleSaveWisp = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateProxy({ ...proxySettings, wispUrl: wispInput.trim() });
    setWispSaved(true);
    window.setTimeout(() => setWispSaved(false), 1800);
  };

  const renderSegmented = <T extends string>(
    options: { id: T; label: string }[],
    value: T,
    onSelect: (id: T) => void,
    groupId: string,
  ) => (
    <div className="flex flex-wrap gap-1.5">
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <motion.button
            key={opt.id}
            type="button"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.96 }}
            onClick={() => onSelect(opt.id)}
            className={`relative px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
              active
                ? 'border-[rgb(var(--vesper-glow-rgb)/0.45)] text-white'
                : 'bg-white/[0.05] border-white/[0.1] text-[#b4b0cd] hover:text-white hover:bg-white/[0.1]'
            }`}
          >
            {active && (
              <motion.span
                layoutId={`settings-seg-${groupId}`}
                transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                className="absolute inset-0 rounded-lg bg-[rgb(var(--vesper-glow-rgb)/0.24)] pointer-events-none"
              />
            )}
            <span className="relative z-10">{opt.label}</span>
          </motion.button>
        );
      })}
    </div>
  );

  return (
    <div className="relative z-10 mx-auto max-w-3xl px-4 sm:px-6 pt-4 pb-28">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
        className="rounded-2xl border border-white/[0.12] bg-[rgb(var(--vesper-surface-rgb)/0.78)] backdrop-blur-2xl p-6 shadow-2xl space-y-7"
      >
        <div>
          <h1 className="font-display text-2xl font-bold text-white tracking-tight">
            Settings
          </h1>
          <p className="text-xs text-[#9e9bb8] mt-1">
            Personalize your Vesper background, workspace display, and Epoxy TLS proxy.
          </p>
        </div>

        {/* Profile & Clock */}
        <section className="space-y-4 pt-5 border-t border-white/[0.08]">
          <form onSubmit={handleSubmitName} className="space-y-2.5">
            <label
              htmlFor="settings-name"
              className="block text-sm font-medium text-white"
            >
              Display Name
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                id="settings-name"
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Your name"
                maxLength={32}
                className="flex-1 h-10 px-3.5 rounded-xl bg-white/[0.06] border border-white/[0.14] text-sm text-white placeholder:text-[#8480a1] focus:outline-none focus:border-[rgb(var(--vesper-glow-rgb)/0.55)]"
              />
              <button
                type="submit"
                className="px-4 h-10 rounded-xl text-xs font-medium bg-white/[0.14] hover:bg-white/[0.22] border border-white/[0.16] text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {savedBanner ? 'Saved' : 'Save Name'}
              </button>
            </div>
          </form>

          <div className="flex items-center justify-between gap-4 pt-1">
            <div>
              <p className="text-sm font-medium text-white">24-Hour Clock</p>
              <p className="text-xs text-[#9e9bb8]">
                Display time in 24-hour format (e.g. 14:30 instead of 02:30).
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={use24Hour}
              onClick={() => onToggle24Hour(!use24Hour)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer shrink-0 ${
                use24Hour
                  ? 'bg-[rgb(var(--vesper-glow-rgb)/0.24)] border-[rgb(var(--vesper-glow-rgb)/0.45)] text-white'
                  : 'bg-white/[0.06] border-white/[0.12] text-[#b4b0cd]'
              }`}
            >
              {use24Hour ? '24h On' : '12h On'}
            </button>
          </div>
        </section>

        {/* Background Tweaks */}
        <section className="space-y-4 pt-5 border-t border-white/[0.08]">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-white">
                Background Appearance
              </h2>
              <p className="text-xs text-[#9e9bb8]">
                Adjust pattern style, palette, motion speed, dot density, and glow live.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onUpdateBackground(DEFAULT_BACKGROUND_SETTINGS)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] text-[#cbc7e3] hover:text-white transition-colors cursor-pointer shrink-0"
            >
              Reset Look
            </button>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-[#cbc7e3]">Pattern Style</p>
            {renderSegmented(STYLE_OPTIONS, backgroundSettings.style, (style) =>
              onUpdateBackground({ ...backgroundSettings, style }),
              'style',
            )}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-[#cbc7e3]">Color Theme</p>
            <div className="flex flex-wrap gap-2">
              {COLOR_PALETTE_IDS.map((pid) => {
                const pal = PALETTE_CONFIGS[pid];
                const active = backgroundSettings.palette === pid;
                return (
                  <motion.button
                    key={pid}
                    type="button"
                    whileHover={{ scale: 1.03 }}
                    whileTap={{ scale: 0.96 }}
                    onClick={() =>
                      onUpdateBackground({ ...backgroundSettings, palette: pid })
                    }
                    className={`relative flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'border-white/[0.3] text-white'
                        : 'bg-white/[0.05] border-white/[0.1] text-[#b4b0cd] hover:text-white hover:bg-white/[0.1]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="settings-palette-pill"
                        transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                        className="absolute inset-0 rounded-lg bg-[rgb(var(--vesper-glow-rgb)/0.22)] pointer-events-none"
                      />
                    )}
                    <span
                      className="relative z-10 w-3 h-3 rounded-full shrink-0 border border-white/25"
                      style={{ backgroundColor: pal.swatch }}
                      aria-hidden="true"
                    />
                    <span className="relative z-10">{pal.label}</span>
                  </motion.button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-[#cbc7e3]">Character Theme</p>
            <div className="flex flex-wrap gap-2">
              {CHARACTER_PALETTE_IDS.map((pid) => {
                const pal = PALETTE_CONFIGS[pid];
                const active = backgroundSettings.palette === pid;
                return (
                  <motion.button
                    key={pid}
                    type="button"
                    whileHover={{ scale: 1.03 }}
                    whileTap={{ scale: 0.96 }}
                    onClick={() =>
                      onUpdateBackground({ ...backgroundSettings, palette: pid })
                    }
                    className={`relative flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'border-white/[0.32] text-white'
                        : 'bg-white/[0.05] border-white/[0.1] text-[#b4b0cd] hover:text-white hover:bg-white/[0.1]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="settings-palette-pill"
                        transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                        className="absolute inset-0 rounded-lg bg-[rgb(var(--vesper-glow-rgb)/0.24)] pointer-events-none"
                      />
                    )}
                    <span className="relative z-10 flex items-center justify-center">
                      <CharacterEmblem palette={pid} size={20} />
                    </span>
                    <span className="relative z-10">{pal.label}</span>
                  </motion.button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <p className="text-xs font-medium text-[#cbc7e3]">Motion Speed</p>
              {renderSegmented(SPEED_OPTIONS, backgroundSettings.speed, (speed) =>
                onUpdateBackground({ ...backgroundSettings, speed }),
                'speed',
              )}
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-[#cbc7e3]">Pattern Density</p>
              {renderSegmented(DENSITY_OPTIONS, backgroundSettings.density, (density) =>
                onUpdateBackground({ ...backgroundSettings, density }),
                'density',
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-2">
              <p className="text-xs font-medium text-[#cbc7e3]">Dot Brightness</p>
              {renderSegmented(
                INTENSITY_OPTIONS,
                backgroundSettings.intensity,
                (intensity) =>
                  onUpdateBackground({ ...backgroundSettings, intensity }),
                'intensity',
              )}
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-3">
              <span className="text-xs font-medium text-[#cbc7e3]">
                Edge Vignette
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={backgroundSettings.vignette}
                onClick={() =>
                  onUpdateBackground({
                    ...backgroundSettings,
                    vignette: !backgroundSettings.vignette,
                  })
                }
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  backgroundSettings.vignette
                    ? 'bg-[rgb(var(--vesper-glow-rgb)/0.24)] border-[rgb(var(--vesper-glow-rgb)/0.45)] text-white'
                    : 'bg-white/[0.06] border-white/[0.12] text-[#b4b0cd]'
                }`}
              >
                {backgroundSettings.vignette ? 'On' : 'Off'}
              </button>
            </div>
          </div>
        </section>

        {/* Device Performance & Crash Prevention */}
        <section className="space-y-3.5 pt-5 border-t border-white/[0.08]">
          <div>
            <h2 className="text-base font-semibold text-white">
              Device Performance &amp; Stability
            </h2>
            <p className="text-xs text-[#9e9bb8] mt-0.5">
              {isLowEndActive
                ? 'Low-memory mode is active: background game tabs auto-save and pause, heavy blur layers are disabled, and backdrop effects run lighter to prevent crashes.'
                : detectedLowEnd
                  ? 'Full visual effects forced on. Switch back to Auto or Low-End if games reload or crash.'
                  : 'Standard mode active (keeps up to 2 game tabs resident). Switch to Low-End on older tablets, phones, or Chromebooks.'}
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-[#cbc7e3]">Performance Profile</p>
            {renderSegmented(
              PERFORMANCE_OPTIONS,
              performanceMode,
              onUpdatePerformanceMode,
              'performance',
            )}
          </div>
        </section>

        {/* Web Proxy & Epoxy TLS */}
        <section className="space-y-4 pt-5 border-t border-white/[0.08]">
          <div>
            <h2 className="text-base font-semibold text-white">
              Web Proxy &amp; Epoxy TLS
            </h2>
            <p className="text-xs text-[#9e9bb8] mt-0.5">
              Powered by MercuryWorkshop epoxy-tls over Wisp with automatic HTTP proxy fallback.{' '}
              {serverInfo
                ? serverInfo.wispAvailable
                  ? 'Built-in /wisp/ WebSocket server is active on this host.'
                  : 'Serverless runtime detected — Auto mode connects Epoxy TLS via wss://wisp.mercurywork.shop/, or set a custom wss://.../wisp/ URL below.'
                : ''}
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-[#cbc7e3]">Transport Mode</p>
            {renderSegmented(TRANSPORT_OPTIONS, proxySettings.mode, (mode) =>
              onUpdateProxy({ ...proxySettings, mode }),
              'transport',
            )}
          </div>

          <form onSubmit={handleSaveWisp} className="space-y-2">
            <label
              htmlFor="settings-wisp"
              className="block text-xs font-medium text-[#cbc7e3]"
            >
              Custom Wisp Server URL (optional)
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                id="settings-wisp"
                type="text"
                value={wispInput}
                onChange={(e) => setWispInput(e.target.value)}
                placeholder="Default: /wisp/ (or wss://wisp.mercurywork.shop/ on Vercel)"
                className="flex-1 h-10 px-3.5 rounded-xl bg-white/[0.06] border border-white/[0.14] text-sm text-white placeholder:text-[#8480a1] focus:outline-none focus:border-[rgb(var(--vesper-glow-rgb)/0.55)]"
              />
              <motion.button
                type="submit"
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.96 }}
                className="px-4 h-10 rounded-xl text-xs font-medium bg-white/[0.14] hover:bg-white/[0.22] border border-white/[0.16] text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {wispSaved ? 'Saved' : 'Save Wisp URL'}
              </motion.button>
            </div>
          </form>

          <div className="space-y-2">
            <p className="text-xs font-medium text-[#cbc7e3]">
              Omnibox Web Search Engine
            </p>
            {renderSegmented(
              SEARCH_ENGINES,
              proxySettings.searchEngine,
              (searchEngine) =>
                onUpdateProxy({ ...proxySettings, searchEngine }),
              'engine',
            )}
          </div>
        </section>

        {/* Game Saves & Backup */}
        <section className="pt-5 border-t border-white/[0.08] space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-white">Game Saves &amp; Backup</p>
              <p className="text-xs text-[#9e9bb8] tabular-nums">
                {saveSummary.localKeysCount} save keys and {saveSummary.indexedDbCount} game databases stored in this browser.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExportSaves}
                className="px-3.5 py-1.5 rounded-xl text-xs font-medium bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                Export Saves
              </button>
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="px-3.5 py-1.5 rounded-xl text-xs font-medium bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.1] text-[#cbc7e3] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                Import Saves
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportSaves}
                className="hidden"
              />
            </div>
          </div>
          {saveMessage && (
            <p className="text-xs font-medium" style={{ color: 'var(--vesper-accent)' }}>
              {saveMessage}
            </p>
          )}
        </section>

        {/* Home Shortcuts Reset */}
        <section className="pt-5 border-t border-white/[0.08] flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-white">Home Shortcuts</p>
            <p className="text-xs text-[#9e9bb8]">
              Restore the default pinned quick-launch games.
            </p>
          </div>
          <motion.button
            type="button"
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.96 }}
            onClick={onResetShortcuts}
            className="px-3.5 py-1.5 rounded-xl text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] text-[#cbc7e3] hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Reset Pins
          </motion.button>
        </section>
      </motion.div>
    </div>
  );
}
