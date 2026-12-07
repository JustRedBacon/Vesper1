import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bot,
  Clock,
  Dices,
  EyeOff,
  Gamepad2,
  Globe,
  Home,
  MessageSquare,
  Music,
  Plus,
  Settings,
  Sparkles,
  Star,
  UserCircle2,
  Wrench,
  X,
  Youtube,
} from 'lucide-react';
import { useVesperAuth } from '../lib/AuthContext';

export interface WorkspaceTab {
  id: string;
  title: string;
  kind:
    | 'home'
    | 'games'
    | 'playables'
    | 'music'
    | 'youtube'
    | 'ai'
    | 'chat'
    | 'proxy'
    | 'favorites'
    | 'recent'
    | 'settings'
    | 'bugfixes'
    | 'game';
  gameSlug?: string;
  gameImage?: string;
  proxyUrl?: string;
  youtubeSeed?: string;
  musicSeed?: string;
  aiSeed?: string;
}

interface TopTabBarProps {
  tabs: WorkspaceTab[];
  activeTabId: string;
  cloakActive?: boolean;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onCloseOtherTabs?: () => void;
  onNewTab: () => void;
  onOpenUpdateLogs?: () => void;
  onOpenAccount?: () => void;
  onTriggerPanic?: () => void;
}

export function TopTabBar({
  tabs,
  activeTabId,
  cloakActive = false,
  onSelectTab,
  onCloseTab,
  onCloseOtherTabs,
  onNewTab,
  onOpenUpdateLogs,
  onOpenAccount,
  onTriggerPanic,
}: TopTabBarProps) {
  const { profile } = useVesperAuth();

  const renderIcon = (tab: WorkspaceTab) => {
    if (tab.kind === 'game' && tab.gameImage) {
      return (
        <img
          src={tab.gameImage}
          alt=""
          referrerPolicy="no-referrer"
          className="w-4 h-4 rounded-[5px] object-cover shrink-0 ring-1 ring-white/10"
        />
      );
    }
    switch (tab.kind) {
      case 'home':
        return <Home className="w-3.5 h-3.5 shrink-0 text-[var(--vesper-accent)] opacity-90" aria-hidden="true" />;
      case 'games':
        return <Gamepad2 className="w-3.5 h-3.5 shrink-0 text-[var(--vesper-accent)] opacity-90" aria-hidden="true" />;
      case 'playables':
        return <Dices className="w-3.5 h-3.5 shrink-0 text-[var(--vesper-accent)] opacity-95" aria-hidden="true" />;
      case 'music':
        return <Music className="w-3.5 h-3.5 shrink-0 text-emerald-300/90" aria-hidden="true" />;
      case 'youtube':
        return <Youtube className="w-3.5 h-3.5 shrink-0 text-rose-300/90" aria-hidden="true" />;
      case 'ai':
        return <Bot className="w-3.5 h-3.5 shrink-0 text-[var(--vesper-accent)] opacity-95" aria-hidden="true" />;
      case 'chat':
        return <MessageSquare className="w-3.5 h-3.5 shrink-0 text-sky-300/95" aria-hidden="true" />;
      case 'proxy':
        return <Globe className="w-3.5 h-3.5 shrink-0 text-[var(--vesper-accent)] opacity-90" aria-hidden="true" />;
      case 'favorites':
        return <Star className="w-3.5 h-3.5 shrink-0 text-amber-300/90" aria-hidden="true" />;
      case 'recent':
        return <Clock className="w-3.5 h-3.5 shrink-0 text-[var(--vesper-accent)] opacity-90" aria-hidden="true" />;
      case 'settings':
        return <Settings className="w-3.5 h-3.5 shrink-0 text-[var(--vesper-accent)] opacity-90" aria-hidden="true" />;
      case 'bugfixes':
        return <Wrench className="w-3.5 h-3.5 shrink-0 text-amber-300/90" aria-hidden="true" />;
      default:
        return <Gamepad2 className="w-3.5 h-3.5 shrink-0 text-[var(--vesper-accent)] opacity-90" aria-hidden="true" />;
    }
  };

  return (
    <header className="relative z-20 px-3 sm:px-5 pt-3 pb-2">
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5 min-w-0 flex-1">
          <AnimatePresence initial={false}>
            {tabs.map((tab) => {
              const isActive = tab.id === activeTabId;
              const canClose = tabs.length > 1;
              return (
                <motion.div
                  key={tab.id}
                  layout="position"
                  initial={{ opacity: 0, scale: 0.94, y: -3 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.92, y: -3 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className={`relative group flex items-center gap-2 h-9 pl-3 pr-2 rounded-xl border text-xs font-medium transition-colors shrink-0 min-w-[104px] max-w-[196px] backdrop-blur-xl ${
                    isActive
                      ? 'border-white/[0.24] text-white shadow-md'
                      : 'bg-white/[0.035] border-white/[0.08] text-[#b4b0cd] hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="vesper-active-tab-bg"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-xl bg-white/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] pointer-events-none"
                      aria-hidden="true"
                    />
                  )}

                  <button
                    type="button"
                    onClick={() => onSelectTab(tab.id)}
                    className="relative flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer py-1"
                  >
                    {renderIcon(tab)}
                    <span className="truncate whitespace-nowrap">{tab.title}</span>
                  </button>

                  {canClose && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCloseTab(tab.id);
                      }}
                      aria-label={`Close ${tab.title} tab`}
                      className="relative w-5 h-5 flex items-center justify-center rounded-md text-[#9e9bb8] hover:text-white hover:bg-white/[0.14] transition-colors cursor-pointer shrink-0"
                    >
                      <X className="w-3 h-3" aria-hidden="true" />
                    </button>
                  )}
                </motion.div>
              );
            })}
          </AnimatePresence>

          <motion.button
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.94 }}
            type="button"
            onClick={onNewTab}
            aria-label="Open new tab"
            title="New tab"
            className="w-9 h-9 flex items-center justify-center rounded-xl text-[#b4b0cd] hover:text-white hover:bg-white/[0.09] border border-transparent hover:border-white/[0.1] transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
          </motion.button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {tabs.length > 2 && onCloseOtherTabs && (
            <button
              type="button"
              onClick={onCloseOtherTabs}
              className="hidden md:inline-flex items-center px-2.5 h-8 rounded-lg text-xs font-medium text-[#b4b0cd] hover:text-white bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Clear tabs
            </button>
          )}

          {onOpenUpdateLogs && (
            <button
              type="button"
              onClick={onOpenUpdateLogs}
              title="Vesper V3 Update Logs"
              className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg text-xs font-medium text-[#d4d0ea] hover:text-white bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.09] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--vesper-accent)] shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">V3 Logs</span>
            </button>
          )}

          {onTriggerPanic && (
            <button
              type="button"
              onClick={onTriggerPanic}
              title={cloakActive ? 'Tab Cloak active — trigger panic cloak' : 'Quick Panic Cloak'}
              aria-label="Quick Panic Cloak"
              className={`w-8 h-8 inline-flex items-center justify-center rounded-lg border transition-colors shrink-0 cursor-pointer ${
                cloakActive
                  ? 'bg-[rgb(var(--vesper-glow-rgb)/0.18)] border-[rgb(var(--vesper-glow-rgb)/0.38)] text-white'
                  : 'bg-white/[0.04] border-white/[0.09] text-[#b4b0cd] hover:text-white hover:bg-white/[0.1]'
              }`}
            >
              <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}

          {onOpenAccount && (
            <button
              type="button"
              onClick={onOpenAccount}
              className="inline-flex items-center gap-2 pl-2 pr-2.5 h-8 rounded-lg text-xs font-medium text-[#e4e1f5] hover:text-white bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.1] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {profile ? (
                <>
                  <span
                    className="w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-bold text-[#100f1a] shrink-0"
                    style={{ backgroundColor: profile.avatarColor }}
                  >
                    {profile.displayName.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="hidden sm:inline max-w-[96px] truncate">
                    @{profile.username}
                  </span>
                </>
              ) : (
                <>
                  <UserCircle2 className="w-4 h-4 text-[var(--vesper-accent)] shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">
                    Sign In
                  </span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
