import s from "./candles.module.css";
/** Decoration only: a drawn stock chart with no prices on it. It drops and climbs on both sides so the headline stays clear. */
const W = 1672, H = 651, STEP = 19, N = Math.ceil(W / STEP) + 1;
const PATH: [number, number][] = [[-20, 120], [70, 250], [150, 450], [205, 535], [245, 430], [290, 265], [360, 160], [500, 200], [600, 140], [720, 188], [836, 135], [960, 182], [1080, 128], [1190, 178], [1325, 150], [1400, 260], [1450, 430], [1490, 520], [1535, 420], [1600, 250], [1700, 105]];
function level(x: number): number {
  const i = Math.min(PATH.length - 1, Math.max(1, PATH.findIndex((p) => p[0] >= x))), a = PATH[i - 1]!, b = PATH[i]!;
  const t = (x - a[0]) / (b[0] - a[0]);
  return a[1] + (b[1] - a[1]) * (t * t * (3 - 2 * t));
}
let seed = 20261216;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const r1 = (n: number) => Math.round(n * 10) / 10;
const BARS = (() => {
  let open = level(0);
  return Array.from({ length: N }, (_, i) => {
    const x = i * STEP, near = level(x + STEP);
    let close = near + (rnd() - 0.5) * 34;
    if (Math.abs(close - open) < 5) close = open + (rnd() < 0.5 ? -7 : 7);
    const b = { x, up: close < open, top: r1(Math.min(open, close)), h: r1(Math.abs(close - open)), hi: r1(Math.min(open, close) - 4 - rnd() * 18), lo: r1(Math.max(open, close) + 4 + rnd() * 18), vol: r1(10 + Math.abs(close - open) * 0.55 + rnd() * 16), close: r1(close), swing: r1(6 + rnd() * 9), pace: r1(1.6 + rnd() * 2.2) };
    open = close;
    return b;
  });
})();
const AVERAGE = BARS.map((b, i) => { const k = BARS.slice(Math.max(0, i - 6), i + 1); return `${i ? "L" : "M"}${b.x} ${r1(k.reduce((a, c) => a + c.close, 0) / k.length)}`; }).join("");
export function Candles() {
  return <div className={s.wrap} aria-hidden><svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMin slice">
    {[130, 230, 330, 430, 530].map((y) => <path key={y} className={s.grid} d={`M0 ${y}H${W}`} />)}
    <g className={s.volume}>{BARS.map((b) => <path key={b.x} className={b.up ? s.up : s.down} d={`M${b.x - 5.5} ${H}v-${b.vol}h11v${b.vol}z`} />)}</g>
    {BARS.map((b, i) => <g key={b.x} className={`${s.build} ${b.up ? s.up : s.down}`} style={{ "--i": i, "--swing": `${b.swing}px`, "--pace": `${b.pace}s`, transformOrigin: `${b.x}px ${b.up ? b.lo : b.hi}px` } as React.CSSProperties}>
      <g className={s.wave}><path className={s.wick} d={`M${b.x} ${b.hi}V${b.lo}`} /><rect className={s.body} x={b.x - 5.5} y={b.top} width="11" height={b.h} rx="1.5" /></g>
    </g>)}
    <path className={s.average} d={AVERAGE} pathLength={1} />
    {[s.up, s.down, s.up].map((c, i) => <g key={i} className={`${s.streak} ${c}`} style={{ "--n": i } as React.CSSProperties}><path className={s.halo} d={AVERAGE} pathLength={1} /><path className={s.core} d={AVERAGE} pathLength={1} /></g>)}
  </svg></div>;
}
