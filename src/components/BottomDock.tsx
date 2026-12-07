import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bot,
  Clock,
  Dices,
  Gamepad2,
  Globe,
  Home,
  LayoutGrid,
  MessageSquare,
  Music,
  Settings,
  Shuffle,
  Star,
  Wrench,
  Youtube,
} from 'lucide-react';

export type DockSection =
  | 'home'
  | 'games'
  | 'playables'
  | 'chat'
  | 'music'
  | 'youtube'
  | 'ai'
  | 'proxy'
  | 'favorites'
  | 'recent'
  | 'settings'
  | 'bugfixes';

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
  const [menuOpen, setMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const primaryPlay: {
    id: Exclude<DockSection, 'home'>;
    label: string;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'games',
      label: 'Games',
      icon: <Gamepad2 className="w-4 h-4 shrink-0 text-[var(--vesper-accent)]" aria-hidden="true" />,
    },
    {
      id: 'playables',
      label: 'Playables',
      icon: <Dices className="w-4 h-4 shrink-0 text-emerald-300" aria-hidden="true" />,
    },
    {
      id: 'chat',
      label: 'Chat',
      icon: <MessageSquare className="w-4 h-4 shrink-0 text-sky-300" aria-hidden="true" />,
    },
  ];

  const primaryMedia: {
    id: Exclude<DockSection, 'home'>;
    label: string;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'music',
      label: 'Music',
      icon: <Music className="w-4 h-4 shrink-0 text-teal-300" aria-hidden="true" />,
    },
    {
      id: 'youtube',
      label: 'YouTube',
      icon: <Youtube className="w-4 h-4 shrink-0 text-rose-300" aria-hidden="true" />,
    },
    {
      id: 'proxy',
      label: 'Proxy',
      icon: <Globe className="w-4 h-4 shrink-0 text-[#c9c5e3]" aria-hidden="true" />,
    },
    {
      id: 'ai',
      label: 'AI',
      icon: <Bot className="w-4 h-4 shrink-0 text-violet-300" aria-hidden="true" />,
    },
  ];

  const isDrawerSectionActive =
    activeSection === 'favorites' ||
    activeSection === 'recent' ||
    activeSection === 'bugfixes';

  const handlePickSection = (section: Exclude<DockSection, 'home'>) => {
    setMenuOpen(false);
    onOpenSection(section);
  };

  const renderDockButton = (item: {
    id: Exclude<DockSection, 'home'>;
    label: string;
    icon: React.ReactNode;
  }) => {
    const active = activeSection === item.id;
    return (
      <motion.button
        key={item.id}
        whileHover={{ y: -1 }}
        whileTap={{ scale: 0.95 }}
        type="button"
        onClick={() => handlePickSection(item.id)}
        title={item.label}
        aria-label={item.label}
        className={`relative flex items-center gap-1.5 px-2.5 md:px-3 py-1.5 rounded-full text-xs md:text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          active ? 'text-white' : 'text-[#c9c5e3] hover:text-white'
        }`}
      >
        {active && (
          <motion.span
            layoutId="vesper-dock-pill"
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="absolute inset-0 rounded-full bg-white/[0.14] border border-white/[0.14] pointer-events-none"
            aria-hidden="true"
          />
        )}
        <span className="relative flex items-center gap-1.5">
          {item.icon}
          <span className={active ? 'inline' : 'hidden sm:inline'}>
            {item.label}
          </span>
        </span>
      </motion.button>
    );
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
      className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex items-center justify-center px-3 sm:px-4"
    >
      <div
        ref={containerRef}
        className="pointer-events-auto relative flex items-center gap-2 max-w-full"
      >
        {/* Organized Floating Popover Menu (Library + System) */}
        <AnimatePresence>
          {menuOpen && (
            <motion.div
              role="menu"
              aria-label="More Vesper tools"
              initial={{ opacity: 0, y: 10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="absolute bottom-[calc(100%+10px)] right-0 w-64 rounded-2xl border border-white/[0.14] bg-[rgb(var(--vesper-surface-rgb)/0.96)] backdrop-blur-2xl p-3 shadow-2xl space-y-3"
            >
              <div>
                <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#8e8aa8]">
                  Library
                </p>
                <div className="space-y-0.5">
                  <button
                    role="menuitem"
                    type="button"
                    onClick={() => handlePickSection('favorites')}
                    className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                      activeSection === 'favorites'
                        ? 'bg-white/[0.14] text-white'
                        : 'text-[#d4d0ea] hover:bg-white/[0.07] hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Star className="w-4 h-4 text-amber-300" aria-hidden="true" />
                      <span>Favorites</span>
                    </span>
                  </button>
                  <button
                    role="menuitem"
                    type="button"
                    onClick={() => handlePickSection('recent')}
                    className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                      activeSection === 'recent'
                        ? 'bg-white/[0.14] text-white'
                        : 'text-[#d4d0ea] hover:bg-white/[0.07] hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Clock className="w-4 h-4 text-sky-300" aria-hidden="true" />
                      <span>Recently Played</span>
                    </span>
                  </button>
                  <button
                    role="menuitem"
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onPlayRandom();
                    }}
                    className="w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-[#d4d0ea] hover:bg-white/[0.07] hover:text-white transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <Shuffle className="w-4 h-4 text-[var(--vesper-accent)]" aria-hidden="true" />
                      <span>Random Game</span>
                    </span>
                  </button>
                </div>
              </div>

              <div className="border-t border-white/[0.08] pt-2.5">
                <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#8e8aa8]">
                  Workspace
                </p>
                <div className="space-y-0.5">
                  <button
                    role="menuitem"
                    type="button"
                    onClick={() => handlePickSection('settings')}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                      activeSection === 'settings'
                        ? 'bg-white/[0.14] text-white'
                        : 'text-[#d4d0ea] hover:bg-white/[0.07] hover:text-white'
                    }`}
                  >
                    <Settings className="w-4 h-4 text-[#c9c5e3]" aria-hidden="true" />
                    <span>Settings &amp; Themes</span>
                  </button>
                  <button
                    role="menuitem"
                    type="button"
                    onClick={() => handlePickSection('bugfixes')}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                      activeSection === 'bugfixes'
                        ? 'bg-white/[0.14] text-white'
                        : 'text-[#d4d0ea] hover:bg-white/[0.07] hover:text-white'
                    }`}
                  >
                    <Wrench className="w-4 h-4 text-amber-300" aria-hidden="true" />
                    <span>Bug Fixes</span>
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Home Orb */}
        <motion.button
          whileHover={{ scale: 1.06, y: -1 }}
          whileTap={{ scale: 0.94 }}
          transition={{ type: 'spring', stiffness: 420, damping: 24 }}
          type="button"
          onClick={() => {
            setMenuOpen(false);
            onGoHome();
          }}
          aria-label="Home screen"
          title="Home"
          className={`w-11 h-11 rounded-full border backdrop-blur-2xl flex items-center justify-center transition-colors cursor-pointer shrink-0 vesper-glass-panel shadow-xl ${
            activeSection === 'home'
              ? 'bg-white/[0.16] border-white/[0.28] text-white'
              : 'bg-[rgb(var(--vesper-surface-rgb)/0.9)] border-white/[0.13] text-[#c7c3df] hover:bg-white/[0.12] hover:text-white'
          }`}
        >
          <Home className="w-4 h-4" aria-hidden="true" />
        </motion.button>

        {/* Grouped, Non-Overflowing Main Glass Dock */}
        <nav
          aria-label="Workspace dock"
          className="flex items-center gap-0.5 px-2 h-11 rounded-full bg-[rgb(var(--vesper-surface-rgb)/0.9)] border border-white/[0.13] backdrop-blur-2xl vesper-glass-panel shadow-xl"
        >
          {/* Group 1: Play & Social */}
          <div className="flex items-center gap-0.5">
            {primaryPlay.map(renderDockButton)}
          </div>

          <div className="w-px h-4 bg-white/[0.12] mx-1 shrink-0" aria-hidden="true" />

          {/* Group 2: Media & Tools */}
          <div className="flex items-center gap-0.5">
            {primaryMedia.map(renderDockButton)}
          </div>

          <div className="w-px h-4 bg-white/[0.12] mx-1 shrink-0" aria-hidden="true" />

          {/* Group 3: Quick Actions (Random, Settings, More Menu) */}
          <div className="flex items-center gap-0.5">
            <motion.button
              whileTap={{ scale: 0.94 }}
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onPlayRandom();
              }}
              title="Play a random game"
              aria-label="Play a random game"
              className="hidden md:flex w-8 h-8 rounded-full items-center justify-center text-[#c9c5e3] hover:text-white hover:bg-white/[0.1] transition-colors cursor-pointer shrink-0"
            >
              <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
            </motion.button>

            <motion.button
              whileTap={{ scale: 0.94 }}
              type="button"
              onClick={() => handlePickSection('settings')}
              title="Settings"
              aria-label="Settings"
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                activeSection === 'settings'
                  ? 'bg-white/[0.16] text-white'
                  : 'text-[#c9c5e3] hover:text-white hover:bg-white/[0.1]'
              }`}
            >
              <Settings className="w-3.5 h-3.5" aria-hidden="true" />
            </motion.button>

            <motion.button
              whileTap={{ scale: 0.94 }}
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              title="Library & more"
              aria-label="Library and more"
              className={`relative w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                menuOpen || isDrawerSectionActive
                  ? 'bg-[rgb(var(--vesper-glow-rgb)/0.24)] text-white border border-[rgb(var(--vesper-glow-rgb)/0.45)]'
                  : 'text-[#c9c5e3] hover:text-white hover:bg-white/[0.1]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
            </motion.button>
          </div>
        </nav>
      </div>
    </motion.div>
  );
}
