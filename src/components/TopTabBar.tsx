import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Gamepad2, Globe, Home, Plus, Settings, Star, Clock, X } from 'lucide-react';

export interface WorkspaceTab {
  id: string;
  title: string;
  kind: 'home' | 'games' | 'favorites' | 'recent' | 'settings' | 'game' | 'proxy';
  gameSlug?: string;
  gameImage?: string;
  proxyUrl?: string;
}

interface TopTabBarProps {
  tabs: WorkspaceTab[];
  activeTabId: string;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onNewTab: () => void;
}

export function TopTabBar({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onNewTab,
}: TopTabBarProps) {
  const renderIcon = (tab: WorkspaceTab) => {
    if (tab.kind === 'game' && tab.gameImage) {
      return (
        <img
          src={tab.gameImage}
          alt=""
          referrerPolicy="no-referrer"
          className="w-3.5 h-3.5 rounded-[4px] object-cover shrink-0"
        />
      );
    }
    switch (tab.kind) {
      case 'home':
        return <Home className="w-3.5 h-3.5 shrink-0 text-violet-200/80" aria-hidden="true" />;
      case 'games':
        return <Gamepad2 className="w-3.5 h-3.5 shrink-0 text-violet-200/80" aria-hidden="true" />;
      case 'proxy':
        return <Globe className="w-3.5 h-3.5 shrink-0 text-violet-200/80" aria-hidden="true" />;
      case 'favorites':
        return <Star className="w-3.5 h-3.5 shrink-0 text-amber-300/90" aria-hidden="true" />;
      case 'recent':
        return <Clock className="w-3.5 h-3.5 shrink-0 text-violet-200/80" aria-hidden="true" />;
      case 'settings':
        return <Settings className="w-3.5 h-3.5 shrink-0 text-violet-200/80" aria-hidden="true" />;
      default:
        return <Gamepad2 className="w-3.5 h-3.5 shrink-0 text-violet-200/80" aria-hidden="true" />;
    }
  };

  return (
    <header className="relative z-20 px-3 sm:px-5 pt-3 pb-2">
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        <AnimatePresence initial={false}>
          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            const canClose = tabs.length > 1;
            return (
              <motion.div
                key={tab.id}
                layout="position"
                initial={{ opacity: 0, scale: 0.92, y: -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9, y: -4 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className={`relative group flex items-center gap-2 h-9 pl-3 pr-2 rounded-xl border text-xs font-medium transition-colors shrink-0 max-w-[200px] backdrop-blur-md ${
                  isActive
                    ? 'border-white/[0.22] text-white shadow-sm'
                    : 'bg-white/[0.04] border-white/[0.08] text-[#b4b0cd] hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="vesper-active-tab-bg"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-xl bg-white/[0.11] pointer-events-none"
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
                    className="relative w-5 h-5 flex items-center justify-center rounded-md text-[#9e9bb8] hover:text-white hover:bg-white/[0.12] transition-colors cursor-pointer shrink-0"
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
          className="w-9 h-9 flex items-center justify-center rounded-xl text-[#b4b0cd] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
        </motion.button>
      </div>
    </header>
  );
}
