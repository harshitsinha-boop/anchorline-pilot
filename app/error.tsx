"use client";
import Link from "next/link";
import { s } from "@/components/plain";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return <div className={s.page}><main className={s.head}><h1>This page could not load its figures</h1><p>The system keeps trading by its rules while a page is unavailable. Try again in a moment.</p><p><button type="button" className={s.btn} onClick={() => reset()}>Try again</button></p><p><Link className="link" href="/">Go to the overview</Link></p></main></div>;
}
