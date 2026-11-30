import React, { useState } from 'react';

interface SettingsViewProps {
  userName: string;
  use24Hour: boolean;
  waveAnimated: boolean;
  onSaveName: (name: string) => void;
  onToggle24Hour: (val: boolean) => void;
  onToggleWaveAnimated: (val: boolean) => void;
  onResetShortcuts: () => void;
}

export function SettingsView({
  userName,
  use24Hour,
  waveAnimated,
  onSaveName,
  onToggle24Hour,
  onToggleWaveAnimated,
  onResetShortcuts,
}: SettingsViewProps) {
  const [nameInput, setNameInput] = useState(userName);
  const [savedBanner, setSavedBanner] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveName(nameInput.trim());
    setSavedBanner(true);
    window.setTimeout(() => setSavedBanner(false), 1800);
  };

  return (
    <div className="relative z-10 mx-auto max-w-2xl px-4 sm:px-6 pt-6 pb-28">
      <div className="rounded-2xl border border-white/[0.12] bg-[#1a1829]/80 backdrop-blur-2xl p-6 shadow-2xl space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-white tracking-tight">
            Settings
          </h1>
          <p className="text-xs text-[#9e9bb8] mt-1">
            Personalize your Vesper workspace and display preferences.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 pt-4 border-t border-white/[0.08]">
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
              className="flex-1 h-10 px-3.5 rounded-xl bg-white/[0.06] border border-white/[0.14] text-sm text-white placeholder:text-[#8480a1] focus:outline-none focus:border-violet-300/50"
            />
            <button
              type="submit"
              className="px-4 h-10 rounded-xl text-xs font-medium bg-white/[0.14] hover:bg-white/[0.22] border border-white/[0.16] text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {savedBanner ? 'Saved' : 'Save Name'}
            </button>
          </div>
        </form>

        <div className="space-y-4 pt-4 border-t border-white/[0.08]">
          <div className="flex items-center justify-between gap-4">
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
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                use24Hour
                  ? 'bg-violet-400/25 border-violet-300/45 text-white'
                  : 'bg-white/[0.06] border-white/[0.12] text-[#b4b0cd]'
              }`}
            >
              {use24Hour ? '24h On' : '12h On'}
            </button>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-white">Animated Dot-Matrix Wave</p>
              <p className="text-xs text-[#9e9bb8]">
                Gentle ambient motion on the halftone background pattern.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={waveAnimated}
              onClick={() => onToggleWaveAnimated(!waveAnimated)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                waveAnimated
                  ? 'bg-violet-400/25 border-violet-300/45 text-white'
                  : 'bg-white/[0.06] border-white/[0.12] text-[#b4b0cd]'
              }`}
            >
              {waveAnimated ? 'Animated' : 'Static'}
            </button>
          </div>
        </div>

        <div className="pt-4 border-t border-white/[0.08] flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-white">Home Shortcuts</p>
            <p className="text-xs text-[#9e9bb8]">
              Restore the default pinned quick-launch games.
            </p>
          </div>
          <button
            type="button"
            onClick={onResetShortcuts}
            className="px-3.5 py-1.5 rounded-xl text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] text-[#cbc7e3] hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Reset Pins
          </button>
        </div>
      </div>
    </div>
  );
}
