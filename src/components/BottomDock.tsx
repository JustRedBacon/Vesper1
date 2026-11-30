import React from 'react';
import {
  Clock,
  Gamepad2,
  Globe,
  Home,
  Settings,
  Shuffle,
  Star,
} from 'lucide-react';

export type DockSection = 'home' | 'games' | 'proxy' | 'favorites' | 'recent' | 'settings';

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
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex items-center justify-center px-4">
      <div className="pointer-events-auto flex items-center gap-3 max-w-full">
        {/* Left circular orb Home button */}
        <button
          type="button"
          onClick={onGoHome}
          aria-label="Home screen"
          title="Home"
          className={`w-12 h-12 rounded-full border backdrop-blur-xl flex items-center justify-center transition-all cursor-pointer shrink-0 shadow-xl ${
            activeSection === 'home'
              ? 'bg-white/[0.14] border-white/[0.25] text-white'
              : 'bg-[#1a1829]/80 border-white/[0.12] text-[#c7c3df] hover:bg-white/[0.12] hover:text-white'
          }`}
        >
          <Home className="w-4 h-4" aria-hidden="true" />
        </button>

        {/* Main floating frosted-glass dock */}
        <nav
          aria-label="Workspace dock"
          className="flex items-center gap-1 sm:gap-2 px-3 sm:px-4 h-12 rounded-full bg-[#1a1829]/82 border border-white/[0.12] backdrop-blur-xl shadow-2xl overflow-x-auto no-scrollbar"
        >
          {navItems.map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onOpenSection(item.id)}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs sm:text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white/[0.14] text-white'
                    : 'text-[#cbc7e3] hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}

          <div className="w-px h-4 bg-white/[0.12] mx-1 shrink-0" aria-hidden="true" />

          <button
            type="button"
            onClick={onPlayRandom}
            className="flex items-center gap-2 px-3 py-1.5 rounded-full text-xs sm:text-[13px] font-medium text-[#cbc7e3] hover:text-white hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Shuffle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Random</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
