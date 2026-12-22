import { useEffect, useRef } from 'react';

interface Star {
  x: number;
  y: number;
  z: number;
  size: number;
  hue: number;
}

/**
 * 3D starfield on Canvas: particles carry depth (z), drift toward the
 * viewer, and parallax with the pointer. Pauses when the tab is hidden
 * and renders a single static frame under prefers-reduced-motion.
 */
export default function Canvas3D({ className = '' }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let width = 0;
    let height = 0;
    let raf = 0;
    let running = true;
    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    const COUNT = 260;
    const stars: Star[] = Array.from({ length: COUNT }, () => ({
      x: (Math.random() - 0.5) * 2,
      y: (Math.random() - 0.5) * 2,
      z: Math.random(),
      size: 0.6 + Math.random() * 1.8,
      hue: Math.random(),
    }));

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (advance: boolean) => {
      ctx.clearRect(0, 0, width, height);
      pointer.x += (pointer.tx - pointer.x) * 0.04;
      pointer.y += (pointer.ty - pointer.y) * 0.04;
      const cx = width / 2;
      const cy = height / 2;
      const focal = Math.min(width, height) * 0.9;
      for (const star of stars) {
        if (advance) {
          star.z -= 0.0016;
          if (star.z <= 0.02) {
            star.z = 1;
            star.x = (Math.random() - 0.5) * 2;
            star.y = (Math.random() - 0.5) * 2;
          }
        }
        const scale = focal / (star.z * focal + 1);
        const px = cx + (star.x + pointer.x * (1 - star.z) * 0.35) * scale * cx * 0.9;
        const py = cy + (star.y + pointer.y * (1 - star.z) * 0.35) * scale * cy * 0.9;
        if (px < -4 || px > width + 4 || py < -4 || py > height + 4) continue;
        const depth = 1 - star.z;
        const radius = Math.max(0.4, star.size * depth * 1.6);
        const alpha = 0.15 + depth * 0.85;
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.fillStyle =
          star.hue > 0.82
            ? `rgba(56, 189, 248, ${alpha})`
            : `rgba(255, 255, 255, ${alpha * 0.85})`;
        ctx.fill();
        if (depth > 0.72 && star.hue > 0.82) {
          ctx.beginPath();
          ctx.arc(px, py, radius * 3.2, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(56, 189, 248, ${alpha * 0.12})`;
          ctx.fill();
        }
      }
    };

    const loop = () => {
      if (!running) return;
      draw(true);
      raf = requestAnimationFrame(loop);
    };

    const onPointer = (event: PointerEvent) => {
      pointer.tx = (event.clientX / window.innerWidth - 0.5) * 2;
      pointer.ty = (event.clientY / window.innerHeight - 0.5) * 2;
    };
    const onVisibility = () => {
      if (document.hidden) {
        running = false;
        cancelAnimationFrame(raf);
      } else if (!reduced) {
        running = true;
        raf = requestAnimationFrame(loop);
      }
    };

    resize();
    const observer = new ResizeObserver(() => {
      resize();
      if (reduced) draw(false);
    });
    observer.observe(canvas);
    if (reduced) {
      draw(false);
    } else {
      raf = requestAnimationFrame(loop);
      window.addEventListener('pointermove', onPointer, { passive: true });
      document.addEventListener('visibilitychange', onVisibility);
    }
    return () => {
      running = false;
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener('pointermove', onPointer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
