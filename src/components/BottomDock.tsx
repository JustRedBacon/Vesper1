import React from 'react';
import { motion } from 'motion/react';
import {
  Bot,
  Clock,
  Gamepad2,
  Globe,
  Home,
  Music,
  Settings,
  Shuffle,
  Star,
  Youtube,
} from 'lucide-react';

export type DockSection =
  | 'home'
  | 'games'
  | 'music'
  | 'youtube'
  | 'ai'
  | 'proxy'
  | 'favorites'
  | 'recent'
  | 'settings';

interface BottomDockProps {
  activeSection: DockSection;
  onGoHome: () => void;
  onOpenSection: (section: Exclude<DockSection, 'home'>) => void;
  onPlayRandom: () => void;
}

export function BottomDock({
  activeSection,
  onGoHome,
  onOpenSection,
  onPlayRandom,
}: BottomDockProps) {
  const navItems: {
    id: Exclude<DockSection, 'home'>;
    label: string;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'games',
      label: 'Games',
      icon: <Gamepad2 className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'music',
      label: 'Music',
      icon: <Music className="w-4 h-4 shrink-0 text-emerald-300" aria-hidden="true" />,
    },
    {
      id: 'youtube',
      label: 'YouTube',
      icon: <Youtube className="w-4 h-4 shrink-0 text-rose-300" aria-hidden="true" />,
    },
    {
      id: 'ai',
      label: 'AI',
      icon: <Bot className="w-4 h-4 shrink-0 text-[var(--vesper-accent)]" aria-hidden="true" />,
    },
    {
      id: 'proxy',
      label: 'Proxy',
      icon: <Globe className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'favorites',
      label: 'Favorites',
      icon: <Star className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'recent',
      label: 'History',
      icon: <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: <Settings className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
      className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex items-center justify-center px-3 sm:px-4"
    >
      <div className="pointer-events-auto flex items-center gap-2.5 sm:gap-3 max-w-full">
        {/* Left circular orb Home button */}
        <motion.button
          whileHover={{ scale: 1.06, y: -2 }}
          whileTap={{ scale: 0.94 }}
          transition={{ type: 'spring', stiffness: 420, damping: 24 }}
          type="button"
          onClick={onGoHome}
          aria-label="Home screen"
          title="Home"
          className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full border backdrop-blur-2xl flex items-center justify-center transition-colors cursor-pointer shrink-0 shadow-2xl ${
            activeSection === 'home'
              ? 'bg-white/[0.15] border-white/[0.26] text-white'
              : 'bg-[rgb(var(--vesper-surface-rgb)/0.86)] border-white/[0.12] text-[#c7c3df] hover:bg-white/[0.12] hover:text-white'
          }`}
        >
          <Home className="w-4 h-4" aria-hidden="true" />
        </motion.button>

        {/* Main floating frosted-glass dock */}
        <nav
          aria-label="Workspace dock"
          className="flex items-center gap-0.5 sm:gap-1 px-2 sm:px-3 h-11 sm:h-12 rounded-full bg-[rgb(var(--vesper-surface-rgb)/0.86)] border border-white/[0.12] backdrop-blur-2xl shadow-2xl overflow-x-auto no-scrollbar"
        >
          {navItems.map((item) => {
            const active = activeSection === item.id;
            return (
              <motion.button
                key={item.id}
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.95 }}
                type="button"
                onClick={() => onOpenSection(item.id)}
                className={`relative flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-full text-xs sm:text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'text-white' : 'text-[#cbc7e3] hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="vesper-dock-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-full bg-white/[0.14] border border-white/[0.12] pointer-events-none"
                    aria-hidden="true"
                  />
                )}
                <span className="relative flex items-center gap-1.5 sm:gap-2">
                  {item.icon}
                  <span className="hidden xs:inline sm:inline">{item.label}</span>
                </span>
              </motion.button>
            );
          })}

          <div className="w-px h-4 bg-white/[0.12] mx-1 shrink-0" aria-hidden="true" />

          <motion.button
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.95 }}
            type="button"
            onClick={onPlayRandom}
            title="Play a random game"
            className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-full text-xs sm:text-[13px] font-medium text-[#cbc7e3] hover:text-white hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Shuffle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Random</span>
          </motion.button>
        </nav>
      </div>
    </motion.div>
  );
}
