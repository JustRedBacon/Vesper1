import type { Express, NextFunction, Request, Response } from "express";
import fs from "node:fs";
import path from "node:path";
import {
  getCatalog,
  getCategoryCounts,
  getRawCatalog,
  getSourceCounts,
  recordGamePlay,
} from "./catalog.ts";
import { renderGameCoverSvg } from "./covers.ts";
import {
  CLEAN_AD_JS_SHIM,
  CLEAN_SAVE_SHIM,
  CLEAN_SCRIPT_JS_SHIM,
  CLEAN_SDK_SHIM,
  VESPER_LOADER_CSS,
  rewriteGameHtml,
} from "./shims.ts";
import { MONKEY_MART_MOD_SCRIPT } from "./monkeyMartMod.ts";
import {
  ASSETS_CDN_BASE,
  IS_VERCEL,
  REPO_RAW_BASE,
  fetchRepoText,
  getMimeType,
  streamUpstream,
} from "./upstream.ts";

async function serveRepoProxyAsset(
  repoSlug: string,
  branch: string,
  relPath: string,
  req: Request,
  res: Response,
  htmlTransform?: (html: string) => string,
): Promise<boolean> {
  const cleanRel = relPath.replace(/^\/+/, "");
  const mirrors = [
    `https://cdn.jsdelivr.net/gh/${repoSlug}@${branch}/${cleanRel}`,
    `https://fastly.jsdelivr.net/gh/${repoSlug}@${branch}/${cleanRel}`,
    `https://gcore.jsdelivr.net/gh/${repoSlug}@${branch}/${cleanRel}`,
    `https://raw.githubusercontent.com/${repoSlug}/${branch}/${cleanRel}`,
  ];
  const isHtml = /\.html?$/i.test(cleanRel);
  if (isHtml) {
    for (const mirrorUrl of mirrors) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12_000);
      try {
        const upstream = await fetch(mirrorUrl, { signal: controller.signal });
        clearTimeout(timer);
        if (!upstream.ok) continue;
        const body = await upstream.text();
        const finalHtml = rewriteGameHtml(htmlTransform ? htmlTransform(body) : body);
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Cache-Control", "public, max-age=600");
        res.status(200).send(finalHtml);
        return true;
      } catch {
        clearTimeout(timer);
      }
    }
    return false;
  }

  const mime = getMimeType(cleanRel);
  for (const mirrorUrl of mirrors) {
    const ok = await streamUpstream(mirrorUrl, req, res, mime);
    if (ok) return true;
    if (res.headersSent) return true;
  }
  return false;
}

export function registerGameRoutes(
  app: Express,
  options: { isProduction: boolean; distDir: string },
) {
  const { isProduction, distDir } = options;

  app.get("/api/game-cover/:slug.svg", (req: Request, res: Response) => {
    const rawSlug =
      String(req.params.slug || "game")
        .replace(/[^a-zA-Z0-9_-]/g, "")
        .slice(0, 80) || "game";
    const title =
      typeof req.query.t === "string" && req.query.t.trim()
        ? req.query.t.trim().slice(0, 80)
        : rawSlug.replace(/-/g, " ");
    const category =
      typeof req.query.c === "string" && req.query.c.trim()
        ? req.query.c.trim().slice(0, 40)
        : "Arcade Classic";
    const badge =
      typeof req.query.b === "string" && req.query.b.trim()
        ? req.query.b.trim().slice(0, 12)
        : "ARCADE";

    const svg = renderGameCoverSvg({ slug: rawSlug, title, category, badge });
    res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=86400");
    return res.status(200).send(svg);
  });

  // Real web-searched game icon/cover lookup (non-AI) for games without a repo thumbnail
  app.get("/api/game-icon", async (req: Request, res: Response) => {
    const rawQuery = typeof req.query.q === "string" ? req.query.q : "";
    const cleanQuery = rawQuery
      .replace(/[^\p{L}\p{N}\s:&'!-]/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80);

    if (!cleanQuery) {
      return res.status(400).json({ error: "Missing game title query" });
    }

    const searchPhrase = `${cleanQuery} game icon cover`;
    const candidates = [
      `https://tse1.mm.bing.net/th?q=${encodeURIComponent(searchPhrase)}&w=480&h=300&c=7&rs=1&p=0&dpr=1&pid=1.7&mkt=en-US&adlt=strict`,
      `https://tse2.mm.bing.net/th?q=${encodeURIComponent(`${cleanQuery} video game`)}&w=480&h=300&c=7&rs=1&p=0&dpr=1&pid=1.7&mkt=en-US&adlt=strict`,
    ];

    for (const url of candidates) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7_000);
      try {
        const upstream = await fetch(url, {
          signal: controller.signal,
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
          },
        });
        clearTimeout(timer);
        if (!upstream.ok) continue;
        const ct = upstream.headers.get("content-type") || "";
        if (!ct.startsWith("image/")) continue;
        const buf = Buffer.from(await upstream.arrayBuffer());
        if (buf.length < 400) continue;
        res.setHeader("Content-Type", ct);
        res.setHeader(
          "Cache-Control",
          "public, max-age=604800, s-maxage=604800, stale-while-revalidate=86400",
        );
        return res.status(200).send(buf);
      } catch {
        clearTimeout(timer);
      }
    }

    return res.status(404).end();
  });

  app.get("/api/games", async (req: Request, res: Response) => {
    try {
      const games = await getCatalog();
      const hostedGames = games.filter((g) => !g.isExternal);
      const categories = getCategoryCounts(hostedGames);
      const sources = getSourceCounts(hostedGames);

      const q = String(req.query.q || "").trim().toLowerCase();
      const category = String(req.query.category || "All");
      const source = String(req.query.source || "all").toLowerCase();
      const includeExternal = req.query.includeExternal === "1";

      let filtered = includeExternal ? games : hostedGames;
      if (source && source !== "all") {
        filtered = filtered.filter((g) => g.source === source);
      }
      if (category && category !== "All") {
        filtered = filtered.filter((g) => g.category === category);
      }
      if (q) {
        filtered = filtered.filter(
          (g) =>
            g.name.toLowerCase().includes(q) ||
            g.slug.replace(/-/g, " ").toLowerCase().includes(q),
        );
      }

      res.json({
        games: filtered,
        total: games.length,
        hostedCount: hostedGames.length,
        categories,
        sources,
        sourceRepo: "catalog-v3",
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to load catalog";
      res.status(502).json({ error: message });
    }
  });

  app.get("/api/games/:slug", async (req: Request, res: Response) => {
    try {
      const games = await getCatalog();
      const game = games.find((g) => g.slug === req.params.slug);
      if (!game) {
        return res.status(404).json({ error: "Game not found" });
      }
      const related = games
        .filter(
          (g) =>
            !g.isExternal &&
            g.slug !== game.slug &&
            g.category === game.category,
        )
        .slice(0, 6);
      res.json({ game, related });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to load game";
      res.status(502).json({ error: message });
    }
  });

  app.post("/api/games/:slug/play", async (req: Request, res: Response) => {
    const slug = String(req.params.slug || "");
    if (!slug) return res.status(400).json({ error: "Missing slug" });
    const plays = recordGamePlay(slug);
    res.json({ slug, plays });
  });

  // Same-origin Game Assets CDN Proxy
  app.use(
    "/_assets_cdn",
    async (req: Request, res: Response, next: NextFunction) => {
      if (req.method !== "GET" && req.method !== "HEAD") return next();
      const rel = req.path.replace(/^\/+/, "");
      if (!rel || rel.includes("..")) return next();
      const slashIdx = rel.indexOf("/");
      if (slashIdx <= 0) return next();

      const commit = rel.slice(0, slashIdx);
      const filePath = rel.slice(slashIdx + 1);
      const mime = getMimeType(filePath);

      const mirrors = [
        `https://cdn.jsdelivr.net/gh/55gms/assets@${commit}/${filePath}`,
        `https://fastly.jsdelivr.net/gh/55gms/assets@${commit}/${filePath}`,
        `https://gcore.jsdelivr.net/gh/55gms/assets@${commit}/${filePath}`,
        `https://raw.githubusercontent.com/55gms/assets/${commit}/${filePath}`,
      ];

      for (const target of mirrors) {
        const ok = await streamUpstream(target, req, res, mime);
        if (ok) return;
        if (res.headersSent) return;
      }
      next();
    },
  );

  // Core Game Hosting Routes (/misc/*, /assets/*, /img/*)
  app.get("/assets/json/load/g.json", async (_req: Request, res: Response) => {
    try {
      const raw = await getRawCatalog();
      const rewritten = raw.map((item) => ({
        ...item,
        image:
          typeof item.image === "string"
            ? item.image.replace(
                /^https:\/\/cdn\.jsdelivr\.net\/gh\/55gms\/assets@/i,
                "/_assets_cdn/",
              )
            : item.image,
      }));
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=300");
      res.json(rewritten);
    } catch {
      res.status(502).json({ error: "Catalog unavailable" });
    }
  });

  app.get("/assets/js/script.js", (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(CLEAN_SCRIPT_JS_SHIM);
  });

  app.get("/assets/js/ad.js", (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(CLEAN_AD_JS_SHIM);
  });

  app.get("/assets/js/sdk-shim.js", (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(CLEAN_SDK_SHIM);
  });

  app.get("/assets/js/save-shim.js", (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(CLEAN_SAVE_SHIM);
  });

  app.get("/assets/js/monkey-mart-mod.js", (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=300");
    res.send(MONKEY_MART_MOD_SCRIPT);
  });

  app.get("/assets/css/loader-ui.css", (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "text/css; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(VESPER_LOADER_CSS);
  });

  app.use("/assets", async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const rel = req.path.replace(/^\/+/, "");
    if (!rel || rel.includes("..")) return next();

    if (isProduction && !IS_VERCEL) {
      const localDistAsset = path.join(distDir, "assets", rel);
      if (
        fs.existsSync(localDistAsset) &&
        fs.statSync(localDistAsset).isFile()
      ) {
        return next();
      }
    }

    const mime = getMimeType(rel);
    if (
      mime.startsWith("text/") ||
      mime.includes("javascript") ||
      mime.includes("json")
    ) {
      const fetched = await fetchRepoText(`assets/${rel}`, mime);
      if (fetched) {
        res.setHeader("Content-Type", fetched.contentType);
        res.setHeader("Cache-Control", "public, max-age=3600");
        return res.status(200).send(fetched.body);
      }
      return next();
    }

    const ok = await streamUpstream(
      `${REPO_RAW_BASE}/assets/${rel}`,
      req,
      res,
      mime,
    );
    if (!ok && !res.headersSent) next();
  });

  app.use("/img", async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const rel = req.path.replace(/^\/+/, "");
    if (!rel || rel.includes("..")) return next();

    const ok = await streamUpstream(
      `${REPO_RAW_BASE}/img/${rel}`,
      req,
      res,
      getMimeType(rel),
    );
    if (!ok && !res.headersSent) next();
  });

  // Same-origin Flash Ruffle SWF Wrapper Player
  app.get("/api/flash-player", (req: Request, res: Response) => {
    const rawSrc = typeof req.query.src === "string" ? req.query.src.trim() : "";
    const rawTitle =
      typeof req.query.title === "string" ? req.query.title.trim().slice(0, 80) : "Flash Game";
    const allowedPrefix =
      rawSrc.startsWith("/_flash/") ||
      rawSrc.startsWith("/_ellieeet/") ||
      rawSrc.startsWith("/_chilibowl/") ||
      rawSrc.startsWith("/misc/");
    if (!allowedPrefix || rawSrc.includes("..") || /["'<>\\]/.test(rawSrc)) {
      return res.status(400).send("Invalid Flash game source.");
    }
    const safeTitle = rawTitle
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    const safeJsonSrc = JSON.stringify(rawSrc);

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    return res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0" />
  <title>${safeTitle}</title>
  <style>
    html, body, #stage { margin: 0; padding: 0; width: 100%; height: 100%; background: #09080f; overflow: hidden; display: flex; align-items: center; justify-content: center; }
    ruffle-player, ruffle-embed { width: 100% !important; height: 100% !important; display: block; }
  </style>
  <script src="/assets/js/save-shim.js"></script>
</head>
<body>
  <div id="stage"></div>
  <script src="https://cdn.jsdelivr.net/npm/@ruffle-rs/ruffle"></script>
  <script>
    window.RufflePlayer = window.RufflePlayer || {};
    window.RufflePlayer.config = { autoplay: "on", unmuteOverlay: "hidden", backgroundColor: "#09080f", letterbox: "on" };
    window.addEventListener("load", function () {
      var ruffle = window.RufflePlayer.newest();
      var player = ruffle.createPlayer();
      document.getElementById("stage").appendChild(player);
      player.load(${safeJsonSrc});
    });
  </script>
</body>
</html>`);
  });

  // CBGamesdev/chilibowlflash Game Proxy
  app.use("/_chilibowl", async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    let rel = req.path.replace(/^\/+/, "");
    if (!rel || rel.includes("..")) return next();
    if (rel.endsWith("/")) rel += "index.html";
    if (!path.extname(rel)) rel += "/index.html";
    if (rel.endsWith("ruffle.js")) {
      return res.redirect(302, "https://cdn.jsdelivr.net/npm/@ruffle-rs/ruffle");
    }

    const ok = await serveRepoProxyAsset("CBGamesdev/chilibowlflash", "main", rel, req, res, (html) =>
      html.replace(/<script\b[^>]*googlesyndication[^>]*>[\s\S]*?<\/script>/gi, ""),
    );
    if (!ok && !res.headersSent) next();
  });

  // Steve-Tech/Offline-Flash-Games SWF Proxy
  app.use("/_flash", async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const rel = req.path.replace(/^\/+/, "");
    if (!rel || rel.includes("..")) return next();
    const ok = await serveRepoProxyAsset(
      "Steve-Tech/Offline-Flash-Games",
      "master",
      `flash/games/${rel}`,
      req,
      res,
    );
    if (!ok && !res.headersSent) next();
  });

  // ellieeet123/ellieeet123.github.io Proxy
  app.use("/_ellieeet", async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const rel = req.path.replace(/^\/+/, "");
    if (!rel || rel.includes("..")) return next();
    const ok = await serveRepoProxyAsset("ellieeet123/ellieeet123.github.io", "main", rel, req, res);
    if (!ok && !res.headersSent) next();
  });

  // gn-math/covers same-origin cover proxy
  app.use("/_gn_covers", async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const rel = req.path.replace(/^\/+/, "");
    if (!rel || rel.includes("..")) return next();
    const ok = await serveRepoProxyAsset("gn-math/covers", "main", rel, req, res);
    if (!ok && !res.headersSent) next();
  });

  // gn-math/assets same-origin asset proxy
  app.use("/_gn_assets", async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const rel = req.path.replace(/^\/+/, "");
    if (!rel || rel.includes("..")) return next();
    const ok = await serveRepoProxyAsset("gn-math/assets", "main", rel, req, res);
    if (!ok && !res.headersSent) next();
  });

  // gn-math/html same-origin game proxy
  app.use("/_gn_html", async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    let rel = req.path.replace(/^\/+/, "");
    if (!rel || rel.includes("..")) return next();
    if (rel.endsWith("/")) rel += "index.html";
    const ok = await serveRepoProxyAsset("gn-math/html", "main", rel, req, res, (html) =>
      html
        .replace(/\{COVER_URL\}/g, "/_gn_covers")
        .replace(/\{HTML_URL\}/g, "/_gn_html")
        .replace(
          /https:\/\/cdn\.jsdelivr\.net\/gh\/gn-math\/assets@main\//gi,
          "/_gn_assets/",
        )
        .replace(
          /https:\/\/cdn\.jsdelivr\.net\/gh\/gn-math\/covers@main\//gi,
          "/_gn_covers/",
        )
        .replace(
          /https:\/\/cdn\.jsdelivr\.net\/gh\/gn-math\/html@main\//gi,
          "/_gn_html/",
        ),
    );
    if (!ok && !res.headersSent) next();
  });

  // a456pur/seraph same-origin game & thumbnail proxy
  app.use("/_seraph", async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    let rel = req.path.replace(/^\/+/, "");
    if (!rel || rel.includes("..")) return next();
    if (rel.endsWith("/")) rel += "index.html";
    if (!path.extname(rel)) rel += "/index.html";
    const ok = await serveRepoProxyAsset("a456pur/seraph", "main", rel, req, res, (html) =>
      html
        .replace(/(["'])\/storage\//g, "$1/_seraph/storage/")
        .replace(/(["'])\/images\//g, "$1/_seraph/images/")
        .replace(/(["'])\/games\//g, "$1/_seraph/games/"),
    );
    if (!ok && !res.headersSent) next();
  });

  // tglsc/TGLSC-CDN (glseries.net) same-origin game & thumbnail proxy
  app.use("/_tglsc", async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    let rel = req.path.replace(/^\/+/, "");
    if (!rel || rel.includes("..") || !rel.startsWith("assets/")) return next();
    if (rel.endsWith("/")) rel += "index.html";
    if (!path.extname(rel)) rel += "/index.html";

    const targetUrl = `https://glseries.net/${rel}`;
    const isHtml = /\.html?$/i.test(rel);
    if (isHtml) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12_000);
      try {
        const upstream = await fetch(targetUrl, {
          signal: controller.signal,
          headers: { "User-Agent": "VesperArcade/3.0" },
        });
        clearTimeout(timer);
        if (!upstream.ok) return next();
        const body = await upstream.text();
        const transformed = rewriteGameHtml(
          body.replace(/(["'])\/assets\//g, "$1/_tglsc/assets/"),
        );
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Cache-Control", "public, max-age=600");
        return res.status(200).send(transformed);
      } catch {
        clearTimeout(timer);
        return next();
      }
    }

    const ok = await streamUpstream(targetUrl, req, res, getMimeType(rel));
    if (!ok && !res.headersSent) next();
  });

  // Monkey Mart (Infinite Money) — reuses exact upstream Monkey Mart files with isolated save & mod menu
  app.use("/misc/monkey-mart-mod", async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    let rel = req.path.replace(/^\/+/, "");
    if (rel.includes("..")) return next();
    if (!rel || rel.endsWith("/")) rel += "index.html";
    if (!path.extname(rel)) rel += "/index.html";

    const upstreamRel = `monkey-mart/${rel}`;
    const isHtml = /\.html?$/i.test(rel);
    if (isHtml) {
      const htmlAsset = await fetchRepoText(
        `misc/${upstreamRel}`,
        "text/html; charset=utf-8",
      );
      if (!htmlAsset) {
        return res.status(404).send("Monkey Mart entry not found.");
      }
      const modTag = '<script src="/assets/js/monkey-mart-mod.js?v=2"></script>';
      let html = rewriteGameHtml(htmlAsset.body);
      if (/<head[^>]*>/i.test(html)) {
        html = html.replace(/(<head[^>]*>)/i, `$1\n${modTag}`);
      } else {
        html = `${modTag}\n${html}`;
      }
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=300");
      return res.status(200).send(html);
    }

    const mime = getMimeType(rel);
    const cdnMirrors = [
      `${ASSETS_CDN_BASE}${upstreamRel}`,
      `https://fastly.jsdelivr.net/gh/55gms/assets@613e64206592aeed6abb31dac727edbc99fd263e/misc/${upstreamRel}`,
      `https://gcore.jsdelivr.net/gh/55gms/assets@613e64206592aeed6abb31dac727edbc99fd263e/misc/${upstreamRel}`,
      `https://raw.githubusercontent.com/55gms/assets/613e64206592aeed6abb31dac727edbc99fd263e/misc/${upstreamRel}`,
      `${REPO_RAW_BASE}/misc/${upstreamRel}`,
    ];
    for (const mirrorUrl of cdnMirrors) {
      const ok = await streamUpstream(mirrorUrl, req, res, mime);
      if (ok) return;
      if (res.headersSent) return;
    }
    if (!res.headersSent) next();
  });

  app.use("/misc", async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    let rel = req.path.replace(/^\/+/, "");
    if (!rel || rel.includes("..")) return next();
    if (rel.endsWith("/")) rel += "index.html";
    if (!path.extname(rel)) rel += "/index.html";

    const isHtml = /\.html?$/i.test(rel);
    if (isHtml) {
      const htmlAsset = await fetchRepoText(
        `misc/${rel}`,
        "text/html; charset=utf-8",
      );
      if (!htmlAsset) {
        return res.status(404).send("Game entry not found.");
      }
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=600");
      return res.status(200).send(rewriteGameHtml(htmlAsset.body));
    }

    const mime = getMimeType(rel);
    const cdnMirrors = [
      `${ASSETS_CDN_BASE}${rel}`,
      `https://fastly.jsdelivr.net/gh/55gms/assets@613e64206592aeed6abb31dac727edbc99fd263e/misc/${rel}`,
      `https://gcore.jsdelivr.net/gh/55gms/assets@613e64206592aeed6abb31dac727edbc99fd263e/misc/${rel}`,
      `https://raw.githubusercontent.com/55gms/assets/613e64206592aeed6abb31dac727edbc99fd263e/misc/${rel}`,
      `${REPO_RAW_BASE}/misc/${rel}`,
    ];
    for (const mirrorUrl of cdnMirrors) {
      const ok = await streamUpstream(mirrorUrl, req, res, mime);
      if (ok) return;
      if (res.headersSent) return;
    }
    if (!res.headersSent) next();
  });
}
