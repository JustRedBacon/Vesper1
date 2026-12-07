import React, { useEffect, useRef } from 'react';
import {
  DEFAULT_BACKGROUND_SETTINGS,
  PALETTE_CONFIGS,
  type BackgroundSettings,
} from '../types/preferences';

interface HalftoneWaveCanvasProps {
  settings?: BackgroundSettings;
  subtle?: boolean;
  lowEnd?: boolean;
  maxDpr?: number;
  fpsCap?: number;
}

const SPEED_MULTIPLIER: Record<BackgroundSettings['speed'], number> = {
  off: 0,
  slow: 0.00016,
  normal: 0.00032,
  lively: 0.00062,
};

const INTENSITY_MULTIPLIER: Record<BackgroundSettings['intensity'], number> = {
  subtle: 0.55,
  balanced: 0.92,
  vivid: 1.28,
};

const ALPHA_BUCKETS = 20;

export function HalftoneWaveCanvas({
  settings = DEFAULT_BACKGROUND_SETTINGS,
  subtle = false,
  lowEnd = false,
  maxDpr = 1.5,
  fpsCap = 30,
}: HalftoneWaveCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const speedFactor = prefersReduced ? 0 : SPEED_MULTIPLIER[settings.speed];
    // Pause background animation while playing a game, watching YouTube, or browsing via proxy
    // so 100% of CPU/GPU goes to the active foreground task.
    const shouldAnimate =
      !subtle &&
      speedFactor > 0 &&
      settings.style !== 'minimal' &&
      !(lowEnd && settings.speed === 'off');

    const palette = PALETTE_CONFIGS[settings.palette] || PALETTE_CONFIGS.vesper;
    const [dotR, dotG, dotB] = palette.dotRgb;
    const [glowR, glowG, glowB] = palette.glowRgb;

    // Pre-build quantized alpha fillStyle palette to avoid per-frame string allocations / GC churn
    const alphaStyles: string[] = [];
    for (let i = 0; i <= ALPHA_BUCKETS; i++) {
      const a = ((i / ALPHA_BUCKETS) * 0.95).toFixed(3);
      alphaStyles.push(`rgba(${dotR},${dotG},${dotB},${a})`);
    }

    let rafId = 0;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let lastDrawTime = 0;
    const frameIntervalMs = Math.max(16, Math.round(1000 / Math.max(12, fpsCap)));

    // Offscreen static backdrop (radial gradient + vignette) cached across frames
    const baseCache = document.createElement('canvas');
    const baseCtx = baseCache.getContext('2d');

    // Offscreen sprites for Aurora / Mesh glows to avoid calling createRadialGradient every frame
    let auroraSprite: HTMLCanvasElement | null = null;
    let meshSecondarySprite: HTMLCanvasElement | null = null;
    if (settings.style === 'aurora' || settings.style === 'mesh') {
      auroraSprite = document.createElement('canvas');
      auroraSprite.width = 256;
      auroraSprite.height = 256;
      const aCtx = auroraSprite.getContext('2d');
      if (aCtx) {
        const g = aCtx.createRadialGradient(128, 128, 0, 128, 128, 128);
        if (settings.style === 'mesh') {
          g.addColorStop(0, `rgba(${glowR}, ${glowG}, ${glowB}, 0.42)`);
          g.addColorStop(0.42, `rgba(${glowR}, ${glowG}, ${glowB}, 0.16)`);
          g.addColorStop(1, 'rgba(0,0,0,0)');
        } else {
          g.addColorStop(0, `rgba(${glowR}, ${glowG}, ${glowB}, 0.55)`);
          g.addColorStop(0.55, `rgba(${dotR}, ${dotG}, ${dotB}, 0.18)`);
          g.addColorStop(1, 'rgba(0,0,0,0)');
        }
        aCtx.fillStyle = g;
        aCtx.fillRect(0, 0, 256, 256);
      }
    }
    if (settings.style === 'mesh') {
      meshSecondarySprite = document.createElement('canvas');
      meshSecondarySprite.width = 256;
      meshSecondarySprite.height = 256;
      const mCtx = meshSecondarySprite.getContext('2d');
      if (mCtx) {
        const g = mCtx.createRadialGradient(128, 128, 0, 128, 128, 128);
        g.addColorStop(0, `rgba(${dotR}, ${dotG}, ${dotB}, 0.28)`);
        g.addColorStop(0.5, `rgba(${glowR}, ${glowG}, ${glowB}, 0.08)`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        mCtx.fillStyle = g;
        mCtx.fillRect(0, 0, 256, 256);
      }
    }

    const rebuildBaseCache = () => {
      if (!baseCtx || width <= 0 || height <= 0) return;
      baseCache.width = Math.max(1, Math.floor(width * dpr));
      baseCache.height = Math.max(1, Math.floor(height * dpr));
      baseCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const bg = baseCtx.createRadialGradient(
        width * 0.56,
        height * 0.35,
        width * 0.04,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.88,
      );
      bg.addColorStop(0, palette.stops[0]);
      bg.addColorStop(0.55, palette.stops[1]);
      bg.addColorStop(1, palette.stops[2]);
      baseCtx.fillStyle = bg;
      baseCtx.fillRect(0, 0, width, height);

      if (settings.vignette) {
        const edge = baseCtx.createRadialGradient(
          width * 0.5,
          height * 0.5,
          Math.min(width, height) * 0.32,
          width * 0.5,
          height * 0.5,
          Math.max(width, height) * 0.78,
        );
        edge.addColorStop(0, 'rgba(0,0,0,0)');
        edge.addColorStop(1, 'rgba(6, 5, 12, 0.42)');
        baseCtx.fillStyle = edge;
        baseCtx.fillRect(0, 0, width, height);
      }
    };

    const getSpacing = () => {
      const base =
        settings.density === 'sparse'
          ? 20
          : settings.density === 'dense'
            ? 11
            : 14.5;
      const mobilePad = width < 640 ? 2 : 0;
      const lowEndPad = lowEnd ? 5.5 : 0;
      return base + mobilePad + lowEndPad;
    };

    const baseIntensity = INTENSITY_MULTIPLIER[settings.intensity];
    const alphaScale = (subtle ? 0.3 : 0.92) * baseIntensity;

    const drawFrame = (timeMs: number) => {
      if (width <= 0 || height <= 0) return;
      const t = shouldAnimate ? timeMs * speedFactor : 0.4;

      if (baseCache.width > 0 && baseCache.height > 0) {
        ctx.drawImage(baseCache, 0, 0, width, height);
      }

      if (settings.style === 'minimal' || (subtle && lowEnd)) {
        return;
      }

      const spacing = getSpacing();

      if (settings.style === 'aurora') {
        if (auroraSprite) {
          const bands = [
            { x: 0.25 + Math.sin(t * 0.7) * 0.12, y: 0.35 + Math.cos(t * 0.5) * 0.1, r: 0.52, a: 0.4 },
            { x: 0.72 + Math.cos(t * 0.6) * 0.12, y: 0.45 + Math.sin(t * 0.8) * 0.12, r: 0.48, a: 0.35 },
            { x: 0.5 + Math.sin(t * 0.4) * 0.15, y: 0.78 + Math.cos(t * 0.6) * 0.08, r: 0.45, a: 0.28 },
          ];
          const maxDim = Math.max(width, height);
          for (const band of bands) {
            const rad = maxDim * band.r;
            ctx.globalAlpha = Math.min(0.65, band.a * (subtle ? 0.42 : baseIntensity));
            ctx.drawImage(
              auroraSprite,
              width * band.x - rad,
              height * band.y - rad,
              rad * 2,
              rad * 2,
            );
          }
          ctx.globalAlpha = 1;
        }

        const starStep = spacing * 2.2;
        const cols = Math.ceil(width / starStep) + 1;
        const rows = Math.ceil(height / starStep) + 1;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const hash = Math.sin(r * 12.9898 + c * 78.233) * 43758.5453;
            const frac = hash - Math.floor(hash);
            if (frac < 0.78) continue;
            const x = c * starStep + ((frac * 17) % starStep);
            const y = r * starStep + ((frac * 31) % starStep);
            const pulse = 0.45 + 0.55 * Math.sin(t * 2.2 + frac * Math.PI * 2);
            const a = Math.min(0.75, pulse * 0.45 * alphaScale);
            const bucket = Math.max(1, Math.min(ALPHA_BUCKETS, Math.round((a / 0.95) * ALPHA_BUCKETS)));
            ctx.fillStyle = alphaStyles[bucket];
            ctx.beginPath();
            ctx.arc(x, y, 1.15 + (frac - 0.78) * 3.8, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        return;
      }

      if (settings.style === 'mesh') {
        const maxDim = Math.max(width, height);
        const densityBoost =
          settings.density === 'dense' ? 1.15 : settings.density === 'sparse' ? 0.85 : 1;
        const orbs = [
          {
            sprite: auroraSprite,
            x: 0.22 + Math.sin(t * 0.55) * 0.14,
            y: 0.28 + Math.cos(t * 0.42) * 0.12,
            r: 0.54 * densityBoost,
            a: 0.46,
          },
          {
            sprite: meshSecondarySprite || auroraSprite,
            x: 0.78 + Math.cos(t * 0.48) * 0.12,
            y: 0.26 + Math.sin(t * 0.62) * 0.1,
            r: 0.48 * densityBoost,
            a: 0.36,
          },
          {
            sprite: auroraSprite,
            x: 0.58 + Math.sin(t * 0.35 + 1.4) * 0.16,
            y: 0.78 + Math.cos(t * 0.5) * 0.1,
            r: 0.52 * densityBoost,
            a: 0.32,
          },
          {
            sprite: meshSecondarySprite || auroraSprite,
            x: 0.18 + Math.cos(t * 0.4 + 2.2) * 0.1,
            y: 0.82 + Math.sin(t * 0.45) * 0.08,
            r: 0.42 * densityBoost,
            a: 0.25,
          },
        ];

        const prevComposite = ctx.globalCompositeOperation;
        ctx.globalCompositeOperation = 'screen';
        for (const orb of orbs) {
          if (!orb.sprite) continue;
          const rad = maxDim * orb.r;
          ctx.globalAlpha = Math.min(0.62, orb.a * (subtle ? 0.36 : baseIntensity));
          ctx.drawImage(
            orb.sprite,
            width * orb.x - rad,
            height * orb.y - rad,
            rad * 2,
            rad * 2,
          );
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = prevComposite;

        // Subtle fine grain dots across the mesh for depth without noise
        if (!lowEnd) {
          const grainStep =
            settings.density === 'dense' ? 28 : settings.density === 'sparse' ? 44 : 36;
          const gCols = Math.ceil(width / grainStep) + 1;
          const gRows = Math.ceil(height / grainStep) + 1;
          ctx.fillStyle = `rgba(${dotR},${dotG},${dotB},${(0.055 * (subtle ? 0.45 : baseIntensity)).toFixed(3)})`;
          ctx.beginPath();
          for (let r = 0; r < gRows; r++) {
            const y = r * grainStep;
            for (let c = 0; c < gCols; c++) {
              const x = c * grainStep;
              ctx.rect(x, y, 1, 1);
            }
          }
          ctx.fill();
        }
        return;
      }

      if (settings.style === 'grid') {
        const cell =
          settings.density === 'dense'
            ? 28
            : settings.density === 'sparse'
              ? 48
              : 38;
        const lineAlpha = Math.min(0.14, 0.055 * (subtle ? 0.45 : baseIntensity));
        ctx.strokeStyle = `rgba(${dotR},${dotG},${dotB},${lineAlpha.toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = 0.5; x <= width; x += cell) {
          ctx.moveTo(x, 0);
          ctx.lineTo(x, height);
        }
        for (let y = 0.5; y <= height; y += cell) {
          ctx.moveTo(0, y);
          ctx.lineTo(width, y);
        }
        ctx.stroke();

        // Breathing dot intersections with soft radial glow pulse
        const cx = width * (0.5 + Math.sin(t * 0.45) * 0.08);
        const cy = height * (0.38 + Math.cos(t * 0.38) * 0.08);
        const maxDist = Math.max(width, height) * 0.65;
        let lastGridBucket = -1;
        for (let y = 0; y <= height; y += cell) {
          for (let x = 0; x <= width; x += cell) {
            const dx = x - cx;
            const dy = y - cy;
            const dist = Math.sqrt(dx * dx + dy * dy);
            const falloff = Math.max(0, 1 - dist / maxDist);
            const wave = 0.5 + 0.5 * Math.sin(dist * 0.014 - t * 2.1);
            const alpha = Math.min(
              0.72,
              (0.06 + falloff * falloff * (0.24 + wave * 0.28)) * alphaScale,
            );
            if (alpha < 0.04) continue;
            const bucket = Math.max(
              1,
              Math.min(ALPHA_BUCKETS, Math.round((alpha / 0.95) * ALPHA_BUCKETS)),
            );
            if (bucket !== lastGridBucket) {
              ctx.fillStyle = alphaStyles[bucket];
              lastGridBucket = bucket;
            }
            const r = 1 + falloff * 1.1;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        return;
      }

      const cols = Math.ceil(width / spacing) + 2;
      const rows = Math.ceil(height / spacing) + 2;
      const maxR = spacing * 0.42;
      const aspect = width / Math.max(height, 1);

      let lastBucket = -1;
      for (let row = 0; row < rows; row++) {
        const y = row * spacing;
        const ny = y / Math.max(height, 1);

        for (let col = 0; col < cols; col++) {
          const x = col * spacing;
          const nx = x / Math.max(width, 1);

          let ridge = 0;
          if (settings.style === 'orbital') {
            const dx = (nx - 0.56) * aspect;
            const dy = ny - 0.42;
            const dist = Math.sqrt(dx * dx + dy * dy);
            const angle = Math.atan2(dy, dx);
            const ring = Math.sin(dist * 17 - t * 2.6 + Math.sin(angle * 3 + t) * 0.75);
            const swirl = Math.cos(dist * 9 + angle * 2 - t * 1.4);
            ridge = Math.pow(Math.max(0, ring * 0.62 + swirl * 0.38), 1.5);
          } else {
            const ribbon1 = Math.sin(
              nx * 5.2 - ny * 3.1 + Math.sin(ny * 4.0 + t) * 1.15 + t * 0.8,
            );
            const ribbon2 = Math.cos(
              nx * 3.4 + ny * 4.8 + Math.cos(nx * 3.2 - t * 0.7) * 0.9 - t * 0.5,
            );
            ridge = Math.pow(Math.max(0, ribbon1 * 0.62 + ribbon2 * 0.45), 1.65);
          }

          const vignetteFactor = settings.vignette
            ? 0.35 +
              0.65 *
                Math.sin(Math.min(1, Math.max(0, nx * 0.85 + 0.1)) * Math.PI) *
                (0.45 + 0.55 * (1 - ny * 0.35))
            : 0.92;

          const intensity = Math.min(1, ridge * vignetteFactor * 1.15);
          if (intensity < 0.05) continue;

          const radius = maxR * (0.18 + intensity * 0.82);
          const alpha = Math.min(0.95, (0.08 + intensity * 0.78) * alphaScale);
          const bucket = Math.max(1, Math.min(ALPHA_BUCKETS, Math.round((alpha / 0.95) * ALPHA_BUCKETS)));
          if (bucket !== lastBucket) {
            ctx.fillStyle = alphaStyles[bucket];
            lastBucket = bucket;
          }
          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      rebuildBaseCache();
      if (!shouldAnimate || document.hidden) {
        drawFrame(0);
      }
    };

    resize();
    window.addEventListener('resize', resize);

    const loop = (now: number) => {
      if (!shouldAnimate || document.hidden) {
        rafId = 0;
        return;
      }
      if (now - lastDrawTime >= frameIntervalMs) {
        lastDrawTime = now;
        drawFrame(now);
      }
      rafId = requestAnimationFrame(loop);
    };

    const onVisibilityChange = () => {
      if (!shouldAnimate) return;
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!rafId) {
        lastDrawTime = 0;
        rafId = requestAnimationFrame(loop);
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);

    if (shouldAnimate && !document.hidden) {
      rafId = requestAnimationFrame(loop);
    } else {
      drawFrame(0);
    }

    return () => {
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (rafId) cancelAnimationFrame(rafId);
      // Release offscreen canvas buffers promptly
      baseCache.width = 0;
      baseCache.height = 0;
      if (auroraSprite) {
        auroraSprite.width = 0;
        auroraSprite.height = 0;
      }
      if (meshSecondarySprite) {
        meshSecondarySprite.width = 0;
        meshSecondarySprite.height = 0;
      }
    };
  }, [settings, subtle, lowEnd, maxDpr, fpsCap]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0"
    />
  );
}
