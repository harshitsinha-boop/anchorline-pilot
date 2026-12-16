"use client";
import { useEffect, useRef, useState } from "react";
import s from "./news.module.css";
/** A moving row. It stops under the pointer, while something in it has focus, and with its button. The second copy only fills the gap and is hidden from screen readers. */
export function Marquee({ children, label, speed = 45, className = "" }: { children: React.ReactNode; label: string; speed?: number; className?: string }) {
  const [off, setOff] = useState(false), [time, setTime] = useState(60), [copies, setCopies] = useState(1);
  const one = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = one.current!;
    const size = () => { if (!el.offsetWidth) return; setTime(Math.max(12, el.offsetWidth / speed)); setCopies(Math.max(1, Math.ceil(el.parentElement!.parentElement!.offsetWidth / el.offsetWidth))); };
    const o = new ResizeObserver(size);
    o.observe(el); o.observe(el.parentElement!.parentElement!);
    return () => o.disconnect();
  }, [speed]);
  return <div className={`${s.marquee} ${className} ${off ? s.off : ""}`} role="region" aria-label={label}>
    <div className={s.window}><div className={s.track} style={{ "--time": `${time}s` } as React.CSSProperties}><div ref={one} className={s.set}>{children}</div>{Array.from({ length: copies }, (_, i) => <div key={i} className={s.set} aria-hidden inert>{children}</div>)}</div></div>
    <button type="button" className={s.pause} onClick={() => setOff(!off)} aria-pressed={off}><svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden>{off ? <path d="M2 1l9 5-9 5z" /> : <path d="M2 1h3v10H2zM7 1h3v10H7z" />}</svg><span className="sr">{off ? "Play" : "Pause"} {label}</span></button>
  </div>;
}
