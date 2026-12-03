import type { Raw55GmsEntry } from "./types.ts";

export function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/&/g, "and")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "game"
  );
}

export function classifyGame(name: string, folder: string): string {
  const hay = `${name} ${folder}`.toLowerCase();

  if (
    /(race|racer|racing|drift|car|moto|bike|truck|rally|polytrack|drive|driving|parking|highway|stunt|speed|hill climb|offroad|kart|wheelie|monster track|snow plow|escape road)/.test(
      hay,
    )
  ) {
    return "Racing & Driving";
  }

  if (
    /(soccer|football|basket|bowl|tennis|golf|volley|pingpong|baseball|hockey|boxing|wrestle|pool|8 ball|penalty|skate|ski|snowboard|archery|billiard|fifa|nfl|nba)/.test(
      hay,
    )
  ) {
    return "Sports";
  }

  if (
    /(2048|chess|wordle|sudoku|tetris|sandtris|sandtrix|stack|merge|tower|defense|bloons|btd|pvz|kingdom|stateio|territorial|minesweeper|cut the rope|sort|screw|match|mahjong|solitaire|checkers|riddle|thereisnogame|there is no game|puzzle|brain|quiz|who is|block|hexa)/.test(
      hay,
    )
  ) {
    return "Puzzle & Strategy";
  }

  if (
    /(shoot|sniper|gun|bullet|war|battle|zombie|doom|ultrakill|shellshock|1v1|krunker|combat|rooftop|tank|pirate|ninja|fighter|sword|archer|ragdoll|superhot|time shooter|counter|strike|recoil|temple of boom|templeofboom|halo|call of)/.test(
      hay,
    )
  ) {
    return "Shooter & Combat";
  }

  if (
    /(run|slope|vex|ovo|geometry|dash|mario|subway|temple|parkour|climb|jump|flappy|bunny|stickman|hook|tunnel|space waves|duck life|fireboy|fancy pants|rolling|ball|bouncy|glide|swing|flappy)/.test(
      hay,
    )
  ) {
    return "Platformer & Runner";
  }

  if (
    /(clicker|tycoon|idle|mart|hotel|papa|pizza|burger|cookie|craft|minecraft|eagler|sandbox|factory|farm|bitlife|life|simulator|zoo|fishing|cleaner|paperclips|alchemy|shop|restaurant|cooking)/.test(
      hay,
    )
  ) {
    return "Simulation & Idle";
  }

  return "Action & Arcade";
}

export function resolve55GmsPlayUrl(raw: Raw55GmsEntry): {
  playUrl: string;
  folder: string;
  isExternal: boolean;
  externalUrl?: string;
} {
  if (raw.usesProxy) {
    return {
      playUrl: "",
      folder: slugify(raw.name),
      isExternal: true,
      externalUrl: raw.url,
    };
  }

  if (raw.url && raw.url.startsWith("/misc/play/")) {
    const queryIndex = raw.url.indexOf("?");
    const params = new URLSearchParams(
      queryIndex >= 0 ? raw.url.slice(queryIndex + 1) : "",
    );
    const link = (params.get("link") || "").replace(/^\/+|\/+$/g, "");
    const [linkPath, linkQuery] = link.split(/\?(.*)/s);
    const cleanPath = (linkPath || "").replace(/^\/+|\/+$/g, "");
    const lastPart = cleanPath.split("/").pop() || "";
    const targetPath = `/misc/${cleanPath}${lastPart.includes(".") ? "" : "/index.html"}${linkQuery ? `?${linkQuery}` : ""}`;
    const folder = cleanPath.split("/")[0] || slugify(raw.name);
    return { playUrl: targetPath, folder, isExternal: false };
  }

  if (raw.author && !raw.url) {
    const parts = (raw.image || "").split("/").filter(Boolean);
    const gameLink =
      parts.length >= 2 ? parts[parts.length - 2] : slugify(raw.name);
    return {
      playUrl: `/misc/${gameLink}/index.html`,
      folder: gameLink,
      isExternal: false,
    };
  }

  if (raw.url && raw.url.startsWith("/misc/")) {
    const [p, q] = raw.url.split(/\?(.*)/s);
    const clean = p.endsWith("/") ? `${p}index.html` : p;
    const folder =
      clean.replace(/^\/misc\//, "").split("/")[0] || slugify(raw.name);
    return {
      playUrl: `${clean}${q ? `?${q}` : ""}`,
      folder,
      isExternal: false,
    };
  }

  if (raw.url && /^https?:\/\//i.test(raw.url)) {
    return {
      playUrl: "",
      folder: slugify(raw.name),
      isExternal: true,
      externalUrl: raw.url,
    };
  }

  return {
    playUrl: "",
    folder: slugify(raw.name),
    isExternal: true,
    externalUrl: raw.url,
  };
}

export function canonicalGameKey(rawName: string): string {
  const cleaned = rawName
    .replace(/&amp;/gi, " and ")
    .replace(/&#39;|&apos;/gi, "")
    .toLowerCase()
    .replace(/\((flash|html5?|ruffle|web|old|new|remastered)\)/gi, " ")
    .replace(/['’`]/g, "")
    .replace(/^the\s+/i, "")
    .replace(/&/g, " and ")
    .replace(/\./g, " ")
    .replace(/[_-]+/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const aliases: Record<string, string> = {
    "bloons tower defense": "bloonstd",
    "bloons tower defense 1": "bloonstd",
    btd: "bloonstd",
    "moto x3m 2": "motox3m2",
    "moto x3m 3": "motox3m3",
    "moto x3m 4 winter": "motox3mwinter",
    "moto x3m 5 pool party": "motox3mpoolparty",
    "moto x3m 6 spooky land": "motox3mspooky",
    "moto x3m spooky land": "motox3mspooky",
    fnaf: "fivenightsatfreddys",
    "fnaf 1": "fivenightsatfreddys",
    "fnaf 2": "fivenightsatfreddys2",
    "fnaf 3": "fivenightsatfreddys3",
    "fnaf 4": "fivenightsatfreddys4",
    adofai: "adanceoffireandice",
  };
  const resolved = (aliases[cleaned] || cleaned).replace(/\s+/g, "");
  return aliases[resolved] || resolved;
}

export function inferCoverPlatformBadge(name: string, playUrl: string): string {
  const m = /\((GBA|NES|N64|SNES|DS)\)/i.exec(name);
  if (m) {
    const tag = m[1].toUpperCase();
    return tag === "DS" ? "NDS" : tag;
  }
  if (
    playUrl.includes("/api/flash-player") ||
    playUrl.includes("/_flash/") ||
    playUrl.includes("/_ellieeet/")
  ) {
    return "FLASH";
  }
  return "ARCADE";
}
