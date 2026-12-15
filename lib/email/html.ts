export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** Only web links are ever made clickable, so a hostile feed cannot plant a javascript: address. */
export const safeUrl = (u: string | null | undefined) => (u && /^https?:\/\//i.test(u) ? u : null);

/** One small document model, rendered to both HTML and plain text so the two can never disagree. */
export type Inline = string | { text: string; href?: string | null; bold?: boolean; tone?: "good" | "bad" | "muted" };
export type Block = { h: string } | { p: Inline[] } | { list: Inline[][] } | { rows: [string, Inline][] } | { note: Inline[] };
const C = { good: "#1f7a33", bad: "#b3261e", muted: "#6b6780" } as const;
const inHtml = (x: Inline): string => {
  if (typeof x === "string") return esc(x);
  let t = esc(x.text);
  if (x.bold) t = `<strong>${t}</strong>`;
  if (x.tone) t = `<span style="color:${C[x.tone]}">${t}</span>`;
  const u = safeUrl(x.href);
  return u ? `<a href="${esc(u)}" style="color:#6d18c9">${t}</a>` : t;
};
const inText = (x: Inline): string => (typeof x === "string" ? x : safeUrl(x.href) ? `${x.text} (${x.href})` : x.text);

export function renderBlocks(title: string, banner: string | null, blocks: Block[], footer: Inline[]): { html: string; text: string } {
  const body = blocks.map((b) => {
    if ("h" in b) return `<h2 style="font-size:16px;line-height:1.3;margin:26px 0 8px;color:#14101f">${esc(b.h)}</h2>`;
    if ("p" in b) return `<p style="margin:0 0 10px">${b.p.map(inHtml).join("")}</p>`;
    if ("note" in b) return `<p style="margin:0 0 12px;padding:10px 12px;background:#f4eefc;border-left:3px solid #9312ff">${b.note.map(inHtml).join("")}</p>`;
    if ("list" in b) return `<ul style="margin:0 0 10px;padding-left:20px">${b.list.map((l) => `<li style="margin:0 0 7px">${l.map(inHtml).join("")}</li>`).join("")}</ul>`;
    return `<table role="presentation" style="border-collapse:collapse;margin:0 0 10px;width:100%">${b.rows.map(([k, v]) => `<tr><td style="padding:5px 12px 5px 0;color:#6b6780;border-bottom:1px solid #ece8f3;vertical-align:top">${esc(k)}</td><td style="padding:5px 0;border-bottom:1px solid #ece8f3;text-align:right">${inHtml(v)}</td></tr>`).join("")}</table>`;
  }).join("\n");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title></head><body style="margin:0;background:#ffffff;color:#14101f;font:15px/1.55 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif"><div style="max-width:620px;margin:0 auto;padding:24px 18px">${banner ? `<p style="margin:0 0 14px;padding:8px 12px;background:#fff3cd;color:#5c4400"><strong>${esc(banner)}</strong></p>` : ""}<h1 style="font-size:20px;line-height:1.3;margin:0 0 12px">${esc(title)}</h1>\n${body}\n<p style="margin:28px 0 0;padding-top:12px;border-top:1px solid #ece8f3;color:#6b6780;font-size:13px">${footer.map(inHtml).join("")}</p></div></body></html>`;
  const text = [banner ? `[${banner}]\n` : "", title, "=".repeat(Math.min(60, title.length)), "", ...blocks.map((b) => ("h" in b ? `\n${b.h.toUpperCase()}` : "p" in b ? b.p.map(inText).join("") : "note" in b ? `* ${b.note.map(inText).join("")}` : "list" in b ? b.list.map((l) => `- ${l.map(inText).join("")}`).join("\n") : b.rows.map(([k, v]) => `${k}: ${inText(v)}`).join("\n"))), "", "--", footer.map(inText).join("")].join("\n").trim();
  return { html, text };
}
