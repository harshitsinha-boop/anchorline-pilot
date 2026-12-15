"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
/** Asks for fresh figures once a minute, and at once when the reader comes back to the tab. */
export function LiveRefresh() {
  const router = useRouter();
  useEffect(() => {
    const go = () => { if (document.visibilityState === "visible" && navigator.onLine) router.refresh(); };
    const id = setInterval(go, 60_000);
    document.addEventListener("visibilitychange", go);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", go); };
  }, [router]);
  return null;
}
const words = (ms: number) => { const m = Math.max(0, Math.round(ms / 60_000)); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
/** Counts up while the page is open. In the demo the clock stands still, so the age does too. */
export function Ago({ at, now, frozen }: { at: string; now: string; frozen: boolean }) {
  const [t, setT] = useState(() => +new Date(now));
  useEffect(() => { if (frozen) return; const go = () => setT(Date.now()); const first = setTimeout(go, 0); const id = setInterval(go, 30_000); return () => { clearTimeout(first); clearInterval(id); }; }, [frozen, now]);
  return <time dateTime={at}>{words(t - +new Date(at))}</time>;
}
