/**
 * Fills the local database with a simulated pilot, every row marked as demo.
 *   npm run seed-demo              stops on day 3 at 11:00 New York time, mid-pilot
 *   npm run seed-demo -- --full    runs to the end, with the final report
 */
import "./load-env";
import fs from "node:fs";
import path from "node:path";
import { env } from "../lib/config/env";
import { countDemoRows, wipeDemoRows } from "../lib/db";
import { simulate } from "../lib/sim";
process.env.MOCK_MODE = "true";
async function main() {
  if (process.env.DATABASE_URL) throw new Error("DATABASE_URL is set. Demo data only goes into the local database, never into a shared one. Unset it and run again.");
  const dir = path.resolve(env().PGLITE_DIR ?? ".data/pglite");
  if (fs.existsSync(path.join(dir, "postmaster.pid"))) console.log("If the dev server is running, stop it first: the local database takes one user at a time.");
  await wipeDemoRows();
  const full = process.argv.includes("--full");
  const at = await simulate(full ? {} : { days: 3, untilEt: "11:00" });
  console.log(`Seeded ${await countDemoRows()} demo rows. The demo's clock stands at ${at.toISOString()}. Start it with: npm run dev`);
}
main().then(() => process.exit(0), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
