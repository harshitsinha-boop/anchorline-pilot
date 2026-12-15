/** Looks for keys in every file Git tracks or would add. Runs in CI next to gitleaks, and needs nothing installed. */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
const RULES: [string, RegExp][] = [
  ["Anthropic key", /sk-ant-[a-z0-9]+-[A-Za-z0-9_-]{20,}/], ["Alpaca paper key", /\bPK[A-Z0-9]{16,24}\b/], ["Alpaca live key", /\bAK[A-Z0-9]{18,24}\b/], ["AgentMail key", /\bam_[A-Za-z0-9_]{24,}\b/],
  ["Webhook secret", /\bwhsec_[A-Za-z0-9+/=]{24,}/], ["Supabase secret key", /\bsb_secret_[A-Za-z0-9_-]{16,}/], ["JSON web token", /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}/],
  ["Database password", /postgres(?:ql)?:\/\/[^\s:/@]+:(?!(?:p|password|\[?YOUR)[^\s@]*@)[^\s@]{6,}@/i], ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{30,}/], ["Private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/], ["ElevenLabs key", /\bsk_[a-f0-9]{40,}\b/],
];
const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
let bad = 0;
for (const f of files) {
  if (/(^|\/)\.env/.test(f) && f !== ".env.example") { console.error(`${f}: an env file must not be in Git`); bad++; continue; }
  if (!fs.existsSync(f) || fs.statSync(f).size > 2_000_000 || f === "package-lock.json") continue;
  fs.readFileSync(f, "utf8").split("\n").forEach((line, i) => { for (const [name, rx] of RULES) if (rx.test(line)) { console.error(`${f}:${i + 1}: looks like a ${name}`); bad++; } });
}
for (const [i, l] of fs.readFileSync(".env.example", "utf8").split("\n").entries()) if (/^(?:.*(?:KEY|SECRET|TOKEN|PASSWORD).*|DATABASE_URL.*)=\S/.test(l)) { console.error(`.env.example:${i + 1}: must be empty`); bad++; }
console.log(bad ? `${bad} possible secrets found` : `${files.length} files checked, no secrets found`);
process.exit(bad ? 1 : 0);
