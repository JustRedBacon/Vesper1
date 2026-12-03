export const CLEAN_SCRIPT_JS_SHIM = `
// Clean Arcade runtime shim: preserves local API helpers without ad scripts or panic redirects.
(function () {
  window.adChoices = function () {
    return { partner: false, adsense: false, banners: false };
  };
  window.isPremium = function () {
    return true;
  };
})();
`;

export const CLEAN_AD_JS_SHIM = `/* Clean Arcade mode: ads disabled */`;

export const CLEAN_SDK_SHIM = `
// Clean non-blocking game SDK shim for Poki, CrazyGames, and GameDistribution compatibility
(function () {
  if (!window.PokiSDK) {
    window.PokiSDK = {
      init: function () { return Promise.resolve(); },
      initWithVideoHB: function () { return Promise.resolve(); },
      gameLoadingStart: function () {},
      gameLoadingFinished: function () {},
      gameLoadingProgress: function () {},
      gameplayStart: function () {},
      gameplayStop: function () {},
      commercialBreak: function () { return Promise.resolve(); },
      rewardedBreak: function () { return Promise.resolve(true); },
      happyTime: function () {},
      customEvent: function () {},
      setDebug: function () {},
      setPlayerAge: function () {},
      measure: function () {},
      shareableURL: function () { return Promise.resolve(location.href); },
      getURLParam: function (k) { return new URLSearchParams(location.search).get(k); },
    };
  }
  if (!window.CrazyGames) {
    window.CrazyGames = {
      SDK: {
        init: function () { return Promise.resolve(); },
        ad: {
          requestAd: function (_type, cb) {
            if (cb && cb.adStarted) cb.adStarted();
            if (cb && cb.adFinished) cb.adFinished();
          },
          hasAdblock: function () { return Promise.resolve(false); },
        },
        game: {
          gameplayStart: function () {},
          gameplayStop: function () {},
          happytime: function () {},
          loadingStart: function () {},
          loadingStop: function () {},
        },
        user: {
          getUser: function () { return Promise.resolve(null); },
        },
      },
    };
  }
  if (!window.gdsdk) {
    window.gdsdk = {
      showAd: function () { return Promise.resolve(); },
      preloadAd: function () { return Promise.resolve(); },
    };
  }
})();
`;

export const VESPER_LOADER_CSS = `
.loader-ui :where(*) {
  all: revert;
  box-sizing: border-box;
}
.loader-ui {
  --loader-bg: #12111d;
  --loader-text: #eceaf8;
  --loader-muted: #9e9bb8;
  --loader-surface: rgba(255, 255, 255, 0.08);
  --loader-accent: #c4b5fd;
  --loader-ease: cubic-bezier(0.16, 1, 0.3, 1);
}
html:has(.loader-ui:not([hidden])),
html:has(.loader-ui:not([hidden])) body {
  overflow: hidden !important;
}
.loader-ui:is(#game-loading, #unity-cdn-loading) {
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  font-family: "Plus Jakarta Sans", ui-sans-serif, system-ui, -apple-system, sans-serif;
  color: var(--loader-text);
  background: radial-gradient(circle at 55% 35%, var(--loader-bg-top, #221f35) 0%, var(--loader-bg-mid, #171525) 55%, var(--loader-bg-deep, #100f1a) 100%);
}
.loader-ui[hidden] {
  display: none !important;
}
.loader-ui .loader {
  width: min(360px, 100%);
  padding: 28px 24px;
  border-radius: 20px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(24, 22, 38, 0.88);
  text-align: center;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
}
.loader-ui .loader[hidden] {
  display: block !important;
}
.loader-ui .loader-cover {
  width: 112px;
  height: 112px;
  margin: 0 auto 18px;
  border-radius: 20px;
  overflow: hidden;
  background: var(--loader-surface);
  border: 1px solid rgba(255, 255, 255, 0.18);
  box-shadow: 0 16px 36px rgba(0, 0, 0, 0.4);
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
}
.loader-ui .loader-initial {
  font-size: 26px;
  font-weight: 700;
  color: var(--loader-accent);
}
.loader-ui.loader-has-art .loader-initial {
  display: none;
}
.loader-ui .loader-art {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: none;
}
.loader-ui.loader-has-art .loader-art {
  display: block;
}
.loader-ui .loader-title {
  margin: 0 0 16px;
  font-size: 18px;
  font-weight: 600;
  color: var(--loader-text);
  line-height: 1.3;
}
.loader-ui .loader-progress {
  margin-bottom: 12px;
}
.loader-ui .loader-track {
  width: 100%;
  height: 8px;
  border-radius: 9999px;
  background: rgba(255, 255, 255, 0.13);
  border: 1px solid rgba(255, 255, 255, 0.08);
  overflow: hidden;
  position: relative;
}
.loader-ui .loader-fill {
  height: 100%;
  width: calc(var(--loader-value, 0) * 100%);
  min-width: 0%;
  max-width: 100%;
  border-radius: 9999px;
  background: linear-gradient(90deg, var(--loader-accent, #a78bfa), #f3eeff);
  box-shadow: 0 0 12px var(--loader-glow, rgba(167, 139, 250, 0.55));
  transition: width 120ms linear;
}
.loader-ui[data-state="loading"] .loader-fill,
.loader-ui[data-state="preparing"] .loader-fill {
  width: 42% !important;
  animation: vesper-loader-slide 1.15s cubic-bezier(0.4, 0, 0.2, 1) infinite;
}
@keyframes vesper-loader-slide {
  0% { transform: translateX(-110%); }
  100% { transform: translateX(250%); }
}
.loader-ui .loader-meta {
  margin: 8px 0 0;
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--loader-muted);
  font-variant-numeric: tabular-nums;
}
.loader-ui .loader-line {
  margin: 0;
  font-size: 12px;
  color: var(--loader-muted);
}
.loader-ui .loader-detail,
.loader-ui .loader-reload {
  display: none;
}
.loader-ui[data-state="error"] .loader-detail {
  display: block;
  margin: 12px 0 14px;
  font-size: 12px;
  color: #fda4af;
}
.loader-ui[data-state="error"] .loader-reload {
  display: inline-block;
  padding: 8px 16px;
  border-radius: 9999px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
`;

export const CLEAN_SAVE_SHIM = `
// Vesper Save Persistence Shim: captures Unity/Emscripten FS & game writers and keeps saves flushed across refreshes
(function () {
  if (window.__vesperSaveShimInstalled) return;
  window.__vesperSaveShimInstalled = true;

  // Match in-game loader theme palette with active Vesper theme
  function syncLoaderTheme() {
    try {
      var bgRaw = localStorage.getItem("vesper.background.v1");
      var parsed = bgRaw ? JSON.parse(bgRaw) : null;
      var pid = parsed && parsed.palette ? parsed.palette : "vesper";
      var map = {
        vesper: { top: "#221f35", mid: "#171525", deep: "#100f1a", accent: "#a78bfa", glow: "rgba(167,139,250,0.55)" },
        indigo: { top: "#192544", mid: "#121931", deep: "#0c101f", accent: "#60a5fa", glow: "rgba(96,165,250,0.55)" },
        rose: { top: "#351d2e", mid: "#22131f", deep: "#130b12", accent: "#f472b6", glow: "rgba(244,114,182,0.55)" },
        emerald: { top: "#142d2a", mid: "#0f201e", deep: "#091413", accent: "#34d399", glow: "rgba(52,211,153,0.55)" },
        amber: { top: "#302218", mid: "#1f1611", deep: "#130e0b", accent: "#fbbf24", glow: "rgba(251,191,36,0.55)" },
        mario: { top: "#3a1820", mid: "#231018", deep: "#130910", accent: "#ef4444", glow: "rgba(239,68,68,0.55)" },
        sonic: { top: "#162b54", mid: "#0f1d3b", deep: "#081024", accent: "#38bdf8", glow: "rgba(56,189,248,0.55)" },
        link: { top: "#173324", mid: "#102219", deep: "#09140f", accent: "#22c55e", glow: "rgba(34,197,94,0.55)" },
        kirby: { top: "#3b1b34", mid: "#261224", deep: "#150a15", accent: "#f472b6", glow: "rgba(244,114,182,0.55)" },
        pacman: { top: "#222048", mid: "#151432", deep: "#0b0a1c", accent: "#facc15", glow: "rgba(250,204,21,0.55)" }
      };
      var pal = map[pid] || map.vesper;
      var els = document.querySelectorAll("#game-loading, #unity-cdn-loading");
      for (var i = 0; i < els.length; i++) {
        els[i].style.setProperty("--loader-bg-top", pal.top);
        els[i].style.setProperty("--loader-bg-mid", pal.mid);
        els[i].style.setProperty("--loader-bg-deep", pal.deep);
        els[i].style.setProperty("--loader-accent", pal.accent);
        els[i].style.setProperty("--loader-glow", pal.glow);
      }
    } catch (_) {}
  }
  syncLoaderTheme();
  document.addEventListener("DOMContentLoaded", syncLoaderTheme);

  try {
    if (navigator.storage && typeof navigator.storage.persist === "function") {
      navigator.storage.persist().catch(function () {});
    }
  } catch (_) {}

  var capturedUnityInstances = [];
  function trackUnityInstance(inst) {
    if (inst && typeof inst === "object" && capturedUnityInstances.indexOf(inst) === -1) {
      capturedUnityInstances.push(inst);
    }
    return inst;
  }

  function wrapUnityFactory(fn) {
    if (typeof fn !== "function" || fn.__vesperWrapped) return fn;
    var wrapped = function () {
      var res = fn.apply(this, arguments);
      if (res && typeof res.then === "function") {
        res.then(trackUnityInstance, function () {});
      } else {
        trackUnityInstance(res);
      }
      return res;
    };
    wrapped.__vesperWrapped = true;
    return wrapped;
  }

  function installUnityHook() {
    try {
      if (typeof window.createUnityInstance === "function" && !window.createUnityInstance.__vesperWrapped) {
        window.createUnityInstance = wrapUnityFactory(window.createUnityInstance);
      }
    } catch (_) {}
  }

  installUnityHook();
  document.addEventListener("load", function (ev) {
    if (ev.target && ev.target.tagName === "SCRIPT") {
      installUnityHook();
    }
  }, true);
  window.addEventListener("DOMContentLoaded", installUnityHook);
  window.addEventListener("load", installUnityHook);

  var syncing = false;
  function flushAllSaves(source) {
    var urgent = source === "visibility" || source === "pagehide" || source === "beforeunload" || source === "freeze" || source === "manual" || source === "lifecycle";
    if (syncing && !urgent) return;
    syncing = true;
    var finished = false;
    var done = function () {
      if (finished) return;
      finished = true;
      syncing = false;
      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage(
            { type: "vesper-save-flushed", ts: Date.now(), source: source || "auto" },
            window.location.origin
          );
        }
      } catch (_) {}
    };

    try {
      if (window.Game && typeof window.Game.WriteSave === "function") {
        window.Game.WriteSave();
      }
    } catch (_) {}

    try {
      if (window.__gmsSaveAgent && typeof window.__gmsSaveAgent.flush === "function") {
        window.__gmsSaveAgent.flush();
      }
    } catch (_) {}

    try {
      var fsCandidates = [];
      var pushFs = function (fs) {
        if (fs && typeof fs.syncfs === "function" && fsCandidates.indexOf(fs) === -1) {
          fsCandidates.push(fs);
        }
      };
      pushFs(window.FS);
      pushFs(window.Module && window.Module.FS);
      pushFs(window.unityInstance && window.unityInstance.Module && window.unityInstance.Module.FS);
      pushFs(window.unityGame && window.unityGame.Module && window.unityGame.Module.FS);
      pushFs(window.gameInstance && window.gameInstance.Module && window.gameInstance.Module.FS);
      for (var k = 0; k < capturedUnityInstances.length; k++) {
        var u = capturedUnityInstances[k];
        pushFs(u && u.Module && u.Module.FS);
      }

      if (fsCandidates.length > 0) {
        var pending = fsCandidates.length;
        for (var i = 0; i < fsCandidates.length; i++) {
          try {
            fsCandidates[i].syncfs(false, function () {
              pending--;
              if (pending <= 0) done();
            });
          } catch (_) {
            pending--;
            if (pending <= 0) done();
          }
        }
        setTimeout(done, 450);
        return;
      }
    } catch (_) {}

    done();
  }

  window.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") flushAllSaves("visibility");
  });
  document.addEventListener("freeze", function () {
    flushAllSaves("freeze");
  });
  window.addEventListener("pagehide", function () {
    flushAllSaves("pagehide");
  });
  window.addEventListener("beforeunload", function () {
    flushAllSaves("beforeunload");
  });
  window.setInterval(function () {
    if (!document.hidden) flushAllSaves("interval");
  }, 5000);

  window.addEventListener("message", function (event) {
    if (event.origin !== window.location.origin) return;
    if (event.data && event.data.type === "vesper-flush-save") {
      flushAllSaves(event.data.source || "manual");
    }
  });
})();
`;

export function rewriteGameHtml(html: string): string {
  const rewritten = html
    .replace(
      /https:\/\/cdn\.jsdelivr\.net\/gh\/55gms\/assets@/gi,
      "/_assets_cdn/",
    )
    .replace(
      /<script\b[^>]*src=["']https:\/\/cdn\.jsdelivr\.net\/gh\/55gms\/gms-ads@[^"']+["'][^>]*>\s*<\/script>/gi,
      '<script src="/assets/js/sdk-shim.js"></script>',
    )
    .replace(
      /<script\b[^>]*src=["']https:\/\/www\.googletagmanager\.com\/gtag\/js[^"']*["'][^>]*>\s*<\/script>/gi,
      "",
    );

  const saveTag = '<script src="/assets/js/save-shim.js"></script>';
  if (rewritten.includes("/assets/js/save-shim.js")) return rewritten;
  if (/<\/head>/i.test(rewritten)) {
    return rewritten.replace(/<\/head>/i, `${saveTag}\n</head>`);
  }
  if (/<body[^>]*>/i.test(rewritten)) {
    return rewritten.replace(/(<body[^>]*>)/i, `$1\n${saveTag}`);
  }
  return `${saveTag}\n${rewritten}`;
}
