// Checks your Readwise token and shows what the cycle posts will see.   READWISE_TOKEN=... npm run readwise
//   node scripts/readwise-check.mjs                    the last 30 days
//   node scripts/readwise-check.mjs --days 90
//   node scripts/readwise-check.mjs --since 2026-07-12 --to 2026-11-22     one cycle
// It downloads fresh each time (nothing is saved), then shows the sentence for the cycle ("4 articles added, 6 read."),
// the articles that count as read and the ones that don't, and why, and the ones that count as added.
import { downloadReader, readItems, addedItems, leftOutReason } from "../_config/readwise.js";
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
console.log(`Asking Readwise for articles updated since ${from} (new, later, shortlist and archive, one at a time, so this takes a little while) ...`);
const downloaded = await downloadReader({ token, since: from, category: settings.category });

const all = downloaded.items.filter((i) => i.readAt >= from && i.readAt <= to);
const counted = readItems(all, config);
const skipped = all.filter((i) => !counted.includes(i));
const addedAll = downloaded.added.filter((a) => a.addedAt >= from && a.addedAt <= to);
const added = addedItems(addedAll, config);
const hiddenAdded = addedAll.length - added.length;

console.log(`\nFor the post: "${added.length} ${added.length === 1 ? "article" : "articles"} added, ${counted.length} read."\n`);
console.log(`READ: ${all.length} archived between ${from} and ${to}: ${counted.length} count as read, ${skipped.length} do not.\n`);
for (const item of counted) console.log(`  ${item.readAt}  ${Math.round((item.progress ?? 1) * 100).toString().padStart(3)}%  ${item.title}  (${item.site})`);
if (skipped.length) {
  console.log("\nLeft out:");
  for (const item of skipped) console.log(`  ${item.readAt}  ${item.title}  (${leftOutReason(item, config)})`);
}

console.log(`\nADDED: ${addedAll.length} added between ${from} and ${to}: ${added.length} count${hiddenAdded ? `, ${hiddenAdded} kept out by your privacy settings (not listed here)` : ""}.\n`);
for (const item of added) console.log(`  ${item.addedAt}  ${item.site || "(no website)"}  ${item.url || ""}`);
console.log("\nIf the numbers do not match what you remember, tell me which looks wrong: the read date, the progress, the added date or the tags.");
