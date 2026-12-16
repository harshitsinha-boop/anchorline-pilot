import { ImageResponse } from "next/og";
export const alt = "Anchorline reads the news and trades by the rules. A paper-money pilot: story, rating, reason, 12 checks, trade.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
const STEPS = ["News story", "Rating", "Reason", "12 checks", "Trade"];
/** The card shown when the link is shared. It carries no results, because a saved picture would go out of date. */
export default function Image() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "58px 70px", color: "#fff", backgroundColor: "#030906", backgroundImage: "linear-gradient(100deg, #0a5a30 0%, #052414 30%, #050706 52%, #2a0907 76%, #7c1710 100%)" }}>
      <svg width="1200" height="630" viewBox="0 0 1200 630" style={{ position: "absolute", left: 0, top: 0 }}><path d="M800 372 850 318 900 345 955 268 1005 296 1050 222 1130 160" fill="none" stroke="#17be62" strokeWidth="5" strokeLinejoin="round" opacity="0.9" /><path d="M1097 164 1131 159 1120 192" fill="none" stroke="#afebca" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" opacity="0.8" /><path d="M800 225 850 272 900 246 955 330 1005 304 1050 372 1130 425" fill="none" stroke="#ff5347" strokeWidth="5" strokeLinejoin="round" opacity="0.9" /><path d="M1098 412 1132 427 1140 392" fill="none" stroke="#ffc9c4" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 34 }}><svg width="50" height="50" viewBox="0 0 24 24" fill="none" stroke="#afebca" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="5" r="2.4" /><path d="M12 7.6V21M7.5 11h9M4 14c.4 4.2 3.6 7 8 7s7.6-2.8 8-7" /></svg>Anchorline</div>
      <div style={{ display: "flex", flexDirection: "column", fontSize: 82, lineHeight: 1.08, letterSpacing: -3 }}><span>Reads the news.</span><span style={{ color: "#aceac8" }}>Trades by the rules.</span></div>
      <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 25 }}>{STEPS.flatMap((x, i) => [...(i ? [<svg key={`a${x}`} width="38" height="20" viewBox="0 0 38 20" fill="none" stroke="#8ce2b3" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M2 10H35M27 2l8 8-8 8" /></svg>] : []), <span key={x} style={{ display: "flex", padding: "11px 21px", borderRadius: 14, border: "2px solid #25a25d", backgroundColor: "#0d2116" }}>{x}</span>])}</div>
        <span style={{ fontSize: 26, color: "#bed9ca" }}>A $100,000 paper-money pilot in US stocks. Live dashboard.</span>
      </div>
    </div>, size);
}
