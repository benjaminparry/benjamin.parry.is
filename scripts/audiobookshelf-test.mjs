// Tests _config/audiobookshelf.js and scripts/podcasts-sync.mjs against a pretend Audiobookshelf: no real server,
// no token. The CLI is run for real against a small web server started here.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dayInZone, baseOf, toEpisode, toBook, leftOutReason, visibleEpisodes, downloadFinished, syncHistory, readHistory, writeHistory } from "../_config/audiobookshelf.js";

let n = 0, ok = 0;
const check = (name, c, detail) => { n++; if (c) ok++; else console.log("FAIL", name, detail ?? ""); };
const ms = (iso) => Date.parse(iso);

// ---- days
check("a November evening is the same day in London", dayInZone(ms("2026-11-21T23:30:00Z"), "Europe/London") === "2026-11-21");
check("a summer late-night finish is the next day in London (BST)", dayInZone(ms("2026-07-14T23:30:00Z"), "Europe/London") === "2026-07-15");
check("the zone is a setting", dayInZone(ms("2026-07-14T23:30:00Z"), "UTC") === "2026-07-14" && dayInZone(ms("2026-11-21T23:30:00Z"), "Asia/Tokyo") === "2026-11-22");
check("seconds are accepted as well as milliseconds", dayInZone(Date.parse("2026-11-21T12:00:00Z") / 1000, "UTC") === "2026-11-21");
check("nothing, zero and rubbish give no day", dayInZone(null) === "" && dayInZone(0) === "" && dayInZone("x") === "" && dayInZone(undefined) === "");

// ---- the server's address
check("a trailing slash is dropped", baseOf("http://192.168.1.20:13378/") === "http://192.168.1.20:13378");
check("a path is kept (reverse proxy)", baseOf("https://home.example/audiobookshelf/") === "https://home.example/audiobookshelf");
check("a name without http is refused with a helpful message", (() => { try { baseOf("abs.local:13378"); } catch (e) { return /not a web address/.test(e.message) && e.message.includes("abs.local:13378"); } return false; })());
check("nothing is refused", (() => { try { baseOf(""); } catch { return true; } return false; })());

// ---- a pretend server
const show = (over = {}) => ({
  id: "li_show1", mediaType: "podcast",
  media: {
    metadata: { title: "Unfinished Business", author: "Andy Clarke", itunesPageUrl: "https://podcasts.apple.com/gb/podcast/unfinished-business/id1" },
    tags: [],
    episodes: [{ id: "ep_a", title: "Episode A" }, { id: "ep_b", title: "Episode B" }, { id: "ep_c", title: "Episode C" }],
    ...over,
  },
});
const secret = { id: "li_secret", mediaType: "podcast", media: { metadata: { title: "Private Show" }, tags: ["Private"], episodes: [{ id: "ep_s", title: "Hush" }] } };
const book = { id: "li_book", mediaType: "book", media: { metadata: { title: "Deep Work", authorName: "Cal Newport" }, tags: [] } };
const progress = (over) => ({ libraryItemId: "li_show1", episodeId: "ep_a", isFinished: true, progress: 1, startedAt: ms("2026-11-10T08:00:00Z"), finishedAt: ms("2026-11-12T20:00:00Z"), ...over });
const me = {
  id: "u1",
  mediaProgress: [
    progress({}),
    progress({ episodeId: "ep_b", finishedAt: ms("2026-11-20T20:00:00Z") }),
    progress({ episodeId: "ep_c", isFinished: false, progress: 0.7, finishedAt: null }),                // not finished
    progress({ libraryItemId: "li_secret", episodeId: "ep_s", finishedAt: ms("2026-11-15T20:00:00Z") }), // tagged private
    progress({ libraryItemId: "li_book", episodeId: undefined, startedAt: ms("2026-09-17T08:00:00Z"), finishedAt: ms("2026-11-18T20:00:00Z") }),
    progress({ libraryItemId: "li_gone", episodeId: "ep_x" }),                                           // taken off the server
    progress({ episodeId: "ep_old", finishedAt: ms("2026-11-01T20:00:00Z") }),                           // episode deleted, show still there
  ],
};
const items = { li_show1: show(), li_secret: secret, li_book: book };
const calls = [];
const fakeFetch = (status = 200) => async (url, init) => {
  calls.push({ url, init });
  const { pathname } = new URL(url);
  const route = pathname.replace(/^\/audiobookshelf/, "");
  if (route === "/api/me") return { ok: status === 200, status, json: async () => me };
  const id = decodeURIComponent(route.replace("/api/items/", ""));
  return items[id] ? { ok: true, status: 200, json: async () => items[id] } : { ok: false, status: 404, json: async () => ({}) };
};
const noWait = async () => {};
const base = { url: "http://abs.test:13378", token: "TOKEN", timeZone: "Europe/London", sleep: noWait };

// ---- downloading
const found = await downloadFinished({ ...base, fetchImpl: fakeFetch() });
const titles = (list) => list.map((e) => e.title).sort().join("|");
check("only finished podcast episodes", titles(found.episodes) === "Episode A|Episode B|Hush", titles(found.episodes));
check("the unfinished episode is not there even though it has progress", !titles(found.episodes).includes("Episode C"));
check("books are kept apart from podcasts", found.books.length === 1 && found.books[0].title === "Deep Work" && found.books[0].author === "Cal Newport");
check("a book has the days you started and finished", found.books[0].started === "2026-09-17" && found.books[0].finished === "2026-11-18");
check("an episode has its show, day and the show's link", (e => e.show === "Unfinished Business" && e.finished === "2026-11-12" && e.link.startsWith("https://podcasts.apple.com/"))(found.episodes.find((x) => x.title === "Episode A")));
check("things taken off the server are reported, not fatal", found.problems.length === 2 && found.problems.some((p) => p.includes("li_gone")) && found.problems.some((p) => p.includes("removed from the server")), found.problems);
check("each show is looked up once, however many episodes", calls.filter((c) => c.url.includes("/api/items/li_show1")).length === 1);
check("the token is sent as a bearer token", calls[0].init.headers.Authorization === "Bearer TOKEN");
check("it works behind a path", (await downloadFinished({ ...base, url: "https://home.example/audiobookshelf/", fetchImpl: fakeFetch() })).episodes.length === 3);
check("a wrong token says so", await downloadFinished({ ...base, fetchImpl: fakeFetch(401) }).then(() => false, (e) => /401/.test(e.message) && /AUDIOBOOKSHELF_TOKEN/.test(e.message)));
check("a server that is off says so", await downloadFinished({ ...base, fetchImpl: async () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } }); } }).then(() => false, (e) => /could not reach/.test(e.message) && /ECONNREFUSED/.test(e.message) && /home network/.test(e.message)));
check("an answer with no progress list is explained", await downloadFinished({ ...base, fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ id: "u" }) }) }).then(() => false, (e) => /mediaProgress/.test(e.message)));
check("a user wrapped in { user } is understood", (await downloadFinished({ ...base, fetchImpl: async (u) => /api\/me/.test(u) ? { ok: true, status: 200, json: async () => ({ user: me }) } : fakeFetch()(u) })).episodes.length === 3);

// ---- single items
check("an episode with no title is dropped", toEpisode(progress({ episodeId: "nope" }), show(), "UTC") === null);
check("an episode with no finish time is dropped", toEpisode(progress({ finishedAt: null }), show(), "UTC") === null);
check("a link that isn't http is refused", toEpisode(progress({}), show({ metadata: { title: "S", itunesPageUrl: "javascript:alert(1)" } }), "UTC").link === "");
check("a book falls back to its authors list", toBook(progress({ libraryItemId: "b" }), { media: { metadata: { title: "T", authors: [{ name: "A" }, { name: "B" }] } } }, "UTC").author === "A, B");

// ---- what is left out
const ep = (over = {}) => ({ id: "x:y", title: "T", show: "Show", link: "", finished: "2026-11-01", tags: [], ...over });
check("a tag is matched in any case", leftOutReason(ep({ tags: ["PRIVATE"] }), { excludeTags: ["private"] }) === "tagged private");
check("a show is excluded in any case", /excluded/.test(leftOutReason(ep({ show: "Some Show" }), { excludeShows: ["some show"] })));
check("onlyShows keeps just those", leftOutReason(ep(), { onlyShows: ["Show"] }) === "" && /not in onlyShows/.test(leftOutReason(ep({ show: "Other" }), { onlyShows: ["Show"] })));
check("since drops older ones", /before 2026-11-02/.test(leftOutReason(ep(), { since: "2026-11-02" })) && leftOutReason(ep(), { since: "2026-11-01" }) === "");
check("privacy is checked before the date", /tagged/.test(leftOutReason(ep({ tags: ["private"] }), { excludeTags: ["private"], since: "2030-01-01" })));
check("no settings keeps everything", leftOutReason(ep(), {}) === "" && leftOutReason(ep()) === "");

// ---- the saved file
const settings = { excludeTags: ["private"], excludeShows: [], onlyShows: [], since: "2025-01-01" };
const first = syncHistory([], found.episodes, settings);
check("the private show is not saved", first.history.length === 2 && !JSON.stringify(first.history).includes("Hush") && !JSON.stringify(first.history).includes("Private"), JSON.stringify(first.history));
check("what was left out is reported with its reason", first.left.length === 1 && first.left[0].reason === "tagged private");
check("nothing in the saved file says 'tags'", !JSON.stringify(first.history).includes('"tags"'));
check("it is oldest first, and says what was added", first.history.map((e) => e.title).join("|") === "Episode A|Episode B" && first.added.length === 2 && first.removed.length === 0);
const again = syncHistory(first.history, found.episodes, settings);
check("syncing again changes nothing", again.added.length === 0 && again.removed.length === 0 && JSON.stringify(again.history) === JSON.stringify(first.history));
const kept = syncHistory(first.history, found.episodes.filter((e) => e.title !== "Episode A"), settings);
check("an episode the server no longer has is kept", kept.history.length === 2 && kept.removed.length === 0);
const nowPrivate = syncHistory(first.history, found.episodes.map((e) => e.title === "Episode A" ? { ...e, tags: ["private"] } : e), settings);
check("tagging a show private later takes it out of the file", nowPrivate.history.map((e) => e.title).join("|") === "Episode B" && nowPrivate.removed.length === 1 && nowPrivate.removed[0].title === "Episode A");
const nowExcluded = syncHistory(first.history, [], { ...settings, excludeShows: ["Unfinished Business"] });
check("excluding a show removes even what is not on the server any more", nowExcluded.history.length === 0 && nowExcluded.removed.length === 2);
check("a changed title is updated, not duplicated", syncHistory(first.history, found.episodes.map((e) => e.title === "Episode B" ? { ...e, title: "Episode B (renamed)" } : e), settings).history.map((e) => e.title).join("|") === "Episode A|Episode B (renamed)");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "abs-"));
const file = path.join(dir, "sub", "history.json");
check("a missing file reads as empty", readHistory(file).length === 0);
writeHistory(file, first.history);
check("saved and read back, one per line, ending in a newline", JSON.stringify(readHistory(file)) === JSON.stringify(first.history) && fs.readFileSync(file, "utf8").endsWith("]\n"));
fs.writeFileSync(file, "not json");
check("a broken file reads as empty, not an error", readHistory(file).length === 0);
fs.writeFileSync(file, '{"a":1}');
check("a file that isn't a list reads as empty", readHistory(file).length === 0);

// ---- what the build sees
const history = [
  { id: "1", title: "Late", show: "Unfinished Business", link: "https://podcasts.apple.com/ub", finished: "2026-11-20" },
  { id: "2", title: "Early", show: "Unfinished Business", link: "https://podcasts.apple.com/ub", finished: "2026-11-12" },
  { id: "3", title: "No page", show: "Mystery", link: "", finished: "2026-11-13" },
  { id: "4", title: "Bad link", show: "Odd", link: "javascript:alert(1)", finished: "2026-11-14" },
];
const seen = visibleEpisodes(history, settings);
check("oldest first, with the show and its page", seen.map((e) => e.title).join("|") === "Early|No page|Bad link|Late" && seen[0].show === "Unfinished Business" && seen[0].url === "https://podcasts.apple.com/ub");
check("an episode with no page has no link", seen[1].url === "" && seen[2].url === "");
check("showLinks overrides the Apple page, ignoring case", visibleEpisodes(history, { ...settings, showLinks: { "unfinished business": "https://unfinished.bz/episodes" } })[0].url === "https://unfinished.bz/episodes");
check("showLinks only takes web addresses", visibleEpisodes(history, { ...settings, showLinks: { "Unfinished Business": "javascript:x" } })[0].url === "https://podcasts.apple.com/ub");
check("linkShows false removes every link", visibleEpisodes(history, { ...settings, linkShows: false, showLinks: { Mystery: "https://m.example" } }).every((e) => e.url === ""));
check("the build applies the show rules to the saved file too", visibleEpisodes(history, { ...settings, excludeShows: ["Mystery"] }).length === 3 && visibleEpisodes(history, { ...settings, onlyShows: ["Mystery"] }).length === 1);
check("a bad history is an empty list", visibleEpisodes(null, settings).length === 0 && visibleEpisodes([{ title: "no date" }], settings).length === 0);

// ---- the command, run for real against a web server on this computer
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// the command saves into a file of its own here, never into your real source/_data/podcastHistory.json
const historyFile = path.join(dir, "cli-history.json");
const backup = "[]\n";
fs.writeFileSync(historyFile, backup);
const server = http.createServer(async (req, res) => {
  const response = await fakeFetch()(`http://x${req.url}`, { headers: req.headers });
  res.writeHead(response.status, { "content-type": "application/json" });
  res.end(JSON.stringify(await response.json()));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;
const run = (extra, env = {}) => new Promise((resolve) => {
  const child = spawn(process.execPath, [path.join(root, "scripts/podcasts-sync.mjs"), ...extra], { cwd: root, env: { PATH: process.env.PATH, PODCAST_HISTORY_FILE: historyFile, ...env } });
  let out = "", err = "";
  child.stdout.on("data", (d) => (out += d)); child.stderr.on("data", (d) => (err += d));
  child.on("close", (code) => resolve({ code, out, err }));
});
try {
  const noEnv = await run([]);
  check("without the settings it explains what to add to .env", noEnv.code === 1 && /AUDIOBOOKSHELF_URL/.test(noEnv.err) && /\.env/.test(noEnv.err));

  const env = { AUDIOBOOKSHELF_URL: url, AUDIOBOOKSHELF_TOKEN: "TOKEN" };
  const dryRun = await run(["--dry", "--since", "2026-11-01", "--to", "2026-11-30"], env);
  check("a dry run succeeds and saves nothing", dryRun.code === 0 && /Dry run/.test(dryRun.out) && fs.readFileSync(historyFile, "utf8") === backup, dryRun.err + dryRun.out);
  check("it counts what the server reports", /3 finished podcast episodes/.test(dryRun.out) && /1 finished books/.test(dryRun.out), dryRun.out);

  const real = await run(["--since", "2026-11-01", "--to", "2026-11-30"], env);
  const saved = JSON.parse(fs.readFileSync(historyFile, "utf8"));
  check("a real run saves the two public episodes and not the private one", real.code === 0 && saved.map((e) => e.title).join("|") === "Episode A|Episode B" && !fs.readFileSync(historyFile, "utf8").includes("Hush"), real.err + real.out);
  check("it lists the episodes in the window", /2 podcast episodes will be listed/.test(real.out) && /Episode A/.test(real.out) && /Episode B/.test(real.out), real.out);
  check("it says what was left out, and why", /Hush/.test(real.out) && /tagged private/.test(real.out), real.out);
  check("it prints the finished book ready to paste", /Deep Work, Cal Newport/.test(real.out) && /started: 2026-09-17/.test(real.out) && /finished: 2026-11-18/.test(real.out) && /context: audio/.test(real.out), real.out);
  check("it says how many could not be looked up", /2 could not be looked up/.test(real.out), real.out);

  const second = await run(["--since", "2026-11-01", "--to", "2026-11-30"], env);
  check("running again adds nothing and the file is unchanged", /0 new, 0 removed/.test(second.out) && JSON.stringify(JSON.parse(fs.readFileSync(historyFile, "utf8"))) === JSON.stringify(saved), second.out);

  const wrong = await run([], { ...env, AUDIOBOOKSHELF_URL: "http://127.0.0.1:1/" });
  check("a server that can't be reached stops with a plain message and no stack trace", wrong.code === 1 && /Stopped: could not reach/.test(wrong.err) && !/at .*\.mjs/.test(wrong.err), wrong.err);
} finally {
  server.close();
}

console.log(`${ok}/${n} checks passed`);
process.exit(ok === n ? 0 : 1);
