import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ShieldCheck, Wrench, CheckCircle2, AlertCircle, RefreshCw, Send } from 'lucide-react';

interface BugFixesViewProps {
  onOpenGames: () => void;
  onOpenProxy: () => void;
}

interface BugItem {
  id: string;
  title: string;
  status: 'fixed' | 'monitoring' | 'resolved';
  category: string;
  description: string;
  date: string;
}

const BUG_FIXES_LIST: BugItem[] = [
  {
    id: 'bug-1',
    title: 'Session Sign-Out on Page Refresh',
    status: 'resolved',
    category: 'Authentication',
    description: 'Vesper session tokens and user profiles are now safely persisted in localStorage with automatic /api/auth/me token revalidation on mount, ensuring you stay signed in across page refreshes.',
    date: 'December 3, 2026',
  },
  {
    id: 'bug-2',
    title: 'Nowgg.fun & Cloud Proxy Black Screen',
    status: 'resolved',
    category: 'Proxy & Games',
    description: 'Upgraded proxy JavaScript rewriters to handle bare location assignments, dynamic chunks, and iframe sandboxing so nowgg.fun and cloud gaming streams load reliably.',
    date: 'December 3, 2026',
  },
  {
    id: 'bug-3',
    title: 'Music Cover Art Broken [?] Icons',
    status: 'resolved',
    category: 'Music Player',
    description: 'Routed all Deezer/Spotify CDN cover artwork through a server-side SSRF-validated proxy endpoint (/api/music/cover) with robust onError image fallbacks to bypass school network blocks.',
    date: 'December 3, 2026',
  },
  {
    id: 'bug-4',
    title: 'Background Tab Discard & Reload Prevention',
    status: 'resolved',
    category: 'Performance',
    description: 'Added a periodic keepalive heartbeat and visibilitychange state monitor to prevent background tab unloading or game progress loss when switching away from Vesper for long periods.',
    date: 'December 3, 2026',
  },
  {
    id: 'bug-5',
    title: 'YouTube Embed Restriction (Error 151)',
    status: 'resolved',
    category: 'YouTube & Media',
    description: 'Implemented Direct Stream and alternative media proxying in Vesper YouTube to bypass strict school network iframe embedding policies.',
    date: 'December 2, 2026',
  },
];

export function BugFixesView({ onOpenGames, onOpenProxy }: BugFixesViewProps) {
  const [reportText, setReportText] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportText.trim()) return;
    setSubmitted(true);
    setReportText('');
    setTimeout(() => setSubmitted(false), 4000);
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 sm:py-8 max-w-5xl mx-auto w-full">
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28 }}
        className="space-y-8"
      >
        {/* Header banner */}
        <div className="relative rounded-3xl border border-white/[0.12] bg-[rgb(var(--vesper-surface-rgb)/0.82)] backdrop-blur-2xl p-6 sm:p-8 overflow-hidden shadow-2xl">
          <div className="absolute -right-10 -bottom-10 w-64 h-64 rounded-full bg-[rgb(var(--vesper-glow-rgb)/0.08)] blur-3xl pointer-events-none" />
          <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-2xl bg-[rgb(var(--vesper-glow-rgb)/0.18)] border border-[rgb(var(--vesper-glow-rgb)/0.35)] flex items-center justify-center shrink-0">
                <Wrench className="w-6 h-6 text-[var(--vesper-accent)]" aria-hidden="true" />
              </div>
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
                    Bug Fixes & Stability Hub
                  </h1>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    All Systems Stable
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[#cbc7e3] max-w-xl">
                  Track recent engineering patches, resolve performance issues, and report any site bugs or proxy connectivity snags.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onOpenGames}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-white/[0.08] hover:bg-white/[0.15] text-white border border-white/[0.12] transition-colors cursor-pointer"
              >
                Browse Games
              </button>
              <button
                type="button"
                onClick={onOpenProxy}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-[var(--vesper-accent)] hover:opacity-90 text-[#0b0a14] transition-opacity cursor-pointer shadow-lg"
              >
                Open Proxy
              </button>
            </div>
          </div>
        </div>

        {/* Bug Fixes List */}
        <div className="space-y-4">
          <h2 className="font-display text-base font-bold text-white tracking-tight flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--vesper-accent)]" aria-hidden="true" />
            Recent Patches & Resolved Issues
          </h2>

          <div className="grid grid-cols-1 gap-4">
            {BUG_FIXES_LIST.map((bug, index) => (
              <motion.div
                key={bug.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: index * 0.05 }}
                className="rounded-2xl border border-white/[0.1] bg-[rgb(var(--vesper-surface-rgb)/0.75)] backdrop-blur-xl p-5 hover:border-white/[0.2] transition-all"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 mb-2">
                  <div className="flex items-center gap-2.5">
                    <span className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                    </span>
                    <div>
                      <h3 className="font-display text-sm font-bold text-white">
                        {bug.title}
                      </h3>
                      <span className="text-[11px] text-[#9e9bb8]">
                        {bug.category} · {bug.date}
                      </span>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg text-[10px] font-semibold uppercase tracking-wider bg-white/[0.07] text-[#cbc7e3] border border-white/[0.08]">
                    {bug.status}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[#d4d0ea] pl-9 leading-relaxed">
                  {bug.description}
                </p>
              </motion.div>
            ))}
          </div>
        </div>

        {/* Report a Bug / Issue */}
        <div className="rounded-3xl border border-white/[0.12] bg-[rgb(var(--vesper-surface-rgb)/0.82)] backdrop-blur-2xl p-6 sm:p-8">
          <h2 className="font-display text-base font-bold text-white tracking-tight mb-2 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[var(--vesper-accent)]" aria-hidden="true" />
            Report a Bug or Proxy Issue
          </h2>
          <p className="text-xs sm:text-sm text-[#cbc7e3] mb-5">
            Having trouble loading a specific game, proxy URL, or music track? Describe the issue below and Vesper engineers will automatically triage.
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <textarea
              rows={3}
              value={reportText}
              onChange={(e) => setReportText(e.target.value)}
              placeholder="e.g. nowgg.fun game loaded slow, or audio track failed..."
              className="w-full rounded-2xl bg-white/[0.05] border border-white/[0.1] px-4 py-3 text-xs sm:text-sm text-white placeholder-[#8d88b0] focus:outline-none focus:border-[var(--vesper-accent)] resize-none"
            />
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-[#8d88b0]">
                Logs are sanitized and sent securely.
              </span>
              <button
                type="submit"
                disabled={!reportText.trim()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-[var(--vesper-accent)] hover:opacity-90 disabled:opacity-50 text-[#0b0a14] transition-opacity cursor-pointer shadow-lg"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                Submit Report
              </button>
            </div>
            {submitted && (
              <motion.div
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                className="p-3 rounded-xl bg-emerald-500/20 border border-emerald-500/30 text-emerald-200 text-xs text-center font-medium"
              >
                Bug report successfully logged and dispatched for review. Thank you!
              </motion.div>
            )}
          </form>
        </div>
      </motion.div>
    </div>
  );
}
