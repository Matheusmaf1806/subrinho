"use client";

/**
 * Globo em pontos que voa até o destino: o arco sai do Brasil, pousa e o lugar passa a emitir sinal.
 * Desenha só enquanto está na tela; com "menos movimento" mostra a chegada pronta, sem animar.
 */
import { useEffect, useRef } from "react";
import { along, landDotsAsync, toVec, type Geo } from "@/lib/globe";
import { visibleAccent } from "@/lib/visible-accent";

const HOME: Geo = { lat: -23.5, lon: -46.6 };
const FLIGHT = 1900;
const RAD = Math.PI / 180;
const ease = (t: number) => t * t * (3 - 2 * t);
const clamp = (v: number) => Math.min(1, Math.max(0, v));

export function SignalGlobe({ to, others, className }: { to: Geo | null; others: Geo[]; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const goal = useRef<{ to: Geo | null; since: number }>({ to, since: 0 });
  const redraw = useRef<() => void>(() => {});
  const spots = useRef(others);

  const [lat, lon] = [to?.lat, to?.lon];
  useEffect(() => {
    goal.current = { to: lat === undefined || lon === undefined ? null : { lat, lon }, since: performance.now() };
    redraw.current();
  }, [lat, lon]);

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let dots: Float32Array = new Float32Array(0);
    const stopDots = landDotsAsync(1.7, (d) => {
      dots = d;
      redraw.current();
    });
    const accent = visibleAccent(cv);
    let [w, h, frame, visible, last] = [0, 0, 0, false, 0];
    let cam: Geo = goal.current.to ? { lat: goal.current.to.lat * 0.5, lon: (goal.current.to.lon + HOME.lon) / 2 } : { lat: 12, lon: -40 };

    const draw = (now: number) => {
      if (!w) return;
      const { to: end, since } = goal.current;
      const t = still ? 1 : ease(clamp((now - since - 150) / FLIGHT));
      // câmera um pouco a leste do destino: ele aparece à esquerda do centro, livre do celular; sem destino, gira devagar
      const eye = end ? { lat: end.lat, lon: end.lon + 27 } : { lat: 14, lon: ((now / 90) % 360) - 180 };
      // pelo tempo, não por quadro: mesma velocidade em tela de 60 ou 120 Hz
      const k = still || !end ? 1 : 1 - Math.exp(-Math.min(200, now - last) / 300);
      last = now;
      const dLon = ((eye.lon - cam.lon + 540) % 360) - 180;
      cam = { lat: cam.lat + (eye.lat * 0.62 - cam.lat) * k, lon: cam.lon + dLon * k };
      const R = Math.min(w, h) * 0.485;
      const [cx, cy] = [w / 2, h / 2];
      const [sa, ca, so, co] = [Math.sin(cam.lat * RAD), Math.cos(cam.lat * RAD), Math.sin(cam.lon * RAD), Math.cos(cam.lon * RAD)];
      const proj = (x: number, y: number, z: number, lift = 1) => {
        const q = x * co + y * so;
        return { x: cx + (y * co - x * so) * R * lift, y: cy - (z * ca - q * sa) * R * lift, d: q * ca + z * sa };
      };
      const at = (g: Geo, lift = 1) => proj(...toVec(g), lift);

      ctx.clearRect(0, 0, w, h);
      const ball = ctx.createRadialGradient(cx - R * 0.4, cy - R * 0.55, R * 0.05, cx, cy, R);
      ball.addColorStop(0, "rgba(255,255,255,.17)");
      ball.addColorStop(0.55, "rgba(255,255,255,.055)");
      ball.addColorStop(1, "rgba(255,255,255,.02)");
      ctx.fillStyle = ball;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, 7);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,.2)";
      ctx.lineWidth = 1;
      ctx.stroke();

      const size = Math.max(1, R * 0.0052);
      for (let band = 0; band < 4; band++) {
        ctx.fillStyle = `rgba(255,255,255,${0.14 + band * 0.16})`;
        ctx.beginPath();
        for (let i = 0; i < dots.length; i += 3) {
          const q = proj(dots[i], dots[i + 1], dots[i + 2]);
          if (q.d <= 0.02 || Math.min(3, Math.floor(q.d * 4)) !== band) continue;
          ctx.moveTo(q.x + size, q.y);
          ctx.arc(q.x, q.y, size, 0, 7);
        }
        ctx.fill();
      }
      // outros lugares com chip: pontos discretos
      ctx.fillStyle = "rgba(255,255,255,.95)";
      for (const g of spots.current) {
        const q = at(g);
        if (q.d < 0.05) continue;
        ctx.beginPath();
        ctx.arc(q.x, q.y, 2.6, 0, 7);
        ctx.fill();
      }
      if (!end) return;

      // arco do Brasil até o destino
      const lift = (u: number) => 1 + Math.sin(Math.PI * u) * 0.17;
      ctx.lineCap = "round";
      ctx.lineWidth = Math.max(2, R * 0.0085);
      ctx.strokeStyle = accent;
      ctx.beginPath();
      let pen = false;
      const steps = Math.max(2, Math.round(80 * t));
      for (let i = 0; i <= steps; i++) {
        const u = (i / steps) * t;
        const q = at(along(HOME, end, u), lift(u));
        // atrás do globo a linha some
        const hidden = q.d < 0 && Math.hypot(q.x - cx, q.y - cy) < R;
        if (hidden) pen = false;
        else if (pen) ctx.lineTo(q.x, q.y);
        else {
          ctx.moveTo(q.x, q.y);
          pen = true;
        }
      }
      ctx.stroke();
      const home = at(HOME);
      if (home.d > 0) {
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(home.x, home.y, 4.5, 0, 7);
        ctx.fill();
      }
      // chegada: ondas de sinal
      const here = clamp((t - 0.88) / 0.12);
      const q = at(end);
      if (here > 0 && q.d > 0) {
        for (let i = 0; i < 3; i++) {
          const p = still ? (i + 1) / 3.4 : (now / 2600 + i / 3) % 1;
          ctx.globalAlpha = (1 - p) * 0.75 * here;
          ctx.strokeStyle = accent;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(q.x, q.y, 8 + p * R * 0.2, 0, 7);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.arc(q.x, q.y, 9 * here, 0, 7);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(q.x, q.y, 4 * here, 0, 7);
        ctx.fill();
      }
    };
    const loop = (now: number) => {
      draw(now);
      frame = visible && !still ? requestAnimationFrame(loop) : 0;
    };
    const wake = () => {
      if (!frame) frame = requestAnimationFrame(loop);
    };
    redraw.current = wake;
    const ro = new ResizeObserver(() => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      [w, h] = [cv.clientWidth, cv.clientHeight];
      cv.width = w * dpr;
      cv.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      wake();
    });
    ro.observe(cv);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) wake();
    });
    io.observe(cv);
    return () => {
      stopDots();
      ro.disconnect();
      io.disconnect();
      cancelAnimationFrame(frame);
      redraw.current = () => {};
    };
  }, []);

  return <canvas ref={canvas} className={className} aria-hidden />;
}
