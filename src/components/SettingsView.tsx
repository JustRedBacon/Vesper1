import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  getProxyServerInfo,
  unlockProxyServer,
  type ProxyServerInfo,
} from '../lib/epoxyProxy';
import {
  exportGameSavesBundle,
  getGameSaveSummary,
  importGameSavesBundle,
  type GameSaveSummary,
} from '../lib/gameSaves';
import { CharacterEmblem } from './CharacterThemeLayer';
import { useVesperAuth } from '../lib/AuthContext';
import {
  CLOAK_PRESETS,
  openAboutBlankCloak,
  type CloakPresetId,
  type CloakSettings,
} from '../lib/tabCloak';
import { VESPER_CURRENT_VERSION, VESPER_UPDATE_LOGS } from '../lib/updateLogs';
import {
  CHARACTER_PALETTE_IDS,
  COLOR_PALETTE_IDS,
  DEFAULT_BACKGROUND_SETTINGS,
  PALETTE_CONFIGS,
  THEME_PRESETS,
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
  cloakSettings: CloakSettings;
  performanceMode: PerformanceMode;
  isLowEndActive: boolean;
  detectedLowEnd: boolean;
  onSaveName: (name: string) => void;
  onToggle24Hour: (val: boolean) => void;
  onUpdateBackground: (next: BackgroundSettings) => void;
  onUpdateProxy: (next: ProxySettings) => void;
  onUpdateCloak: (next: CloakSettings) => void;
  onUpdatePerformanceMode: (mode: PerformanceMode) => void;
  onOpenAccount: () => void;
  onOpenUpdateLogs: () => void;
  onResetShortcuts: () => void;
}

const STYLE_OPTIONS: { id: BackdropStyle; label: string }[] = [
  { id: 'mesh', label: 'Ambient Mesh' },
  { id: 'grid', label: 'Dot Grid' },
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
  cloakSettings,
  performanceMode,
  isLowEndActive,
  detectedLowEnd,
  onSaveName,
  onToggle24Hour,
  onUpdateBackground,
  onUpdateProxy,
  onUpdateCloak,
  onUpdatePerformanceMode,
  onOpenAccount,
  onOpenUpdateLogs,
  onResetShortcuts,
}: SettingsViewProps) {
  const { profile, signOut } = useVesperAuth();
  const [nameInput, setNameInput] = useState(userName);
  const [savedBanner, setSavedBanner] = useState(false);
  const [wispInput, setWispInput] = useState(proxySettings.wispUrl);
  const [wispSaved, setWispSaved] = useState(false);
  const [cloakNotice, setCloakNotice] = useState<string | null>(null);
  const [serverInfo, setServerInfo] = useState<ProxyServerInfo | null>(null);
  const [proxyCodeInput, setProxyCodeInput] = useState('');
  const [proxyUnlockMsg, setProxyUnlockMsg] = useState<string | null>(null);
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
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-white tracking-tight">
              Settings
            </h1>
            <p className="text-xs text-[#9e9bb8] mt-1">
              Vesper {VESPER_CURRENT_VERSION} · Personalize your account, tab cloak, appearance, and Epoxy proxy.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenUpdateLogs}
            className="px-3.5 py-1.5 rounded-xl text-xs font-medium bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.14] text-white transition-colors cursor-pointer shrink-0"
          >
            View Update Logs
          </button>
        </div>

        {/* Vesper Account */}
        <section className="space-y-3.5 pt-5 border-t border-white/[0.08]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              {profile ? (
                <div
                  className="w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold text-[#100f1a] shrink-0"
                  style={{ backgroundColor: profile.avatarColor }}
                >
                  {profile.displayName.slice(0, 2).toUpperCase()}
                </div>
              ) : null}
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-white truncate">
                  {profile
                    ? `${profile.displayName} (@${profile.username})`
                    : 'Vesper Community Account'}
                </h2>
                <p className="text-xs text-[#9e9bb8]">
                  {profile
                    ? profile.bio || 'Signed in for Vesper Chat rooms and direct messages.'
                    : 'Create an account with your username and password to unlock Vesper Chat.'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenAccount}
                className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-white text-[#141220] hover:bg-violet-100 transition-colors cursor-pointer whitespace-nowrap"
              >
                {profile ? 'Edit Account' : 'Sign In / Create'}
              </button>
              {profile && (
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[#cbc7e3] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  Sign Out
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Tab Cloaking & Stealth */}
        <section className="space-y-4 pt-5 border-t border-white/[0.08]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-white">
                Tab Cloaking &amp; Panic Key
              </h2>
              <p className="text-xs text-[#9e9bb8]">
                Disguise the browser tab title &amp; icon or launch inside an about:blank window.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const opened = openAboutBlankCloak();
                setCloakNotice(
                  opened
                    ? 'Opened Vesper inside a cloaked about:blank tab.'
                    : 'Pop-up blocked — allow pop-ups or choose a tab cloak preset below.',
                );
                window.setTimeout(() => setCloakNotice(null), 3500);
              }}
              className="px-3.5 py-1.5 rounded-xl text-xs font-medium bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.14] text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Launch about:blank
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {(
              [
                'none',
                'docs',
                'classroom',
                'drive',
                'canvas',
                'khan',
                'custom',
              ] as CloakPresetId[]
            ).map((presetId) => {
              const active = cloakSettings.preset === presetId;
              const label =
                presetId === 'custom'
                  ? 'Custom'
                  : CLOAK_PRESETS[presetId].label;
              return (
                <button
                  key={presetId}
                  type="button"
                  onClick={() => onUpdateCloak({ ...cloakSettings, preset: presetId })}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[rgb(var(--vesper-glow-rgb)/0.24)] border-[rgb(var(--vesper-glow-rgb)/0.48)] text-white'
                      : 'bg-white/[0.05] border-white/[0.1] text-[#b4b0cd] hover:text-white hover:bg-white/[0.1]'
                  }`}
                >
                  {presetId !== 'custom' && (
                    <img
                      src={CLOAK_PRESETS[presetId].iconDataUrl}
                      alt=""
                      className="w-3.5 h-3.5 rounded-sm shrink-0"
                    />
                  )}
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {cloakSettings.preset === 'custom' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="cloak-custom-title" className="block text-xs font-medium text-[#cbc7e3]">
                  Custom Tab Title
                </label>
                <input
                  id="cloak-custom-title"
                  type="text"
                  value={cloakSettings.customTitle}
                  onChange={(e) =>
                    onUpdateCloak({ ...cloakSettings, customTitle: e.target.value })
                  }
                  placeholder="Untitled document - Google Docs"
                  maxLength={80}
                  className="w-full h-9 px-3 rounded-xl bg-white/[0.06] border border-white/[0.14] text-xs text-white placeholder:text-[#7e7a9a] focus:outline-none focus:border-[rgb(var(--vesper-glow-rgb)/0.55)]"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="cloak-custom-icon" className="block text-xs font-medium text-[#cbc7e3]">
                  Custom Favicon URL (optional)
                </label>
                <input
                  id="cloak-custom-icon"
                  type="text"
                  value={cloakSettings.customIcon}
                  onChange={(e) =>
                    onUpdateCloak({ ...cloakSettings, customIcon: e.target.value })
                  }
                  placeholder="https://ssl.gstatic.com/docs/documents/images/kix-favicon7.ico"
                  maxLength={240}
                  className="w-full h-9 px-3 rounded-xl bg-white/[0.06] border border-white/[0.14] text-xs text-white placeholder:text-[#7e7a9a] focus:outline-none focus:border-[rgb(var(--vesper-glow-rgb)/0.55)]"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="cloak-panic-key" className="block text-xs font-medium text-[#cbc7e3]">
                Panic Key (press outside inputs to redirect)
              </label>
              <input
                id="cloak-panic-key"
                type="text"
                value={cloakSettings.panicKey}
                onChange={(e) =>
                  onUpdateCloak({
                    ...cloakSettings,
                    panicKey: e.target.value.slice(-1),
                  })
                }
                placeholder="`"
                maxLength={1}
                className="w-full h-9 px-3 rounded-xl bg-white/[0.06] border border-white/[0.14] text-xs text-white font-mono placeholder:text-[#7e7a9a] focus:outline-none focus:border-[rgb(var(--vesper-glow-rgb)/0.55)]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="cloak-panic-url" className="block text-xs font-medium text-[#cbc7e3]">
                Panic Redirect Destination
              </label>
              <input
                id="cloak-panic-url"
                type="url"
                value={cloakSettings.panicUrl}
                onChange={(e) =>
                  onUpdateCloak({ ...cloakSettings, panicUrl: e.target.value })
                }
                placeholder="https://docs.google.com"
                maxLength={200}
                className="w-full h-9 px-3 rounded-xl bg-white/[0.06] border border-white/[0.14] text-xs text-white placeholder:text-[#7e7a9a] focus:outline-none focus:border-[rgb(var(--vesper-glow-rgb)/0.55)]"
              />
            </div>
          </div>

          {cloakNotice && (
            <p className="text-xs font-medium" style={{ color: 'var(--vesper-accent)' }}>
              {cloakNotice}
            </p>
          )}
        </section>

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
            <p className="text-xs font-medium text-[#cbc7e3]">One-Click Presets</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {THEME_PRESETS.map((preset) => {
                const pal = PALETTE_CONFIGS[preset.settings.palette] || PALETTE_CONFIGS.fern;
                const isActive =
                  backgroundSettings.style === preset.settings.style &&
                  backgroundSettings.palette === preset.settings.palette &&
                  backgroundSettings.speed === preset.settings.speed &&
                  backgroundSettings.intensity === preset.settings.intensity;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onUpdateBackground({ ...preset.settings })}
                    className={`group flex items-start gap-2.5 p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[rgb(var(--vesper-glow-rgb)/0.16)] border-[rgb(var(--vesper-glow-rgb)/0.5)]'
                        : 'bg-white/[0.035] border-white/[0.08] hover:bg-white/[0.07] hover:border-white/[0.16]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="w-8 h-8 rounded-lg shrink-0 border border-white/15 shadow-inner mt-0.5"
                      style={{
                        background: `radial-gradient(circle at 30% 30%, ${pal.swatch}99, ${pal.stops[0]} 55%, ${pal.stops[2]} 100%)`,
                      }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold text-white truncate">
                        {preset.name}
                      </span>
                      <span className="block text-[11px] text-[#9e9bb8] line-clamp-1 mt-0.5">
                        {preset.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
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

          {serverInfo?.serverEnabled === false && (
            <p className="text-xs text-amber-200/90 bg-amber-500/10 border border-amber-400/25 rounded-xl px-3.5 py-2.5">
              Server HTTP proxy fallback is currently paused to protect deployment bandwidth. Use Epoxy TLS (Wisp) mode.
            </p>
          )}

          {serverInfo?.accessCodeRequired && (
            <div className="space-y-2 rounded-xl bg-white/[0.04] border border-white/[0.1] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-[#cbc7e3]">
                  Server Proxy Access Code
                </p>
                {serverInfo.unlocked && (
                  <span className="text-[11px] font-medium text-emerald-300">
                    Unlocked for this session
                  </span>
                )}
              </div>
              {!serverInfo.unlocked && (
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="password"
                    value={proxyCodeInput}
                    onChange={(e) => setProxyCodeInput(e.target.value)}
                    placeholder="Enter proxy access code..."
                    className="flex-1 h-9 px-3 rounded-lg bg-white/[0.06] border border-white/[0.14] text-xs text-white placeholder:text-[#8480a1] focus:outline-none focus:border-[rgb(var(--vesper-glow-rgb)/0.55)]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!proxyCodeInput.trim()) return;
                      const res = await unlockProxyServer(proxyCodeInput.trim());
                      if (res.unlocked) {
                        setProxyCodeInput('');
                        setProxyUnlockMsg('Server proxy unlocked.');
                        getProxyServerInfo(true).then(setServerInfo).catch(() => {});
                      } else {
                        setProxyUnlockMsg(res.error || 'Invalid access code.');
                      }
                    }}
                    className="px-3.5 h-9 rounded-lg text-xs font-medium bg-white/[0.14] hover:bg-white/[0.22] border border-white/[0.16] text-white transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Unlock
                  </button>
                </div>
              )}
              {proxyUnlockMsg && (
                <p className="text-[11px] text-[#b4b0cd]">{proxyUnlockMsg}</p>
              )}
            </div>
          )}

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

        {/* Vesper V3 Release Summary */}
        <section className="pt-5 border-t border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-white">
              Vesper {VESPER_CURRENT_VERSION} · {VESPER_UPDATE_LOGS[0]?.headline}
            </p>
            <p className="text-xs text-[#9e9bb8]">
              Updated {VESPER_UPDATE_LOGS[0]?.date} — browse the full changelog for new games and features.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenUpdateLogs}
            className="px-3.5 py-1.5 rounded-xl text-xs font-medium bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Open Changelog
          </button>
        </section>
      </motion.div>
    </div>
  );
}
