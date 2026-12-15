/** Deletes every row marked as demo, and nothing else. Real rows are never touched. */
import "./load-env";
import { countDemoRows, wipeDemoRows } from "../lib/db";
async function main() {
  const n = await countDemoRows();
  await wipeDemoRows();
  const left = await countDemoRows();
  console.log(n ? `Removed ${n} demo rows. ${left} left.` : "No demo rows. Nothing to remove.");
  return left ? 1 : 0;
}
main().then((c) => process.exit(c), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
