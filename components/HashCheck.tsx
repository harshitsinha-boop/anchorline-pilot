"use client";
import { useState } from "react";
import s from "./ui.module.css";
/** Recomputes the fingerprint in the reader's own browser, so nobody has to take the stored one on trust. */
export function HashCheck({ text, expected }: { text: string; expected: string }) {
  const [r, setR] = useState<string | null>(null);
  const go = async () => { try { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)); setR([...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("")); } catch { setR("unavailable"); } };
  return <div className={s.row}><button type="button" className={`${s.btn} ${s.dark}`} onClick={go}>Check the fingerprint</button><span role="status">{r && (r === expected ? <span className="up">✓ The text above still gives the same fingerprint.</span> : r === "unavailable" ? <span className="muted">This browser only allows the check on a secure page.</span> : <span className="down">✕ The text gives a different fingerprint: <span className="mono">{r}</span></span>)}</span></div>;
}
