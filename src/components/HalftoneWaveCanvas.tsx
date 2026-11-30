import React, { useEffect, useRef } from 'react';
import {
  DEFAULT_BACKGROUND_SETTINGS,
  PALETTE_CONFIGS,
  type BackgroundSettings,
} from '../types/preferences';

interface HalftoneWaveCanvasProps {
  settings?: BackgroundSettings;
  subtle?: boolean;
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

export function HalftoneWaveCanvas({
  settings = DEFAULT_BACKGROUND_SETTINGS,
  subtle = false,
}: HalftoneWaveCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const speedFactor = prefersReduced ? 0 : SPEED_MULTIPLIER[settings.speed];
    const shouldAnimate = speedFactor > 0 && settings.style !== 'minimal';

    const palette = PALETTE_CONFIGS[settings.palette] || PALETTE_CONFIGS.vesper;
    const [dotR, dotG, dotB] = palette.dotRgb;
    const [glowR, glowG, glowB] = palette.glowRgb;

    let rafId = 0;
    let width = 0;
    let height = 0;
    let dpr = 1;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const spacingBase =
      settings.density === 'sparse'
        ? 20
        : settings.density === 'dense'
          ? 10.5
          : 14;
    const spacing = width < 640 ? spacingBase + 1.5 : spacingBase;
    const baseIntensity = INTENSITY_MULTIPLIER[settings.intensity];
    const alphaScale = (subtle ? 0.34 : 0.92) * baseIntensity;

    const drawFrame = (timeMs: number) => {
      const t = shouldAnimate ? timeMs * speedFactor : 0.4;

      // Radial base gradient matching selected color palette
      const bg = ctx.createRadialGradient(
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
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      if (settings.style === 'aurora') {
        const bands = [
          { x: 0.25 + Math.sin(t * 0.7) * 0.12, y: 0.35 + Math.cos(t * 0.5) * 0.1, r: 0.52, a: 0.22 },
          { x: 0.72 + Math.cos(t * 0.6) * 0.12, y: 0.45 + Math.sin(t * 0.8) * 0.12, r: 0.48, a: 0.2 },
          { x: 0.5 + Math.sin(t * 0.4) * 0.15, y: 0.78 + Math.cos(t * 0.6) * 0.08, r: 0.45, a: 0.16 },
        ];
        for (const band of bands) {
          const cx = width * band.x;
          const cy = height * band.y;
          const rad = Math.max(width, height) * band.r;
          const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
          const alpha = Math.min(0.45, band.a * (subtle ? 0.45 : baseIntensity));
          grad.addColorStop(0, `rgba(${glowR}, ${glowG}, ${glowB}, ${alpha.toFixed(3)})`);
          grad.addColorStop(0.55, `rgba(${dotR}, ${dotG}, ${dotB}, ${(alpha * 0.35).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, width, height);
        }

        // Fine ambient star dots
        const starStep = spacing * 2.1;
        const cols = Math.ceil(width / starStep) + 1;
        const rows = Math.ceil(height / starStep) + 1;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const hash = Math.sin(r * 12.9898 + c * 78.233) * 43758.5453;
            const frac = hash - Math.floor(hash);
            if (frac < 0.76) continue;
            const x = c * starStep + (frac * 17) % starStep;
            const y = r * starStep + ((frac * 31) % starStep);
            const pulse = 0.45 + 0.55 * Math.sin(t * 2.2 + frac * Math.PI * 2);
            const a = Math.min(0.75, pulse * 0.45 * alphaScale);
            ctx.fillStyle = `rgba(${dotR}, ${dotG}, ${dotB}, ${a.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(x, y, 1.15 + (frac - 0.76) * 4, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (settings.style !== 'minimal') {
        const cols = Math.ceil(width / spacing) + 2;
        const rows = Math.ceil(height / spacing) + 2;
        const maxR = spacing * 0.43;

        for (let row = 0; row < rows; row++) {
          const y = row * spacing;
          const ny = y / Math.max(height, 1);

          for (let col = 0; col < cols; col++) {
            const x = col * spacing;
            const nx = x / Math.max(width, 1);

            let ridge = 0;
            if (settings.style === 'orbital') {
              const dx = (nx - 0.56) * (width / Math.max(height, 1));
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
            if (intensity < 0.04) continue;

            const radius = maxR * (0.18 + intensity * 0.82);
            const alpha = Math.min(0.95, (0.08 + intensity * 0.78) * alphaScale);

            ctx.fillStyle = `rgba(${dotR}, ${dotG}, ${dotB}, ${alpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(x, y, radius, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      if (settings.vignette) {
        const edge = ctx.createRadialGradient(
          width * 0.5,
          height * 0.5,
          Math.min(width, height) * 0.32,
          width * 0.5,
          height * 0.5,
          Math.max(width, height) * 0.78,
        );
        edge.addColorStop(0, 'rgba(0,0,0,0)');
        edge.addColorStop(1, 'rgba(6, 5, 12, 0.42)');
        ctx.fillStyle = edge;
        ctx.fillRect(0, 0, width, height);
      }

      if (shouldAnimate) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    if (shouldAnimate) {
      rafId = requestAnimationFrame(drawFrame);
    } else {
      drawFrame(0);
    }

    return () => {
      window.removeEventListener('resize', resize);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [settings, subtle]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0"
    />
  );
}
