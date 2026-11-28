// Checks your Readwise token and shows what the cycle posts will see.   READWISE_TOKEN=... npm run readwise
//   node scripts/readwise-check.mjs                    the last 30 days
//   node scripts/readwise-check.mjs --days 90
//   node scripts/readwise-check.mjs --since 2026-07-12 --to 2026-11-22     one cycle
// It downloads fresh each time (nothing is saved), then lists the articles that count as read and the ones that don't, and why.
import { downloadReads, readItems, leftOutReason } from "../_config/readwise.js";
import settings from "../source/_data/readwiseSettings.js";

const args = process.argv.slice(2);
const option = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const token = process.env.READWISE_TOKEN;
if (!token) { console.error("Set READWISE_TOKEN first: READWISE_TOKEN=your-token npm run readwise  (token: readwise.io/access_token)"); process.exit(1); }

const today = new Date().toISOString().slice(0, 10);
const days = Number(option("days") ?? 30);
const from = option("since") ?? new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
const to = option("to") ?? today;

const config = { minProgress: settings.minProgress, excludeTags: settings.excludeTags, excludeDomains: settings.excludeDomains, onlyTags: settings.onlyTags };
console.log(`Asking Readwise for archived articles updated since ${from} ...`);
const all = (await downloadReads({ token, since: from, category: settings.category })).filter((i) => i.readAt >= from && i.readAt <= to);
const counted = readItems(all, config);
const skipped = all.filter((i) => !counted.includes(i));

console.log(`\n${all.length} archived between ${from} and ${to}: ${counted.length} count as read, ${skipped.length} do not.\n`);
for (const item of counted) console.log(`  ${item.readAt}  ${Math.round((item.progress ?? 1) * 100).toString().padStart(3)}%  ${item.title}  (${item.site})`);
if (skipped.length) {
  console.log("\nLeft out:");
  for (const item of skipped) console.log(`  ${item.readAt}  ${item.title}  (${leftOutReason(item, config)})`);
}
console.log("\nIf this does not match what you remember reading, tell me which looks wrong: the date, the progress or the tags.");
