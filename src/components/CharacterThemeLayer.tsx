import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  isCharacterPalette,
  PALETTE_CONFIGS,
  type BackdropPalette,
  type CharacterBackdropPalette,
} from '../types/preferences';

interface CharacterArtworkProps {
  character: CharacterBackdropPalette;
  className?: string;
}

function CharacterArtwork({ character, className = '' }: CharacterArtworkProps) {
  switch (character) {
    case 'mario':
      return (
        <svg viewBox="0 0 280 320" fill="none" className={className} aria-hidden="true">
          <defs>
            <radialGradient id="mario-glow" cx="50%" cy="48%" r="50%">
              <stop offset="0%" stopColor="#ef4444" stopOpacity="0.45" />
              <stop offset="65%" stopColor="#facc15" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#ef4444" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="mario-cap" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#f87171" />
              <stop offset="55%" stopColor="#dc2626" />
              <stop offset="100%" stopColor="#991b1b" />
            </linearGradient>
            <linearGradient id="mario-skin" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fed7aa" />
              <stop offset="100%" stopColor="#f5a97f" />
            </linearGradient>
            <linearGradient id="mario-overalls" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#3b82f6" />
              <stop offset="100%" stopColor="#1d4ed8" />
            </linearGradient>
          </defs>

          <circle cx="144" cy="162" r="126" fill="url(#mario-glow)" />

          {/* Floating Coin & Star Motifs */}
          <g opacity="0.92">
            <ellipse cx="48" cy="96" rx="14" ry="18" fill="#facc15" stroke="#fde047" strokeWidth="2.5" />
            <rect x="44" y="86" width="8" height="20" rx="4" fill="#ca8a04" opacity="0.55" />
            <path
              d="M232 62 L237 74 L250 75 L240 84 L243 97 L232 90 L221 97 L224 84 L214 75 L227 74 Z"
              fill="#fde047"
              stroke="#ca8a04"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </g>

          {/* Torso & Overalls */}
          <path d="M84 220 C84 195 196 195 196 220 L204 282 C204 294 192 302 140 302 C88 302 76 294 76 282 Z" fill="#dc2626" />
          <path d="M96 218 L184 218 L190 296 C168 302 112 302 90 296 Z" fill="url(#mario-overalls)" />
          <rect x="102" y="206" width="16" height="36" rx="6" fill="#2563eb" />
          <rect x="162" y="206" width="16" height="36" rx="6" fill="#2563eb" />
          <circle cx="110" cy="234" r="6.5" fill="#facc15" stroke="#a16207" strokeWidth="1.5" />
          <circle cx="170" cy="234" r="6.5" fill="#facc15" stroke="#a16207" strokeWidth="1.5" />

          {/* White Gloves */}
          <ellipse cx="64" cy="234" rx="22" ry="19" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="2.5" />
          <ellipse cx="218" cy="202" rx="22" ry="19" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="2.5" />

          {/* Ears & Hair */}
          <ellipse cx="82" cy="148" rx="13" ry="18" fill="#f5a97f" />
          <ellipse cx="198" cy="148" rx="13" ry="18" fill="#f5a97f" />
          <path d="M85 130 C76 144 82 162 94 166 L94 134 Z" fill="#451a03" />
          <path d="M195 130 C204 144 198 162 186 166 L186 134 Z" fill="#451a03" />

          {/* Head */}
          <rect x="86" y="96" width="108" height="114" rx="50" fill="url(#mario-skin)" />

          {/* Eyes */}
          <ellipse cx="122" cy="136" rx="8.5" ry="13" fill="#ffffff" />
          <ellipse cx="158" cy="136" rx="8.5" ry="13" fill="#ffffff" />
          <ellipse cx="123" cy="137" rx="5.5" ry="9" fill="#2563eb" />
          <ellipse cx="157" cy="137" rx="5.5" ry="9" fill="#2563eb" />
          <circle cx="123" cy="138" r="3.4" fill="#0f172a" />
          <circle cx="157" cy="138" r="3.4" fill="#0f172a" />
          <circle cx="125" cy="133" r="1.8" fill="#ffffff" />
          <circle cx="159" cy="133" r="1.8" fill="#ffffff" />

          {/* Eyebrows */}
          <path d="M110 119 Q122 112 132 118" stroke="#451a03" strokeWidth="5.5" strokeLinecap="round" />
          <path d="M148 118 Q158 112 170 119" stroke="#451a03" strokeWidth="5.5" strokeLinecap="round" />

          {/* Mustache & Nose */}
          <path
            d="M104 162 C104 176 116 179 124 173 C128 180 137 180 140 174 C143 180 152 180 156 173 C164 179 176 176 176 162 C164 167 116 167 104 162 Z"
            fill="#291408"
          />
          <ellipse cx="140" cy="155" rx="22" ry="16" fill="#f7b48d" stroke="#e2956d" strokeWidth="1.5" />

          {/* Iconic Red Cap & Emblem */}
          <path d="M76 114 C76 62 112 46 140 46 C172 46 204 62 204 114 Z" fill="url(#mario-cap)" />
          <path d="M72 112 Q140 94 214 113 Q204 126 140 118 Q84 126 72 112 Z" fill="#991b1b" />
          <circle cx="140" cy="78" r="20" fill="#ffffff" />
          <path
            d="M129 88 V69 L140 81 L151 69 V88"
            stroke="#dc2626"
            strokeWidth="4.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'sonic':
      return (
        <svg viewBox="0 0 280 320" fill="none" className={className} aria-hidden="true">
          <defs>
            <radialGradient id="sonic-glow" cx="50%" cy="48%" r="50%">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.45" />
              <stop offset="65%" stopColor="#fbbf24" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="sonic-fur" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="50%" stopColor="#0284c7" />
              <stop offset="100%" stopColor="#1e3a8a" />
            </linearGradient>
          </defs>

          <circle cx="140" cy="160" r="126" fill="url(#sonic-glow)" />

          {/* Floating Golden Rings */}
          <circle cx="52" cy="96" r="18" stroke="#fbbf24" strokeWidth="6" />
          <circle cx="52" cy="96" r="18" stroke="#fef08a" strokeWidth="1.5" strokeDasharray="16 24" />
          <circle cx="232" cy="84" r="13" stroke="#fbbf24" strokeWidth="4.5" />

          {/* Swept Blue Quills */}
          <path d="M108 78 L42 64 L82 112 L30 124 L82 152 L48 184 L110 176 Z" fill="url(#sonic-fur)" />

          {/* Body & Tan Belly */}
          <ellipse cx="146" cy="242" rx="44" ry="52" fill="url(#sonic-fur)" />
          <ellipse cx="152" cy="246" rx="26" ry="36" fill="#fed7aa" />

          {/* Red Speed Shoes Hint */}
          <path d="M102 288 C94 304 128 308 136 296 L128 282 Z" fill="#dc2626" />
          <path d="M156 290 C156 308 196 306 196 292 L176 280 Z" fill="#dc2626" />
          <rect x="108" y="293" width="22" height="5" rx="2.5" fill="#ffffff" />
          <rect x="164" y="294" width="26" height="5" rx="2.5" fill="#ffffff" />

          {/* Head */}
          <circle cx="150" cy="134" r="56" fill="url(#sonic-fur)" />
          {/* Ears */}
          <path d="M110 92 L102 52 L136 78 Z" fill="#0284c7" />
          <path d="M112 86 L108 62 L129 78 Z" fill="#fed7aa" />
          <path d="M174 82 L198 54 L196 96 Z" fill="#0284c7" />

          {/* Eyes */}
          <path d="M118 112 C118 92 146 92 148 118 C154 92 184 94 184 118 L184 146 L118 146 Z" fill="#ffffff" />
          <ellipse cx="138" cy="126" rx="7.5" ry="12" fill="#10b981" />
          <ellipse cx="168" cy="126" rx="7.5" ry="12" fill="#10b981" />
          <ellipse cx="139" cy="127" rx="4.2" ry="7.5" fill="#0f172a" />
          <ellipse cx="169" cy="127" rx="4.2" ry="7.5" fill="#0f172a" />
          <circle cx="141" cy="122" r="2" fill="#ffffff" />
          <circle cx="171" cy="122" r="2" fill="#ffffff" />

          {/* Muzzle & Smirk */}
          <ellipse cx="152" cy="158" rx="44" ry="26" fill="#fed7aa" />
          <ellipse cx="160" cy="144" rx="9" ry="6.5" fill="#0f172a" />
          <path d="M132 166 Q156 178 178 162" stroke="#7c2d12" strokeWidth="3.5" strokeLinecap="round" />

          {/* Gloves */}
          <ellipse cx="94" cy="238" rx="18" ry="16" fill="#ffffff" />
          <ellipse cx="204" cy="222" rx="18" ry="16" fill="#ffffff" />
        </svg>
      );

    case 'link':
      return (
        <svg viewBox="0 0 280 320" fill="none" className={className} aria-hidden="true">
          <defs>
            <radialGradient id="link-glow" cx="50%" cy="48%" r="50%">
              <stop offset="0%" stopColor="#22c55e" stopOpacity="0.42" />
              <stop offset="65%" stopColor="#eab308" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#22c55e" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="link-tunic" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#22c55e" />
              <stop offset="100%" stopColor="#15803d" />
            </linearGradient>
          </defs>

          <circle cx="140" cy="160" r="126" fill="url(#link-glow)" />

          {/* Triforce Crest */}
          <g opacity="0.92">
            <polygon points="56,74 42,98 70,98" fill="#facc15" />
            <polygon points="42,98 28,122 56,122" fill="#eab308" />
            <polygon points="70,98 56,122 84,122" fill="#eab308" />
          </g>

          {/* Master Sword Hilt Hint behind shoulder */}
          <rect x="192" y="80" width="12" height="72" rx="4" transform="rotate(28 192 80)" fill="#3b82f6" stroke="#93c5fd" strokeWidth="2" />
          <path d="M174 114 L208 134" stroke="#facc15" strokeWidth="6" strokeLinecap="round" />

          {/* Hero Tunic & Belt */}
          <path d="M84 216 C92 192 188 192 196 216 L204 294 L76 294 Z" fill="url(#link-tunic)" />
          <rect x="82" y="252" width="116" height="14" rx="4" fill="#78350f" />
          <rect x="130" y="250" width="20" height="18" rx="3" fill="#facc15" />

          {/* Pointed Hylian Ears */}
          <path d="M90 138 L58 128 L86 158 Z" fill="#fed7aa" />
          <path d="M190 138 L222 128 L194 158 Z" fill="#fed7aa" />

          {/* Back Cap Tail */}
          <path d="M98 78 C54 88 46 130 62 162 L98 118 Z" fill="#16a34a" />

          {/* Head */}
          <path d="M88 116 C88 86 192 86 192 116 L188 176 C188 198 164 212 140 212 C116 212 92 198 92 176 Z" fill="#fed7aa" />

          {/* Golden Hair */}
          <path
            d="M84 128 C82 88 116 74 140 74 C164 74 198 88 196 128 L182 110 L166 132 L152 108 L138 134 L122 108 L104 130 Z"
            fill="#facc15"
          />

          {/* Green Hero Cap */}
          <path d="M82 108 C88 54 134 40 164 46 C188 52 196 78 196 108 Q140 94 82 108 Z" fill="url(#link-tunic)" />
          <path d="M80 108 Q140 92 200 108 Q192 118 140 106 Q88 118 80 108 Z" fill="#4ade80" opacity="0.45" />

          {/* Eyes */}
          <ellipse cx="118" cy="150" rx="8" ry="11" fill="#ffffff" />
          <ellipse cx="162" cy="150" rx="8" ry="11" fill="#ffffff" />
          <ellipse cx="119" cy="151" rx="5" ry="7.5" fill="#2563eb" />
          <ellipse cx="161" cy="151" rx="5" ry="7.5" fill="#2563eb" />
          <circle cx="119" cy="152" r="2.8" fill="#0f172a" />
          <circle cx="161" cy="152" r="2.8" fill="#0f172a" />
          <circle cx="121" cy="148" r="1.6" fill="#ffffff" />
          <circle cx="163" cy="148" r="1.6" fill="#ffffff" />
          <path d="M132 186 Q140 192 148 186" stroke="#b45309" strokeWidth="3" strokeLinecap="round" />

          {/* Hylian Shield Accent */}
          <path
            d="M174 218 L224 218 L220 264 C216 286 199 298 199 298 C199 298 180 286 176 264 Z"
            fill="#1d4ed8"
            stroke="#cbd5e1"
            strokeWidth="4"
          />
          <polygon points="199,232 191,246 207,246" fill="#facc15" />
        </svg>
      );

    case 'kirby':
      return (
        <svg viewBox="0 0 280 320" fill="none" className={className} aria-hidden="true">
          <defs>
            <radialGradient id="kirby-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#f472b6" stopOpacity="0.45" />
              <stop offset="65%" stopColor="#fde047" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#f472b6" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="kirby-body" cx="38%" cy="34%" r="68%">
              <stop offset="0%" stopColor="#fbcfe8" />
              <stop offset="55%" stopColor="#f472b6" />
              <stop offset="100%" stopColor="#db2777" />
            </radialGradient>
          </defs>

          <circle cx="140" cy="168" r="126" fill="url(#kirby-glow)" />

          {/* Warp Star */}
          <path
            d="M58 232 L72 256 L99 260 L79 278 L84 304 L58 291 L32 304 L37 278 L17 260 L44 256 Z"
            fill="#fde047"
            stroke="#eab308"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <path
            d="M226 78 L231 90 L244 92 L234 100 L237 113 L226 107 L215 113 L218 100 L208 92 L221 90 Z"
            fill="#fde047"
            opacity="0.9"
          />

          {/* Red Shoes */}
          <ellipse cx="106" cy="252" rx="32" ry="20" transform="rotate(-14 106 252)" fill="#e11d48" />
          <ellipse cx="182" cy="250" rx="32" ry="20" transform="rotate(14 182 250)" fill="#be123c" />

          {/* Arms */}
          <ellipse cx="70" cy="168" rx="24" ry="20" transform="rotate(-24 70 168)" fill="#f472b6" />
          <ellipse cx="212" cy="152" rx="24" ry="20" transform="rotate(-32 212 152)" fill="#f472b6" />

          {/* Round Body */}
          <circle cx="140" cy="176" r="78" fill="url(#kirby-body)" />

          {/* Rosy Cheeks */}
          <ellipse cx="96" cy="182" rx="13" ry="7.5" fill="#e11d48" opacity="0.55" />
          <ellipse cx="184" cy="182" rx="13" ry="7.5" fill="#e11d48" opacity="0.55" />

          {/* Expressive Eyes */}
          <ellipse cx="122" cy="158" rx="8.5" ry="18" fill="#0f172a" />
          <ellipse cx="158" cy="158" rx="8.5" ry="18" fill="#0f172a" />
          <ellipse cx="122" cy="164" rx="5.5" ry="6" fill="#2563eb" />
          <ellipse cx="158" cy="164" rx="5.5" ry="6" fill="#2563eb" />
          <ellipse cx="122" cy="148" rx="4.2" ry="6.5" fill="#ffffff" />
          <ellipse cx="158" cy="148" rx="4.2" ry="6.5" fill="#ffffff" />

          {/* Cheerful Open Smile */}
          <path d="M131 184 Q140 202 149 184 Z" fill="#9f1239" />
          <ellipse cx="140" cy="191" rx="5.5" ry="3.2" fill="#fb7185" />
        </svg>
      );

    case 'pacman':
      return (
        <svg viewBox="0 0 280 320" fill="none" className={className} aria-hidden="true">
          <defs>
            <radialGradient id="pac-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#facc15" stopOpacity="0.42" />
              <stop offset="65%" stopColor="#38bdf8" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#facc15" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="pac-body" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fef08a" />
              <stop offset="55%" stopColor="#facc15" />
              <stop offset="100%" stopColor="#eab308" />
            </linearGradient>
          </defs>

          <circle cx="140" cy="160" r="126" fill="url(#pac-glow)" />

          {/* Arcade Maze Walls */}
          <rect x="24" y="54" width="232" height="8" rx="4" stroke="#38bdf8" strokeWidth="2.5" opacity="0.5" />
          <rect x="24" y="256" width="232" height="8" rx="4" stroke="#38bdf8" strokeWidth="2.5" opacity="0.5" />

          {/* Energy Pellets */}
          <circle cx="174" cy="164" r="6.5" fill="#fef08a" />
          <circle cx="204" cy="164" r="6.5" fill="#fef08a" />

          {/* Classic Cyan Ghost */}
          <g transform="translate(216 124)">
            <path
              d="M0 24 C0 9 11 0 24 0 C37 0 48 9 48 24 L48 56 L40 48 L32 56 L24 48 L16 56 L8 48 L0 56 Z"
              fill="#22d3ee"
            />
            <ellipse cx="16" cy="22" rx="6.5" ry="8" fill="#ffffff" />
            <ellipse cx="32" cy="22" rx="6.5" ry="8" fill="#ffffff" />
            <circle cx="14" cy="23" r="3.5" fill="#1e3a8a" />
            <circle cx="30" cy="23" r="3.5" fill="#1e3a8a" />
          </g>

          {/* Iconic Pac-Man */}
          <path
            d="M114 164 L172 122 A72 72 0 1 0 172 206 Z"
            fill="url(#pac-body)"
          />
          <circle cx="116" cy="126" r="7.5" fill="#0f172a" />
        </svg>
      );
  }
}

export function CharacterEmblem({
  palette,
  size = 24,
}: {
  palette: BackdropPalette;
  size?: number;
}) {
  if (!isCharacterPalette(palette)) return null;
  return (
    <span
      className="inline-flex items-center justify-center shrink-0 overflow-hidden"
      style={{ width: size, height: size }}
    >
      <CharacterArtwork character={palette} className="w-full h-full" />
    </span>
  );
}

interface CharacterThemeLayerProps {
  palette: BackdropPalette;
  subtle?: boolean;
  lowEnd?: boolean;
}

export function CharacterThemeLayer({
  palette,
  subtle = false,
  lowEnd = false,
}: CharacterThemeLayerProps) {
  const isChar = isCharacterPalette(palette);
  const config = PALETTE_CONFIGS[palette];

  if (!isChar || !config.character) return null;

  if (lowEnd) {
    return (
      <div
        className="pointer-events-none fixed right-3 sm:right-8 lg:right-14 bottom-16 sm:bottom-20 z-[1] select-none flex flex-col items-end transition-opacity duration-200"
        style={{ opacity: subtle ? 0.12 : 0.85 }}
        aria-hidden="true"
      >
        <div className="w-36 h-40 sm:w-52 sm:h-60 lg:w-64 lg:h-72">
          <CharacterArtwork character={palette} className="w-full h-full" />
        </div>
      </div>
    );
  }

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={palette}
        initial={{ opacity: 0, scale: 0.94, y: 18 }}
        animate={{
          opacity: subtle ? 0.16 : 0.88,
          scale: 1,
          y: 0,
        }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        className="pointer-events-none fixed right-3 sm:right-8 lg:right-14 bottom-16 sm:bottom-20 z-[1] select-none flex flex-col items-end"
        aria-hidden="true"
      >
        <motion.div
          animate={{ y: [0, -8, 0] }}
          transition={{ duration: 5.5, repeat: Infinity, ease: 'easeInOut' }}
          className="w-40 h-44 sm:w-56 sm:h-64 lg:w-72 lg:h-80 drop-shadow-[0_24px_48px_rgba(0,0,0,0.45)]"
        >
          <CharacterArtwork character={palette} className="w-full h-full" />
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
