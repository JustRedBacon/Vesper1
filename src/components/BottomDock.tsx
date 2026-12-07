import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bot,
  ChevronLeft,
  Clock,
  Dices,
  EyeOff,
  Film,
  Gamepad2,
  Globe,
  Headphones,
  Home,
  Menu,
  MessageSquare,
  Settings,
  Shield,
  Shuffle,
  Star,
  Wrench,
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
  collapsed?: boolean;
  cloakActive?: boolean;
  onToggleCollapse?: () => void;
  onToggleCloak?: () => void;
  onGoHome: () => void;
  onOpenSection: (section: Exclude<DockSection, 'home'>) => void;
  onPlayRandom: () => void;
}

export function BottomDock({
  activeSection,
  collapsed = false,
  cloakActive = false,
  onToggleCollapse,
  onToggleCloak,
  onGoHome,
  onOpenSection,
  onPlayRandom,
}: BottomDockProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!drawerOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setDrawerOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [drawerOpen]);

  const navItems: {
    id: Exclude<DockSection, 'home'>;
    label: string;
    icon: (active: boolean) => React.ReactNode;
  }[] = [
    {
      id: 'games',
      label: 'Play',
      icon: (active) => (
        <Gamepad2
          className={`w-[19px] h-[19px] shrink-0 transition-colors ${
            active ? 'text-[var(--vesper-accent)]' : 'text-[#9aa3b2] group-hover:text-white'
          }`}
          aria-hidden="true"
        />
      ),
    },
    {
      id: 'playables',
      label: 'Playables',
      icon: (active) => (
        <Dices
          className={`w-[19px] h-[19px] shrink-0 transition-colors ${
            active ? 'text-[var(--vesper-accent)]' : 'text-[#9aa3b2] group-hover:text-white'
          }`}
          aria-hidden="true"
        />
      ),
    },
    {
      id: 'chat',
      label: 'Chat',
      icon: (active) => (
        <MessageSquare
          className={`w-[19px] h-[19px] shrink-0 transition-colors ${
            active ? 'text-[var(--vesper-accent)]' : 'text-[#9aa3b2] group-hover:text-white'
          }`}
          aria-hidden="true"
        />
      ),
    },
    {
      id: 'ai',
      label: 'AI',
      icon: (active) => (
        <Bot
          className={`w-[19px] h-[19px] shrink-0 transition-colors ${
            active ? 'text-[var(--vesper-accent)]' : 'text-[#9aa3b2] group-hover:text-white'
          }`}
          aria-hidden="true"
        />
      ),
    },
    {
      id: 'music',
      label: 'Listen',
      icon: (active) => (
        <Headphones
          className={`w-[19px] h-[19px] shrink-0 transition-colors ${
            active ? 'text-[var(--vesper-accent)]' : 'text-[#9aa3b2] group-hover:text-white'
          }`}
          aria-hidden="true"
        />
      ),
    },
    {
      id: 'youtube',
      label: 'Watch',
      icon: (active) => (
        <Film
          className={`w-[19px] h-[19px] shrink-0 transition-colors ${
            active ? 'text-[var(--vesper-accent)]' : 'text-[#9aa3b2] group-hover:text-white'
          }`}
          aria-hidden="true"
        />
      ),
    },
    {
      id: 'proxy',
      label: 'Browse',
      icon: (active) => (
        <Globe
          className={`w-[19px] h-[19px] shrink-0 transition-colors ${
            active ? 'text-[var(--vesper-accent)]' : 'text-[#9aa3b2] group-hover:text-white'
          }`}
          aria-hidden="true"
        />
      ),
    },
  ];

  const isMoreSectionActive =
    activeSection === 'favorites' ||
    activeSection === 'recent' ||
    activeSection === 'bugfixes';

  const handleSelect = (section: Exclude<DockSection, 'home'>) => {
    setDrawerOpen(false);
    onOpenSection(section);
    // Auto-collapse overlay on smaller screens after picking a tab
    if (typeof window !== 'undefined' && window.innerWidth < 1024 && !collapsed) {
      onToggleCollapse?.();
    }
  };

  const handleGoHome = () => {
    setDrawerOpen(false);
    onGoHome();
    if (typeof window !== 'undefined' && window.innerWidth < 1024 && !collapsed) {
      onToggleCollapse?.();
    }
  };

  return (
    <div
      ref={containerRef}
      className="pointer-events-none fixed left-4 bottom-5 z-30 flex items-end gap-2.5"
    >
      <AnimatePresence mode="wait">
        {collapsed ? (
          <motion.button
            key="vesper-nav-collapsed"
            type="button"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            transition={{ duration: 0.16 }}
            onClick={onToggleCollapse}
            aria-label="Open navigation menu"
            title="Open navigation"
            className="pointer-events-auto w-12 h-12 rounded-full border border-[rgb(var(--vesper-glow-rgb)/0.32)] bg-[rgb(var(--vesper-surface-rgb)/0.92)] hover:bg-[rgb(var(--vesper-surface-rgb)/0.98)] backdrop-blur-2xl flex items-center justify-center text-[var(--vesper-accent)] shadow-2xl transition-colors cursor-pointer vesper-glass-panel"
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
          </motion.button>
        ) : (
          <motion.div
            key="vesper-nav-expanded"
            initial={{ opacity: 0, x: -16, scale: 0.97 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -14, scale: 0.97 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-auto flex items-end gap-2.5"
          >
            {/* Main Floating Vertical Glass Card */}
            <nav
              aria-label="Workspace navigation"
              className="w-[188px] rounded-[22px] border border-[rgb(var(--vesper-glow-rgb)/0.28)] bg-[rgb(var(--vesper-surface-rgb)/0.9)] backdrop-blur-2xl p-2.5 shadow-[0_18px_50px_rgba(0,0,0,0.55)] vesper-glass-panel"
            >
              {/* Top Home row + subtle collapse button */}
              <div className="flex items-center justify-between gap-1 pb-2 mb-2 border-b border-[rgb(var(--vesper-glow-rgb)/0.2)]">
                <button
                  type="button"
                  onClick={handleGoHome}
                  className={`flex-1 flex items-center gap-3 px-3 py-2 rounded-[14px] text-[13.5px] font-semibold transition-colors cursor-pointer ${
                    activeSection === 'home'
                      ? 'bg-[rgb(var(--vesper-glow-rgb)/0.16)] text-white'
                      : 'text-white/90 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <Home
                    className="w-[19px] h-[19px] shrink-0 text-[var(--vesper-accent)]"
                    aria-hidden="true"
                  />
                  <span>Home</span>
                </button>
                {onToggleCollapse && (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      onToggleCollapse();
                    }}
                    title="Collapse sidebar"
                    aria-label="Collapse sidebar"
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-[#8f98a8] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </div>

              {/* Vertical destination stack */}
              <div className="flex flex-col gap-0.5">
                {navItems.map((item) => {
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelect(item.id)}
                      className={`group relative flex items-center gap-3 px-3 py-2.5 rounded-[14px] text-[13.5px] transition-colors text-left cursor-pointer ${
                        active
                          ? 'text-[var(--vesper-accent)] font-semibold'
                          : 'text-[#aeb6c4] hover:text-white hover:bg-white/[0.05] font-medium'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="vesper-sidebar-active"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-[14px] bg-[rgb(var(--vesper-glow-rgb)/0.18)] border border-[rgb(var(--vesper-glow-rgb)/0.22)] pointer-events-none"
                          aria-hidden="true"
                        />
                      )}
                      <span className="relative z-10 flex items-center gap-3">
                        {item.icon(active)}
                        <span>{item.label}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </nav>

            {/* Two Stacked Floating Circular Orbs beside bottom-right corner */}
            <div className="relative flex flex-col gap-2.5 pb-0.5">
              {/* Flyout submenu from the top Shield/Tools orb */}
              <AnimatePresence>
                {drawerOpen && (
                  <motion.div
                    role="menu"
                    aria-label="Library and privacy shortcuts"
                    initial={{ opacity: 0, x: -8, scale: 0.96 }}
                    animate={{ opacity: 1, x: 0, scale: 1 }}
                    exit={{ opacity: 0, x: -6, scale: 0.96 }}
                    transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute left-[calc(100%+10px)] bottom-0 w-52 rounded-2xl border border-[rgb(var(--vesper-glow-rgb)/0.28)] bg-[rgb(var(--vesper-surface-rgb)/0.96)] backdrop-blur-2xl p-2 shadow-2xl space-y-2"
                  >
                    <div>
                      <p className="px-2.5 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#8e96a6]">
                        Library
                      </p>
                      <button
                        role="menuitem"
                        type="button"
                        onClick={() => handleSelect('favorites')}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                          activeSection === 'favorites'
                            ? 'bg-[rgb(var(--vesper-glow-rgb)/0.18)] text-[var(--vesper-accent)]'
                            : 'text-[#d4d8e2] hover:bg-white/[0.07] hover:text-white'
                        }`}
                      >
                        <Star className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                        <span>Favorites</span>
                      </button>
                      <button
                        role="menuitem"
                        type="button"
                        onClick={() => handleSelect('recent')}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                          activeSection === 'recent'
                            ? 'bg-[rgb(var(--vesper-glow-rgb)/0.18)] text-[var(--vesper-accent)]'
                            : 'text-[#d4d8e2] hover:bg-white/[0.07] hover:text-white'
                        }`}
                      >
                        <Clock className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
                        <span>History</span>
                      </button>
                      <button
                        role="menuitem"
                        type="button"
                        onClick={() => {
                          setDrawerOpen(false);
                          onPlayRandom();
                        }}
                        className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-[#d4d8e2] hover:bg-white/[0.07] hover:text-white transition-colors cursor-pointer"
                      >
                        <Shuffle className="w-3.5 h-3.5 text-[var(--vesper-accent)]" aria-hidden="true" />
                        <span>Random Game</span>
                      </button>
                    </div>

                    <div className="border-t border-white/[0.08] pt-1.5">
                      <p className="px-2.5 pt-0.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#8e96a6]">
                        Safety &amp; Fixes
                      </p>
                      {onToggleCloak && (
                        <button
                          role="menuitem"
                          type="button"
                          onClick={() => {
                            onToggleCloak();
                            setDrawerOpen(false);
                          }}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                            cloakActive
                              ? 'bg-[rgb(var(--vesper-glow-rgb)/0.18)] text-[var(--vesper-accent)]'
                              : 'text-[#d4d8e2] hover:bg-white/[0.07] hover:text-white'
                          }`}
                        >
                          <span className="flex items-center gap-2.5">
                            <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Tab Cloak</span>
                          </span>
                          <span className="text-[10px] uppercase tracking-wider opacity-80">
                            {cloakActive ? 'On' : 'Off'}
                          </span>
                        </button>
                      )}
                      <button
                        role="menuitem"
                        type="button"
                        onClick={() => handleSelect('bugfixes')}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                          activeSection === 'bugfixes'
                            ? 'bg-[rgb(var(--vesper-glow-rgb)/0.18)] text-[var(--vesper-accent)]'
                            : 'text-[#d4d8e2] hover:bg-white/[0.07] hover:text-white'
                        }`}
                      >
                        <Wrench className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                        <span>Bug Fixes</span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Top Orb: Shield / Cloak + Library Menu */}
              <motion.button
                whileHover={{ scale: 1.06 }}
                whileTap={{ scale: 0.94 }}
                type="button"
                onClick={() => setDrawerOpen((o) => !o)}
                aria-expanded={drawerOpen}
                aria-haspopup="menu"
                title="Library, Tab Cloak & Bug Fixes"
                aria-label="Library, Tab Cloak and Bug Fixes"
                className={`w-11 h-11 rounded-full border backdrop-blur-2xl flex items-center justify-center transition-colors shadow-xl cursor-pointer vesper-glass-panel ${
                  drawerOpen || cloakActive || isMoreSectionActive
                    ? 'border-[rgb(var(--vesper-glow-rgb)/0.55)] bg-[rgb(var(--vesper-glow-rgb)/0.2)] text-[var(--vesper-accent)]'
                    : 'border-[rgb(var(--vesper-glow-rgb)/0.28)] bg-[rgb(var(--vesper-surface-rgb)/0.9)] text-[#aeb6c4] hover:text-white hover:border-[rgb(var(--vesper-glow-rgb)/0.45)]'
                }`}
              >
                <Shield className="w-[18px] h-[18px]" aria-hidden="true" />
              </motion.button>

              {/* Bottom Orb: Settings */}
              <motion.button
                whileHover={{ scale: 1.06 }}
                whileTap={{ scale: 0.94 }}
                type="button"
                onClick={() => handleSelect('settings')}
                title="Settings"
                aria-label="Settings"
                className={`w-11 h-11 rounded-full border backdrop-blur-2xl flex items-center justify-center transition-colors shadow-xl cursor-pointer vesper-glass-panel ${
                  activeSection === 'settings'
                    ? 'border-[rgb(var(--vesper-glow-rgb)/0.55)] bg-[rgb(var(--vesper-glow-rgb)/0.2)] text-[var(--vesper-accent)]'
                    : 'border-[rgb(var(--vesper-glow-rgb)/0.28)] bg-[rgb(var(--vesper-surface-rgb)/0.9)] text-[#aeb6c4] hover:text-white hover:border-[rgb(var(--vesper-glow-rgb)/0.45)]'
                }`}
              >
                <Settings className="w-[18px] h-[18px]" aria-hidden="true" />
              </motion.button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
