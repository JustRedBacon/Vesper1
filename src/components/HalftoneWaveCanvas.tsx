import React, { useEffect, useRef } from 'react';

interface HalftoneWaveCanvasProps {
  animated?: boolean;
  subtle?: boolean;
}

export function HalftoneWaveCanvas({
  animated = true,
  subtle = false,
}: HalftoneWaveCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const shouldAnimate = animated && !prefersReduced;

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

    const drawFrame = (timeMs: number) => {
      const t = shouldAnimate ? timeMs * 0.00032 : 0.4;

      // Deep obsidian-violet base gradient
      const bg = ctx.createRadialGradient(
        width * 0.56,
        height * 0.35,
        width * 0.05,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.85,
      );
      bg.addColorStop(0, '#221f35');
      bg.addColorStop(0.55, '#171525');
      bg.addColorStop(1, '#100f1a');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Halftone dot-matrix wave ribbons
      const spacing = width < 640 ? 15 : 14;
      const cols = Math.ceil(width / spacing) + 2;
      const rows = Math.ceil(height / spacing) + 2;
      const maxR = spacing * 0.43;
      const alphaScale = subtle ? 0.36 : 0.92;

      for (let row = 0; row < rows; row++) {
        const y = row * spacing;
        const ny = y / Math.max(height, 1);

        for (let col = 0; col < cols; col++) {
          const x = col * spacing;
          const nx = x / Math.max(width, 1);

          // Flowing diagonal interference ribbons matching the reference aesthetic
          const ribbon1 = Math.sin(nx * 5.2 - ny * 3.1 + Math.sin(ny * 4.0 + t) * 1.15 + t * 0.8);
          const ribbon2 = Math.cos(nx * 3.4 + ny * 4.8 + Math.cos(nx * 3.2 - t * 0.7) * 0.9 - t * 0.5);
          const ridge = Math.pow(Math.max(0, ribbon1 * 0.62 + ribbon2 * 0.45), 1.65);

          // Subtle falloff at far left/bottom edges
          const vignette =
            0.35 +
            0.65 *
              Math.sin(Math.min(1, Math.max(0, nx * 0.85 + 0.1)) * Math.PI) *
              (0.45 + 0.55 * (1 - ny * 0.35));

          const intensity = Math.min(1, ridge * vignette * 1.15);
          if (intensity < 0.04) continue;

          const radius = maxR * (0.18 + intensity * 0.82);
          const alpha = (0.08 + intensity * 0.78) * alphaScale;

          ctx.fillStyle = `rgba(214, 206, 245, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fill();
        }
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
  }, [animated, subtle]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0"
    />
  );
}
