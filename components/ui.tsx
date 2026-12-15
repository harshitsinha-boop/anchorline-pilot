import Link from "next/link";
import { pct, usd } from "@/lib/email/report";
import { safeUrl } from "@/lib/email/html";
import s from "./ui.module.css";
export { pct, s, usd };
export const Card = ({ title, lead, children, className = "", id }: { title?: string; lead?: React.ReactNode; children?: React.ReactNode; className?: string; id?: string }) => <section id={id} className={`${s.card} ${className}`}>{title && <h2>{title}</h2>}{lead && <p className={s.lead}>{lead}</p>}{children}</section>;
export const Tile = ({ label, value, note, tone }: { label: string; value: React.ReactNode; note?: React.ReactNode; tone?: string }) => <div className={s.tile}><span>{label}</span><strong className={tone}>{value}</strong>{note && <small>{note}</small>}</div>;
export const Tag = ({ tone = "", children }: { tone?: "good" | "bad" | "warn" | "violet" | ""; children: React.ReactNode }) => <span className={`${s.tag} ${tone ? s[tone] : ""}`}>{children}</span>;
export const Empty = ({ children = "No data yet." }: { children?: React.ReactNode }) => <p className={s.empty}>{children}</p>;
/** Outside links come from news feeds, so only http and https addresses are ever used. */
export const Ext = ({ href, children }: { href: string; children: React.ReactNode }) => { const u = safeUrl(href); return u ? <a className="link" href={u} target="_blank" rel="noopener noreferrer nofollow">{children}<span className="sr"> (opens in a new tab)</span></a> : <span>{children}</span>; };
export const To = ({ href, children }: { href: string; children: React.ReactNode }) => <Link className="link" href={href}>{children}</Link>;
export const tone = (x: number | null | undefined) => (x == null || Math.abs(x) < 0.005 ? "" : x > 0 ? "up" : "down");
export const Verified = ({ v }: { v: string }) => (v === "alpaca_verified" ? <Tag tone="good">✓ Alpaca-verified</Tag> : v === "mismatch" ? <Tag tone="bad">✕ Mismatch</Tag> : <Tag>Not checked yet</Tag>);
export const KV = ({ rows }: { rows: [React.ReactNode, React.ReactNode][] }) => <dl className={s.kv}>{rows.map(([k, v], i) => <div key={i}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
