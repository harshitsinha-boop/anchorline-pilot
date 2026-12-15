"use client";
import { useEffect, useRef } from "react";
import s from "./ui.module.css";
/** White dots on black, drawn once and again only when the window changes size. */
export function Sky() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    let w = 0;
    const draw = () => {
      if (innerWidth === w && c.height) return; // phone address bars change the height while scrolling
      w = innerWidth;
      const h = Math.max(innerHeight, screen.height), d = Math.min(devicePixelRatio || 1, 2);
      c.width = w * d; c.height = h * d;
      const g = c.getContext("2d");
      if (!g) return;
      g.scale(d, d);
      let seed = 20261214;
      const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      for (let i = 0, n = Math.round((w * h) / 6200); i < n; i++) { g.globalAlpha = 0.12 + r() ** 3 * 0.7; g.fillStyle = "#fff"; g.beginPath(); g.arc(r() * w, r() * h, 0.4 + r() ** 4 * 1, 0, 7); g.fill(); }
    };
    draw();
    addEventListener("resize", draw);
    return () => removeEventListener("resize", draw);
  }, []);
  return <canvas ref={ref} className={s.sky} aria-hidden />;
}
