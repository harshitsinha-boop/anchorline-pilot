export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** Only web links are ever made clickable, so a hostile feed cannot plant a javascript: address. */
export const safeUrl = (u: string | null | undefined) => (u && /^https?:\/\//i.test(u) ? u : null);

/** One small document model, rendered to both HTML and plain text so the two can never disagree. */
export type Inline = string | { text: string; href?: string | null; bold?: boolean; tone?: "good" | "bad" | "muted" };
export type Stat = { label: string; value: string; sub?: string; tone?: "good" | "bad" };
/** `who` gives a bar a fixed colour. Without it, a gain is green and a loss is red. */
export type Bar = { label: string; value: number; text: string; who?: "us" | "other"; href?: string; sub?: string };
/** `floor`: the value must stay above `limit`. Otherwise it must stay at or below it. `goal`: a target to reach. */
export type Meter = { label: string; value: number; limit: number; text: string; kind: "cap" | "floor" | "goal" };
export type Card = { tag: string; right?: Inline; lines: Inline[][] };
export type Block =
  | { h: string } | { p: Inline[] } | { list: Inline[][] } | { rows: [string, Inline][] } | { note: Inline[] }
  | { stats: Stat[] } | { bars: Bar[]; caption?: string } | { meters: Meter[]; caption?: string } | { cards: Card[] } | { changes: { label: string; before: string; after: string }[] } | { buttons: { text: string; href: string }[] };

const C = { good: "#1f7a33", bad: "#b3261e", muted: "#6b6780" } as const;
const INK = "#0f1d16", LINE = "#d7ebe0", ACCENT = "#0e7a3e", DEEP = "#0c6233", TRACK = "#dceee5", GREY = "#8a8599";
const inHtml = (x: Inline): string => {
  if (typeof x === "string") return esc(x);
  let t = esc(x.text);
  if (x.bold) t = `<strong>${t}</strong>`;
  if (x.tone) t = `<span style="color:${C[x.tone]}">${t}</span>`;
  const u = safeUrl(x.href);
  return u ? `<a href="${esc(u)}" style="color:#0e7a3e">${t}</a>` : t;
};
const inText = (x: Inline): string => (typeof x === "string" ? x : safeUrl(x.href) ? `${x.text} (${x.href})` : x.text);

// Charts are table cells with background colours: mail apps strip drawn graphics and often hide images.
const table = (inner: string, style = "") => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;${style}">${inner}</table>`;
const cell = (w: number, color: string, h = 12) => (w > 0 ? `<td width="${w.toFixed(1)}%" bgcolor="${color}" style="width:${w.toFixed(1)}%;height:${h}px;line-height:${h}px;font-size:0;background:${color}">&nbsp;</td>` : "");
const strip = (...parts: [number, string][]) => table(`<tr>${parts.map(([w, c]) => cell(w, c)).join("")}</tr>`, "table-layout:fixed;");
const share = (x: number, of: number) => (of > 0 && Number.isFinite(x) ? Math.max(0, Math.min(100, (x / of) * 100)) : 0);
const caption = (t?: string) => (t ? `<p style="margin:0 0 14px;color:${C.muted};font-size:13px">${esc(t)}</p>` : "");

function bars(list: Bar[]): string {
  const top = Math.max(...list.map((b) => Math.abs(b.value)), 1e-9), two = list.some((b) => b.value < 0);
  return table(list.map((b) => {
    const w = b.value === 0 ? 0 : Math.max(2, share(Math.abs(b.value), top)), color = b.who ? (b.who === "us" ? ACCENT : GREY) : b.value < 0 ? C.bad : C.good;
    const plot = two
      ? b.value < 0 ? strip([(100 - w) / 2, TRACK], [w / 2, color], [50, TRACK]) : strip([50, TRACK], [w / 2, color], [(100 - w) / 2, TRACK])
      : strip([w, color], [100 - w, TRACK]);
    return `<tr><td style="width:34%;padding:6px 10px 6px 0;font-size:14px">${b.href ? inHtml({ text: b.label, href: b.href, bold: true }) : esc(b.label)}${b.sub ? `<div style="color:${C.muted};font-size:12px;line-height:1.4">${esc(b.sub)}</div>` : ""}</td><td style="padding:6px 0">${plot}</td><td style="width:20%;padding:6px 0 6px 10px;font-size:14px;text-align:right;white-space:nowrap"><strong>${esc(b.text)}</strong></td></tr>`;
  }).join(""), "margin:0 0 6px;");
}
function meters(list: Meter[]): string {
  return list.map((m) => {
    const broken = m.kind === "cap" ? m.value > m.limit : m.kind === "floor" ? m.value < m.limit : false;
    const main = broken ? C.bad : ACCENT, v = m.kind === "floor" ? share(m.value, 100) : share(m.value, m.limit), f = m.kind === "floor" ? Math.min(v, m.limit) : 0;
    return `${table(`<tr><td style="padding:0 0 4px;font-size:14px">${esc(m.label)}</td><td style="padding:0 0 4px 10px;font-size:14px;text-align:right"><strong>${esc(m.text)}</strong></td></tr>`)}${strip([f, broken ? C.bad : DEEP], [v - f, main], [100 - v, TRACK])}<div style="height:12px;line-height:12px;font-size:0">&nbsp;</div>`;
  }).join("");
}
const html = (b: Block): string => {
  if ("h" in b) return `<h2 style="font-size:17px;line-height:1.3;margin:28px 0 10px;color:${INK}">${esc(b.h)}</h2>`;
  if ("p" in b) return `<p style="margin:0 0 12px">${b.p.map(inHtml).join("")}</p>`;
  if ("note" in b) return table(`<tr><td bgcolor="#e3f8ed" style="padding:12px 14px;background:#e3f8ed;border-radius:8px">${b.note.map(inHtml).join("")}</td></tr>`, "margin:0 0 14px;");
  if ("list" in b) return `<ul style="margin:0 0 12px;padding-left:20px">${b.list.map((l) => `<li style="margin:0 0 7px">${l.map(inHtml).join("")}</li>`).join("")}</ul>`;
  if ("stats" in b) return table(`<tr>${b.stats.map((s) => `<td width="${Math.floor(100 / b.stats.length)}%" style="padding:0 10px 0 0;vertical-align:top"><div style="color:${C.muted};font-size:13px">${esc(s.label)}</div><div style="font-size:22px;line-height:1.3;font-weight:700;color:${s.tone ? C[s.tone] : INK}">${esc(s.value)}</div>${s.sub ? `<div style="color:${C.muted};font-size:13px">${esc(s.sub)}</div>` : ""}</td>`).join("")}</tr>`, "margin:0 0 18px;");
  if ("bars" in b) return bars(b.bars) + caption(b.caption);
  if ("meters" in b) return meters(b.meters) + caption(b.caption);
  if ("cards" in b) return b.cards.map((c) => table(`<tr><td style="padding:12px 14px;border:1px solid ${LINE};border-radius:8px">${table(`<tr><td style="padding:0 0 4px;font-size:16px"><strong>${esc(c.tag)}</strong></td>${c.right ? `<td style="padding:0 0 4px 10px;font-size:15px;text-align:right">${inHtml(c.right)}</td>` : ""}</tr>`)}${c.lines.map((l) => `<div style="font-size:14px;margin:2px 0 0">${l.map(inHtml).join("")}</div>`).join("")}</td></tr>`, "margin:0 0 10px;border-collapse:separate;")).join("");
  if ("changes" in b) return b.changes.map((c) => table(`<tr><td style="padding:10px 14px;border:1px solid ${LINE};border-radius:8px"><div style="color:${C.muted};font-size:13px">${esc(c.label)}</div><div style="font-size:18px;line-height:1.5"><span style="color:${C.muted};text-decoration:line-through">${esc(c.before)}</span> &nbsp;→&nbsp; <strong style="color:${ACCENT}">${esc(c.after)}</strong></div></td></tr>`, "margin:0 0 10px;border-collapse:separate;")).join("");
  if ("buttons" in b) return `<div style="margin:22px 0 4px">${b.buttons.filter((x) => safeUrl(x.href)).map((x, i) => `<a href="${esc(x.href)}" style="display:inline-block;margin:0 8px 8px 0;padding:10px 16px;border-radius:8px;font-size:14px;font-weight:600;text-decoration:none;${i ? `border:1px solid ${ACCENT};color:${ACCENT}` : `border:1px solid ${ACCENT};background:${ACCENT};color:#ffffff`}">${esc(x.text)}</a>`).join("")}</div>`;
  return table(b.rows.map(([k, v]) => `<tr><td style="padding:7px 12px 7px 0;color:${C.muted};border-bottom:1px solid ${LINE};vertical-align:top;font-size:14px">${esc(k)}</td><td style="padding:7px 0;border-bottom:1px solid ${LINE};text-align:right;font-size:14px">${inHtml(v)}</td></tr>`).join(""), "margin:0 0 12px;");
};
const text = (b: Block): string => {
  if ("h" in b) return `\n${b.h.toUpperCase()}`;
  if ("p" in b) return b.p.map(inText).join("");
  if ("note" in b) return `* ${b.note.map(inText).join("")}`;
  if ("list" in b) return b.list.map((l) => `- ${l.map(inText).join("")}`).join("\n");
  if ("stats" in b) return b.stats.map((s) => `${s.label}: ${s.value}${s.sub ? ` (${s.sub})` : ""}`).join("\n");
  if ("bars" in b) return [...b.bars.map((x) => `${x.label}: ${x.text}${x.sub ? `, ${x.sub}` : ""}${x.href ? ` (${x.href})` : ""}`), ...(b.caption ? [b.caption] : [])].join("\n");
  if ("meters" in b) return [...b.meters.map((x) => `${x.label}: ${x.text}`), ...(b.caption ? [b.caption] : [])].join("\n");
  if ("cards" in b) return b.cards.map((c) => `- ${c.tag}${c.right ? `, ${inText(c.right)}` : ""}\n${c.lines.map((l) => `  ${l.map(inText).join("")}`).join("\n")}`).join("\n");
  if ("changes" in b) return b.changes.map((c) => `${c.label}: ${c.before} → ${c.after}`).join("\n");
  if ("buttons" in b) return b.buttons.map((x) => `${x.text}: ${x.href}`).join("\n");
  return b.rows.map(([k, v]) => `${k}: ${inText(v)}`).join("\n");
};

export function renderBlocks(title: string, banner: string | null, blocks: Block[], footer: Inline[]): { html: string; text: string } {
  const head = table(`<tr><td bgcolor="#0a1c12" style="padding:22px 24px;background:#0a1c12;background-image:linear-gradient(120deg,#0a1c12 45%,#0f7c40);border-radius:12px 12px 0 0"><div style="color:#b9edd0;font-size:14px;font-weight:600">Anchorline pilot</div><h1 style="margin:4px 0 0;font-size:23px;line-height:1.3;color:#ffffff">${esc(title)}</h1></td></tr>`);
  const out = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title></head><body style="margin:0;background:#e6f3ec;color:${INK};font:15px/1.55 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif"><div style="max-width:620px;margin:0 auto;padding:20px 10px">${banner ? `<p style="margin:0 0 12px;padding:8px 12px;background:#fff3cd;color:#5c4400"><strong>${esc(banner)}</strong></p>` : ""}${head}<div style="background:#ffffff;padding:22px 24px;border-radius:0 0 12px 12px">\n${blocks.map(html).join("\n")}\n<p style="margin:26px 0 0;padding-top:14px;border-top:1px solid ${LINE};color:${C.muted};font-size:13px">${footer.map(inHtml).join("")}</p></div></div></body></html>`;
  const plain = [banner ? `[${banner}]\n` : "", title, "=".repeat(Math.min(60, title.length)), "", ...blocks.map(text), "", "--", footer.map(inText).join("")].join("\n").trim();
  return { html: out, text: plain };
}
