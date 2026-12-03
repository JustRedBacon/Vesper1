function escapeCoverXml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function hashCoverSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function wrapCoverLines(rawTitle: string): string[] {
  const cleaned = rawTitle
    .replace(/\s*\((?:GBA|NES|N64|SNES|DS)\)\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim() || rawTitle.trim();
  const words = cleaned.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const candidate = cur ? `${cur} ${w}` : w;
    if (candidate.length <= 18) {
      cur = candidate;
    } else {
      if (cur) lines.push(cur);
      cur = w;
      if (lines.length === 1 && cur.length > 18) {
        cur = `${cur.slice(0, 17)}…`;
        break;
      }
    }
  }
  if (cur && lines.length < 2) lines.push(cur);
  if (lines.length > 2) lines.length = 2;
  return lines;
}

export function renderGameCoverSvg(opts: {
  slug: string;
  title: string;
  category: string;
  badge: string;
}): string {
  const key = `${opts.slug} ${opts.title}`.toLowerCase();
  const seed = hashCoverSeed(`${opts.slug}:${opts.title}`);

  type Palette = { bg1: string; bg2: string; accent: string; glow: string; rim: string };
  const palettes: Palette[] = [
    { bg1: "#2d1238", bg2: "#100818", accent: "#f472b6", glow: "#c084fc", rim: "#fbcfe8" },
    { bg1: "#0f2747", bg2: "#07101f", accent: "#38bdf8", glow: "#6366f1", rim: "#bae6fd" },
    { bg1: "#3b1419", bg2: "#14070b", accent: "#ef4444", glow: "#fb923c", rim: "#fecaca" },
    { bg1: "#0e312a", bg2: "#061412", accent: "#34d399", glow: "#2dd4bf", rim: "#a7f3d0" },
    { bg1: "#352110", bg2: "#140c06", accent: "#fbbf24", glow: "#f97316", rim: "#fde68a" },
    { bg1: "#211d49", bg2: "#0b0a1d", accent: "#a78bfa", glow: "#ec4899", rim: "#ddd6fe" },
  ];

  let pal = palettes[seed % palettes.length];
  let motif = "";

  if (/emerald|pokemon/.test(key)) {
    pal = { bg1: "#0c3b2a", bg2: "#051711", accent: "#34d399", glow: "#10b981", rim: "#a7f3d0" };
    motif = `
      <polygon points="200,56 244,98 244,148 200,190 156,148 156,98" fill="#10b981" fill-opacity="0.28" stroke="#6ee7b7" stroke-width="3"/>
      <polygon points="200,74 228,104 228,142 200,172 172,142 172,104" fill="#34d399" fill-opacity="0.55" stroke="#ecfdf5" stroke-width="2"/>
      <line x1="156" y1="123" x2="244" y2="123" stroke="#ecfdf5" stroke-width="4" stroke-opacity="0.75"/>
      <circle cx="200" cy="123" r="14" fill="#064e3b" stroke="#ecfdf5" stroke-width="3.5"/>
      <circle cx="200" cy="123" r="5" fill="#a7f3d0"/>`;
  } else if (/mario kart/.test(key)) {
    pal = { bg1: "#3c1322", bg2: "#120713", accent: "#ef4444", glow: "#facc15", rim: "#fde047" };
    motif = `
      <circle cx="200" cy="122" r="52" fill="#18181b" stroke="#f8fafc" stroke-width="6"/>
      <circle cx="200" cy="122" r="34" fill="#27272a" stroke="#ef4444" stroke-width="4"/>
      <circle cx="200" cy="122" r="14" fill="#facc15"/>
      <path d="M166 122 L148 122 M252 122 L234 122 M200 70 L200 88 M200 156 L200 174" stroke="#f8fafc" stroke-width="4" stroke-linecap="round"/>`;
  } else if (/mario|mari0/.test(key)) {
    pal =
      seed % 2 === 0
        ? { bg1: "#451319", bg2: "#14070b", accent: "#ef4444", glow: "#f59e0b", rim: "#fecaca" }
        : { bg1: "#182854", bg2: "#090f24", accent: "#f87171", glow: "#38bdf8", rim: "#fde047" };
    motif = `
      <path d="M144 128 C144 84 256 84 256 128 Z" fill="#ef4444" stroke="#fecaca" stroke-width="3"/>
      <path d="M138 128 Q200 118 266 134 Q256 148 144 142 Z" fill="#b91c1c"/>
      <circle cx="200" cy="105" r="20" fill="#ffffff"/>
      <path d="M189 114 L189 96 L200 107 L211 96 L211 114" fill="none" stroke="#dc2626" stroke-width="4.5" stroke-linejoin="round" stroke-linecap="round"/>`;
  } else if (/donkey kong/.test(key)) {
    pal = { bg1: "#42210b", bg2: "#140b05", accent: "#f59e0b", glow: "#ef4444", rim: "#fde68a" };
    motif = `
      <rect x="156" y="72" width="88" height="100" rx="22" fill="#92400e" stroke="#f59e0b" stroke-width="3.5"/>
      <line x1="158" y1="96" x2="242" y2="96" stroke="#fde68a" stroke-width="5"/>
      <line x1="158" y1="148" x2="242" y2="148" stroke="#fde68a" stroke-width="5"/>
      <text x="200" y="131" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="900" font-size="26" fill="#fef3c7">DK</text>`;
  } else if (/sonic/.test(key)) {
    pal = { bg1: "#102e63", bg2: "#061026", accent: "#38bdf8", glow: "#facc15", rim: "#bae6fd" };
    motif = `
      <circle cx="200" cy="122" r="46" fill="none" stroke="#facc15" stroke-width="12"/>
      <circle cx="200" cy="122" r="46" fill="none" stroke="#fef08a" stroke-width="3" stroke-dasharray="22 14"/>
      <polygon points="154,104 128,116 150,126 124,142 158,144" fill="#38bdf8"/>`;
  } else if (/portal/.test(key)) {
    pal = { bg1: "#11253a", bg2: "#080d18", accent: "#38bdf8", glow: "#f97316", rim: "#e0f2fe" };
    motif = `
      <ellipse cx="164" cy="124" rx="22" ry="44" fill="#0284c7" fill-opacity="0.28" stroke="#38bdf8" stroke-width="5"/>
      <ellipse cx="236" cy="124" rx="22" ry="44" fill="#ea580c" fill-opacity="0.28" stroke="#fb923c" stroke-width="5"/>
      <rect x="184" y="108" width="32" height="32" rx="4" fill="#e2e8f0" stroke="#94a3b8" stroke-width="2.5"/>
      <circle cx="200" cy="124" r="6" fill="#f472b6"/>`;
  } else if (/bloxorz/.test(key)) {
    pal = { bg1: "#2c1e16", bg2: "#0e0a08", accent: "#f97316", glow: "#fbbf24", rim: "#fed7aa" };
    motif = `
      <polygon points="200,72 246,96 200,120 154,96" fill="#fb923c" stroke="#fed7aa" stroke-width="2.5"/>
      <polygon points="154,96 200,120 200,174 154,150" fill="#c2410c" stroke="#fed7aa" stroke-width="2.5"/>
      <polygon points="246,96 200,120 200,174 246,150" fill="#ea580c" stroke="#fed7aa" stroke-width="2.5"/>`;
  } else if (/2048/.test(key)) {
    pal = { bg1: "#3a2a0b", bg2: "#130f06", accent: "#facc15", glow: "#f59e0b", rim: "#fef08a" };
    motif = `
      <rect x="148" y="72" width="48" height="48" rx="9" fill="#fde047"/>
      <rect x="204" y="72" width="48" height="48" rx="9" fill="#fb923c"/>
      <rect x="148" y="128" width="48" height="48" rx="9" fill="#f59e0b"/>
      <rect x="204" y="128" width="48" height="48" rx="9" fill="#ef4444"/>
      <text x="172" y="104" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="900" font-size="22" fill="#422006">2</text>
      <text x="228" y="104" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="900" font-size="22" fill="#ffffff">0</text>
      <text x="172" y="160" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="900" font-size="22" fill="#ffffff">4</text>
      <text x="228" y="160" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="900" font-size="22" fill="#ffffff">8</text>`;
  } else if (/fireboy|watergirl/.test(key)) {
    const isCrystal = /crystal/.test(key);
    const isForest = /forest/.test(key);
    const isIce = /ice/.test(key);
    pal = isCrystal
      ? { bg1: "#2b1644", bg2: "#0d0819", accent: "#c084fc", glow: "#38bdf8", rim: "#e9d5ff" }
      : isForest
        ? { bg1: "#113322", bg2: "#07130d", accent: "#4ade80", glow: "#fb923c", rim: "#bbf7d0" }
        : isIce
          ? { bg1: "#0f2e49", bg2: "#07121e", accent: "#7dd3fc", glow: "#f97316", rim: "#e0f2fe" }
          : { bg1: "#3b2c10", bg2: "#130f07", accent: "#fde047", glow: "#38bdf8", rim: "#fef9c3" };
    motif = `
      <path d="M168 164 C144 164 142 132 162 110 C164 94 176 80 174 68 C192 84 196 104 190 116 C198 106 202 126 196 144 C192 158 182 164 168 164 Z" fill="#f97316" stroke="#fed7aa" stroke-width="2.5"/>
      <path d="M234 74 C252 104 260 124 260 140 C260 156 248 166 234 166 C220 166 208 156 208 140 C208 124 216 104 234 74 Z" fill="#38bdf8" stroke="#bae6fd" stroke-width="2.5"/>`;
  } else if (/earn to die/.test(key)) {
    const variant = /2012 part 2/.test(key) ? 3 : /2012/.test(key) ? 2 : /2/.test(key) ? 1 : 0;
    const accents = ["#fb923c", "#ef4444", "#eab308", "#f43f5e"];
    pal = { bg1: "#3b1c0e", bg2: "#120906", accent: accents[variant], glow: "#fbbf24", rim: "#fed7aa" };
    motif = `
      <path d="M132 140 L152 104 L214 104 L244 124 L268 128 L264 148 L132 148 Z" fill="#3f3f46" stroke="${accents[variant]}" stroke-width="3"/>
      <circle cx="164" cy="152" r="19" fill="#18181b" stroke="#f4f4f5" stroke-width="4"/>
      <circle cx="238" cy="152" r="19" fill="#18181b" stroke="#f4f4f5" stroke-width="4"/>
      <circle cx="164" cy="152" r="7" fill="${accents[variant]}"/>
      <circle cx="238" cy="152" r="7" fill="${accents[variant]}"/>
      <polygon points="244,104 276,94 262,118" fill="#fbbf24"/>`;
  } else if (/nyan cat/.test(key)) {
    pal = { bg1: "#12214f", bg2: "#05091d", accent: "#f472b6", glow: "#38bdf8", rim: "#fbcfe8" };
    motif = `
      <rect x="116" y="98" width="70" height="8" fill="#ef4444"/>
      <rect x="116" y="106" width="70" height="8" fill="#fb923c"/>
      <rect x="116" y="114" width="70" height="8" fill="#facc15"/>
      <rect x="116" y="122" width="70" height="8" fill="#4ade80"/>
      <rect x="116" y="130" width="70" height="8" fill="#38bdf8"/>
      <rect x="116" y="138" width="70" height="8" fill="#a855f7"/>
      <rect x="176" y="96" width="66" height="50" rx="10" fill="#fde68a"/>
      <rect x="183" y="102" width="52" height="38" rx="7" fill="#f472b6"/>
      <circle cx="242" cy="126" r="18" fill="#94a3b8"/>
      <circle cx="237" cy="123" r="3" fill="#0f172a"/>
      <circle cx="249" cy="123" r="3" fill="#0f172a"/>`;
  } else if (/shark/.test(key)) {
    const isMiami = /miami/.test(key);
    pal = isMiami
      ? { bg1: "#143547", bg2: "#07111d", accent: "#2dd4bf", glow: "#f472b6", rim: "#99f6e4" }
      : { bg1: "#192647", bg2: "#080d1a", accent: "#60a5fa", glow: "#f43f5e", rim: "#bfdbfe" };
    motif = `
      <path d="M168 148 Q186 78 228 74 Q212 114 234 148 Z" fill="#94a3b8" stroke="#f8fafc" stroke-width="3"/>
      <path d="M126 150 Q150 138 174 150 Q198 162 222 150 Q246 138 274 150" fill="none" stroke="${pal.accent}" stroke-width="5" stroke-linecap="round"/>`;
  } else if (/chess/.test(key)) {
    pal = { bg1: "#1f2437", bg2: "#0b0d15", accent: "#e2e8f0", glow: "#818cf8", rim: "#f8fafc" };
    motif = `
      <rect x="150" y="72" width="100" height="100" rx="14" fill="#1e293b" stroke="#94a3b8" stroke-width="2.5"/>
      <path d="M180 156 L224 156 L218 134 C216 118 228 106 222 92 C214 82 192 86 184 98 L174 114 L188 120 L196 112 C194 128 182 138 180 156 Z" fill="#f8fafc"/>`;
  } else if (/blackjack/.test(key)) {
    pal = { bg1: "#103524", bg2: "#06140d", accent: "#4ade80", glow: "#ef4444", rim: "#f8fafc" };
    motif = `
      <g transform="rotate(-10 186 122)"><rect x="158" y="80" width="54" height="80" rx="8" fill="#f8fafc" stroke="#cbd5e1" stroke-width="2"/></g>
      <g transform="rotate(8 214 122)"><rect x="188" y="80" width="54" height="80" rx="8" fill="#ffffff" stroke="#e2e8f0" stroke-width="2"/><text x="215" y="130" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="900" font-size="30" fill="#111827">21</text></g>`;
  } else if (/doom|wolfenstein|contra|commando|goldeneye|wasted sky|synj/.test(key)) {
    pal = { bg1: "#421114", bg2: "#130608", accent: "#ef4444", glow: "#f59e0b", rim: "#fecaca" };
    motif = `
      <circle cx="200" cy="122" r="46" fill="none" stroke="#ef4444" stroke-width="4" stroke-dasharray="18 10"/>
      <circle cx="200" cy="122" r="24" fill="none" stroke="#fca5a5" stroke-width="2.5"/>
      <line x1="200" y1="66" x2="200" y2="96" stroke="#fef2f2" stroke-width="3.5"/>
      <line x1="200" y1="148" x2="200" y2="178" stroke="#fef2f2" stroke-width="3.5"/>
      <line x1="144" y1="122" x2="174" y2="122" stroke="#fef2f2" stroke-width="3.5"/>
      <line x1="226" y1="122" x2="256" y2="122" stroke="#fef2f2" stroke-width="3.5"/>
      <circle cx="200" cy="122" r="5" fill="#facc15"/>`;
  } else if (/papa|pastaria/.test(key)) {
    pal = { bg1: "#421e10", bg2: "#170a06", accent: "#fbbf24", glow: "#ef4444", rim: "#fef3c7" };
    motif = `
      <path d="M168 118 C154 114 154 90 172 86 C178 70 222 70 228 86 C246 90 246 114 232 118 L230 144 L170 144 Z" fill="#ffffff" stroke="#fde68a" stroke-width="2.5"/>
      <rect x="168" y="144" width="64" height="14" rx="4" fill="#ef4444"/>`;
  } else if (/batman|watchmen/.test(key)) {
    pal = { bg1: "#252136", bg2: "#0a0910", accent: "#facc15", glow: "#818cf8", rim: "#fef08a" };
    motif = `
      <ellipse cx="200" cy="122" rx="56" ry="38" fill="#facc15"/>
      <path d="M160 122 Q178 96 192 112 L200 94 L208 112 Q222 96 240 122 Q222 134 212 126 L200 144 L188 126 Q178 134 160 122 Z" fill="#09090b"/>`;
  } else if (/street fighter|mortal kombat|punch out|wwf|bloody rage|hobo|dad n|electricman|color combat/.test(key)) {
    pal = { bg1: "#3d122d", bg2: "#11060f", accent: "#f43f5e", glow: "#facc15", rim: "#fecdd3" };
    motif = `
      <polygon points="212,68 172,126 198,126 186,174 230,114 202,114" fill="#facc15" stroke="#fef08a" stroke-width="2.5"/>
      <circle cx="200" cy="122" r="50" fill="none" stroke="#f43f5e" stroke-width="3" stroke-opacity="0.6"/>`;
  } else if (/minicraft|voxel/.test(key)) {
    pal = { bg1: "#14351e", bg2: "#061209", accent: "#4ade80", glow: "#a3e635", rim: "#dcfce7" };
    motif = `
      <rect x="160" y="82" width="80" height="80" rx="10" fill="#78350f" stroke="#bbf7d0" stroke-width="2.5"/>
      <path d="M160 82 H240 V106 L226 114 L214 104 L200 116 L186 104 L172 114 L160 106 Z" fill="#22c55e"/>`;
  } else if (/dinosaur|duck|fly guy|yeti|pingu/.test(key)) {
    pal = { bg1: "#142c44", bg2: "#07101b", accent: "#38bdf8", glow: "#fde047", rim: "#e0f2fe" };
    motif = `
      <path d="M150 132 C164 100 198 86 234 94 C218 112 222 126 244 128 C218 148 184 156 150 132 Z" fill="#38bdf8" stroke="#e0f2fe" stroke-width="3"/>
      <circle cx="212" cy="108" r="4" fill="#0f172a"/>`;
  } else if (/nba|mini putt|apple shooter/.test(key)) {
    pal = { bg1: "#3b1c0e", bg2: "#120906", accent: "#fb923c", glow: "#4ade80", rim: "#fed7aa" };
    motif = `
      <circle cx="200" cy="122" r="42" fill="#ea580c" stroke="#fed7aa" stroke-width="3"/>
      <path d="M158 122 H242 M200 80 V164 M170 92 Q200 122 170 152 M230 92 Q200 122 230 152" fill="none" stroke="#431407" stroke-width="3"/>`;
  } else if (/prison|diamond/.test(key)) {
    pal = { bg1: "#112f42", bg2: "#06111a", accent: "#38bdf8", glow: "#a5f3fc", rim: "#ecfeff" };
    motif = `
      <polygon points="174,84 226,84 248,112 200,166 152,112" fill="#38bdf8" fill-opacity="0.7" stroke="#ecfeff" stroke-width="3"/>
      <line x1="152" y1="112" x2="248" y2="112" stroke="#ecfeff" stroke-width="2.5"/>
      <polyline points="174,84 200,112 226,84" fill="none" stroke="#ecfeff" stroke-width="2"/>`;
  } else {
    motif = `
      <polygon points="200,72 246,98 246,146 200,172 154,146 154,98" fill="${pal.accent}" fill-opacity="0.24" stroke="${pal.rim}" stroke-width="3"/>
      <polygon points="186,102 226,122 186,142" fill="${pal.rim}"/>`;
  }

  const lines = wrapCoverLines(opts.title);
  const badgeText = escapeCoverXml(opts.badge.slice(0, 8));
  const categoryText = escapeCoverXml(opts.category.slice(0, 22));
  const line1 = escapeCoverXml(lines[0] || opts.title);
  const line2 = lines[1] ? escapeCoverXml(lines[1]) : "";
  const titleY1 = line2 ? 236 : 252;
  const gradId = `g_${seed.toString(36)}`;
  const glowId = `r_${seed.toString(36)}`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="400" height="300">
  <defs>
    <linearGradient id="${gradId}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${pal.bg1}"/>
      <stop offset="100%" stop-color="${pal.bg2}"/>
    </linearGradient>
    <radialGradient id="${glowId}" cx="50%" cy="40%" r="55%">
      <stop offset="0%" stop-color="${pal.glow}" stop-opacity="0.42"/>
      <stop offset="100%" stop-color="${pal.bg2}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="scrim_${seed.toString(36)}" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#05040a" stop-opacity="0"/>
      <stop offset="55%" stop-color="#05040a" stop-opacity="0.72"/>
      <stop offset="100%" stop-color="#05040a" stop-opacity="0.96"/>
    </linearGradient>
  </defs>
  <rect width="400" height="300" fill="url(#${gradId})"/>
  <rect width="400" height="300" fill="url(#${glowId})"/>
  <g opacity="0.14" stroke="#ffffff" stroke-width="1">
    <line x1="0" y1="60" x2="400" y2="60"/>
    <line x1="0" y1="120" x2="400" y2="120"/>
    <line x1="0" y1="180" x2="400" y2="180"/>
    <line x1="80" y1="0" x2="80" y2="210"/>
    <line x1="160" y1="0" x2="160" y2="210"/>
    <line x1="240" y1="0" x2="240" y2="210"/>
    <line x1="320" y1="0" x2="320" y2="210"/>
  </g>
  <circle cx="200" cy="122" r="66" fill="${pal.accent}" fill-opacity="0.12" stroke="${pal.accent}" stroke-opacity="0.32" stroke-width="1.5"/>
  ${motif}
  <rect x="0" y="164" width="400" height="136" fill="url(#scrim_${seed.toString(36)})"/>
  <rect x="18" y="16" width="${Math.max(54, badgeText.length * 9 + 20)}" height="24" rx="12" fill="#09080f" fill-opacity="0.72" stroke="${pal.accent}" stroke-opacity="0.65" stroke-width="1"/>
  <text x="${18 + Math.max(54, badgeText.length * 9 + 20) / 2}" y="32" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-weight="700" font-size="11" letter-spacing="1.2" fill="${pal.rim}">${badgeText}</text>
  <text x="200" y="${titleY1}" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-weight="800" font-size="22" fill="#ffffff">${line1}</text>
  ${line2 ? `<text x="200" y="262" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-weight="800" font-size="22" fill="#ffffff">${line2}</text>` : ""}
  <text x="200" y="284" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-weight="600" font-size="11" letter-spacing="0.6" fill="#cbd5e1" fill-opacity="0.82">${categoryText}</text>
</svg>`;
}
