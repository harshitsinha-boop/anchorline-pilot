"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import s from "./ui.module.css";
/** Give it key={slug}, so the browser's back button also puts the right family back in the box. */
export function FamilyPicker({ slug, families }: { slug: string; families: { slug: string; name: string }[] }) {
  const router = useRouter();
  const [to, setTo] = useState(slug), [busy, start] = useTransition();
  const go = (x: string) => { setTo(x); start(() => router.push(`/family/${x}`)); };
  return (
    <div className={s.pick}>
      <label htmlFor="family">Choose a family</label>
      <select id="family" value={to} onChange={(e) => go(e.target.value)} aria-busy={busy}>{families.map((f) => <option key={f.slug} value={f.slug}>{f.name}</option>)}</select>
      <span role="status" className="muted">{busy ? "Opening…" : ""}</span>
    </div>
  );
}
