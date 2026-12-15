/** Checks every setting and service, and prints one line each. Exits 1 if anything that matters is red. */
import "./load-env";
import { runDoctor } from "../lib/ops/doctor";
import { syncDemoClock } from "../lib/ops/clock";
const C = { ok: "\x1b[32m", bad: "\x1b[31m", warn: "\x1b[33m", off: "\x1b[0m" };
async function main() {
  await syncDemoClock();
  const r = await runDoctor();
  let area = "";
  for (const c of r) {
    if (c.area !== area) { area = c.area; console.log(`\n${area}`); }
    const [col, word] = c.ok === true ? [C.ok, "OK  "] : c.ok === false ? [C.bad, "FAIL"] : [C.warn, "NOTE"];
    console.log(`  ${col}${word}${C.off}  ${c.name.padEnd(34)} ${c.detail}`);
  }
  const bad = r.filter((c) => c.ok === false).length, notes = r.filter((c) => c.ok === null).length;
  console.log(`\n${bad ? `${C.bad}${bad} to fix${C.off}` : `${C.ok}Everything required is working${C.off}`}${notes ? `, ${notes} notes` : ""}.`);
  return bad ? 1 : 0;
}
main().then((c) => process.exit(c), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
