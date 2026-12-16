"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import s from "./nav.module.css";
const LINKS = [["/", "Overview"], ["/trades", "Trades"], ["/news", "News"], ["/karthik", "Karthik"], ["/family/family-01", "Family"], ["/owner", "Owner"], ["/verify", "Verify"]] as const;
const MORE = [["/ideas", "Ideas skipped"], ["/rules", "Rules"], ["/inbox", "Inbox"], ["/sources", "Sources"], ["/status", "Status"]] as const;
export const Anchor = ({ size = 24 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#1ee377" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="12" cy="5" r="2.4" /><path d="M12 7.6V21M7.5 11h9M4 14c.4 4.2 3.6 7 8 7s7.600-2.800 8-7M2.600 15.800 4 14l2 1.400M21.400 15.800 20 14l-2 1.400" /></svg>;
export function Nav({ active, className = "" }: { active: string; className?: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (!open) return; const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); }; addEventListener("keydown", esc); return () => removeEventListener("keydown", esc); }, [open]);
  const cur = (h: string) => (h === active || (h.startsWith("/family") && active.startsWith("/family")) ? ("page" as const) : undefined);
  return (
    <header className={`${s.nav} ${className}`}>
      <Link href="/" className={s.logo}><Anchor /><span>Anchorline</span></Link>
      <nav className={s.menu} aria-label="Main">{LINKS.map(([h, l]) => <Link key={h} href={h} aria-current={cur(h)}>{l}</Link>)}</nav>
      <Link href="/verify" className={s.cta}>How to verify</Link>
      <button type="button" className={s.burger} aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}><span className="sr">{open ? "Close menu" : "Open menu"}</span><svg width="22" height="22" viewBox="0 0 22 22" stroke="currentColor" strokeWidth="1.800" strokeLinecap="round" aria-hidden>{open ? <path d="M5 5l12 12M17 5 5 17" /> : <path d="M3 6h16M3 11h16M3 16h16" />}</svg></button>
      {open && <nav id="menu" className={s.sheet} aria-label="All pages">{[...LINKS, ...MORE].map(([h, l]) => <Link key={h} href={h} aria-current={cur(h)} onClick={() => setOpen(false)}>{l}</Link>)}</nav>}
    </header>
  );
}
