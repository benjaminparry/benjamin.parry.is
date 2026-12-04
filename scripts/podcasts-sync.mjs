// Asks your Audiobookshelf server what you have finished and saves the podcast episodes in
// source/_data/podcastHistory.json, which the cycle posts read.   npm run podcasts
//   npm run podcasts                         save, then show the last 30 days
//   npm run podcasts -- --dry                show what would change, save nothing
//   npm run podcasts -- --days 90
//   npm run podcasts -- --since 2026-07-12 --to 2026-11-22     show one cycle
// Needs AUDIOBOOKSHELF_URL and AUDIOBOOKSHELF_TOKEN in your .env file. Run it at home: the server is on your home network.
// Finished books are never saved. They are listed at the end, ready to paste into a post in source/reading/.
import { fileURLToPath } from "node:url";
import { downloadFinished, readHistory, syncHistory, writeHistory, visibleEpisodes } from "../_config/audiobookshelf.js";
import settings from "../source/_data/audiobookshelfSettings.js";

const args = process.argv.slice(2);
const option = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const dry = args.includes("--dry");
const { AUDIOBOOKSHELF_URL: url, AUDIOBOOKSHELF_TOKEN: token } = process.env;
if (!url || !token) {
  console.error("Set AUDIOBOOKSHELF_URL and AUDIOBOOKSHELF_TOKEN in your .env file (see docs/audiobookshelf.md), for example:\n  AUDIOBOOKSHELF_URL=http://192.168.1.20:13378\n  AUDIOBOOKSHELF_TOKEN=your-token");
  process.exit(1);
}

const file = process.env.PODCAST_HISTORY_FILE || fileURLToPath(new URL("../source/_data/podcastHistory.json", import.meta.url));   // the variable is for the tests
const today = new Date().toISOString().slice(0, 10);
const from = option("since") ?? new Date(Date.now() - Number(option("days") ?? 30) * 86_400_000).toISOString().slice(0, 10);
const to = option("to") ?? today;

try {
  console.log(`Asking Audiobookshelf at ${url} ...`);
  const found = await downloadFinished({ url, token, timeZone: settings.timeZone });
  const saved = readHistory(file);
  const { history, added, removed, left } = syncHistory(saved, found.episodes, settings);

  console.log(`\nThe server reports ${found.episodes.length} finished podcast episodes and ${found.books.length} finished books.`);
  if (found.problems.length) console.log(`${found.problems.length} could not be looked up (taken off the server since). Anything already saved is kept.`);

  if (dry) console.log(`\nDry run, nothing saved. It would add ${added.length} and remove ${removed.length}.`);
  else {
    writeHistory(file, history);
    console.log(`\nSaved ${history.length} episodes in source/_data/podcastHistory.json: ${added.length} new, ${removed.length} removed.`);
  }
  for (const e of added) console.log(`  + ${e.finished}  ${e.title}  (${e.show})`);
  for (const e of removed) console.log(`  - ${e.finished}  ${e.title}  (${e.show})`);

  const inWindow = (e) => e.finished >= from && e.finished <= to;
  const counted = visibleEpisodes(history, settings).filter(inWindow);
  console.log(`\nBetween ${from} and ${to}, ${counted.length} podcast episodes will be listed:`);
  for (const e of counted) console.log(`  ${e.finished}  ${e.title}  (${e.show})${e.url ? "" : "  [no link]"}`);

  const hidden = left.filter(({ episode }) => inWindow(episode));
  if (hidden.length) {
    console.log("\nLeft out, and not saved:");
    for (const { episode, reason } of hidden) console.log(`  ${episode.finished}  ${episode.title}  (${episode.show}: ${reason})`);
  }

  const books = found.books.filter(inWindow).sort((a, b) => a.finished.localeCompare(b.finished));
  if (books.length) {
    console.log("\nBooks finished in that time. Not saved anywhere. For a post in source/reading/, add to its read: list:");
    for (const b of books) {
      console.log(`\n  ${b.title}${b.author ? `, ${b.author}` : ""}`);
      console.log(`    - ${b.started ? `started: ${b.started}\n      ` : ""}finished: ${b.finished}\n      context: audio`);
    }
  }
} catch (error) {
  console.error(`\nStopped: ${error.message}`);
  process.exit(1);
}
