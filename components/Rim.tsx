"use client";
import { useEffect, useRef, useState } from "react";
import s from "./rim.module.css";
const VIDEO = "https://d2ol7oe51mr4n9.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/e859f229-8ebd-43fb-a5a0-58006ba75327.mp4";
/** The same circle as in the film: 770 wide in radius, its lowest point 216 down, on a 1672 by 717 stage. */
const W = 1672, H = 717, R = 770, CX = 836, CY = -554;

/** Colour by distance from the edge, so the rim needs no image file. Stops: distance, red, green, blue. */
const STOPS: [number, number, number, number][] = [[-210, 6, 0, 14], [-120, 26, 5, 52], [-60, 58, 14, 112], [-26, 104, 24, 200], [-9, 168, 60, 255], [-2, 255, 222, 255], [2, 214, 140, 255], [9, 122, 24, 240], [26, 44, 4, 104], [60, 12, 0, 30], [110, 0, 0, 0]];
function table(): Uint8ClampedArray {
  const t = new Uint8ClampedArray(321 * 3);
  for (let i = 0; i <= 320; i++) {
    const d = i - 210;
    const k = Math.max(1, STOPS.findIndex((x) => x[0] >= d)), a = STOPS[k - 1]!, b = STOPS[k]!;
    const f = (d - a[0]) / (b[0] - a[0]);
    for (let j = 0; j < 3; j++) t[i * 3 + j] = a[j + 1]! + (b[j + 1]! - a[j + 1]!) * f;
  }
  return t;
}
function paint(c: HTMLCanvasElement) {
  const k = 1, w = W / k, h = 380 / k;
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  if (!g) return;
  const img = g.createImageData(w, h), col = table();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x * k - CX, dy = y * k - CY, r = Math.hypot(dx, dy), d = r - R;
    if (d < -210 || d > 110) continue;
    const a = Math.atan2(dx, dy); // zero at the lowest point
    const fade = Math.exp(-((a / 0.42) ** 2)) * 0.92 + 0.08 * Math.max(0, 1 - Math.abs(a) / 0.8);
    const threads = d < -8 ? 0.72 + 0.28 * Math.sin(d * 0.42 + Math.sin(a * 23 + d * 0.06) * 2.2) * Math.sin(a * 61 + d * 0.11) : 1;
    const i = (y * w + x) * 4, p = d + 210, j = Math.floor(p) * 3, q = p - Math.floor(p), m = fade * threads, at = (n: number) => (col[j + n]! + ((col[j + 3 + n] ?? 0) - col[j + n]!) * q) * m;
    img.data[i] = at(0); img.data[i + 1] = at(1); img.data[i + 2] = at(2); img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}
export function Rim() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [film, setFilm] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    paint(ref.current!);
    const q = matchMedia("(min-width: 900px) and (orientation: landscape) and (prefers-reduced-motion: no-preference)");
    const set = () => { setFilm(q.matches); if (!q.matches) setReady(false); };
    set();
    q.addEventListener("change", set);
    return () => q.removeEventListener("change", set);
  }, []);
  return (
    <div className={s.rim} aria-hidden>
      <canvas ref={ref} className={`${s.canvas} ${ready ? s.gone : ""}`} />
      {film && <video className={`${s.video} ${ready ? s.on : ""}`} src={VIDEO} width={W} height={H} autoPlay muted loop playsInline preload="auto" tabIndex={-1} onPlaying={() => setReady(true)} onError={() => setReady(false)} />}
    </div>
  );
}
