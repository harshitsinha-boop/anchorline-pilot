/** Next.js reads .env.local by itself; scripts need this. Variables already set in the shell win. */
import fs from "node:fs";
for (const f of [".env.local", ".env"]) if (fs.existsSync(f)) process.loadEnvFile(f);
