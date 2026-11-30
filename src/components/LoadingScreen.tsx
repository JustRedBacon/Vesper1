import React from 'react';

interface LoadingScreenProps {
  visible: boolean;
  statusText?: string;
}

export function LoadingScreen({
  visible,
  statusText = 'Loading games...',
}: LoadingScreenProps) {
  return (
    <div
      aria-hidden={!visible}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center transition-opacity duration-500 ${
        visible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
      }`}
      style={{
        background:
          'radial-gradient(ellipse 80% 70% at 56% 38%, #2e2845 0%, #1a1729 52%, #100e19 100%)',
      }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-60"
        style={{
          background:
            'linear-gradient(118deg, transparent 22%, rgba(188, 174, 232, 0.14) 38%, transparent 52%, rgba(188, 174, 232, 0.12) 66%, transparent 80%)',
          filter: 'blur(36px)',
        }}
      />

      <div className="relative flex flex-col items-center">
        <span className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-white/45 select-none">
          vesper
        </span>

        <div className="mt-6 w-36 h-[3px] rounded-full bg-white/[0.1] overflow-hidden">
          <div
            className="h-full w-1/2 rounded-full bg-violet-200/60"
            style={{
              animation: 'vesper-bar 1.2s cubic-bezier(0.4, 0, 0.2, 1) infinite',
            }}
          />
        </div>

        <p className="mt-3 text-xs text-[#9e9bb8] tracking-wide">{statusText}</p>
      </div>

      <style>{`
        @keyframes vesper-bar {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(220%); }
        }
      `}</style>
    </div>
  );
}
