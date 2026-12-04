// Tests _config/readwise.js against a pretend Readwise: no network, no token. The real API is described at
// https://docs.readwise.io/reader/docs/api
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { toItem, toAdded, addedItems, tagNames, readItems, leftOutReason, downloadReads, downloadReader, fetchReader, LIST_URL, LOCATIONS } from "../_config/readwise.js";

// The older tests below look at the articles you read, in the archive only, so they use this.
const fetchReads = async (options) => (await fetchReader({ ...options, locations: ["archive"] })).read;

let n = 0, ok = 0;
const check = (name, c, detail) => { n++; if (c) ok++; else console.log("FAIL", name, detail ?? ""); };
const doc = (over = {}) => ({ id: "1", title: "A good article", source_url: "https://example.com/a?utm_source=x", url: "https://read.readwise.io/read/abc", author: "Ann", site_name: "Example", category: "article", location: "archive", reading_progress: 0.9, last_moved_at: "2026-11-02T10:00:00.000000+00:00", tags: {}, ...over });

// ---- one document
const a = toItem(doc());
check("links to the article, not to Reader", a.url === "https://example.com/a?utm_source=x" && !a.url.includes("readwise"));
check("read date is the day it was moved", a.readAt === "2026-11-02");
check("keeps author, site and progress", a.author === "Ann" && a.site === "Example" && a.progress === 0.9);
check("no source_url means it can't be linked", toItem(doc({ source_url: null })) === null);
check("javascript: and other non-web links are refused", toItem(doc({ source_url: "javascript:alert(1)" })) === null && toItem(doc({ source_url: "file:///etc/passwd" })) === null);
check("no date means it can't be placed in a cycle", toItem(doc({ last_moved_at: null, last_opened_at: null })) === null);
check("falls back to last_opened_at", toItem(doc({ last_moved_at: null, last_opened_at: "2026-10-30T09:00:00Z" })).readAt === "2026-10-30");
check("title falls back to the site", toItem(doc({ title: "  " })).title === "example.com");
check("site falls back to the host", toItem(doc({ site_name: "" })).site === "example.com");
check("progress as a percentage becomes a fraction", toItem(doc({ reading_progress: 62 })).progress === 0.62 && toItem(doc({ reading_progress: 1 })).progress === 1);
check("missing progress is null", toItem(doc({ reading_progress: null })).progress === null && toItem(doc({ reading_progress: "x" })).progress === null);
check("tags as an object", JSON.stringify(tagNames({ design: { name: "Design", type: "manual" }, "ux-research": {} })) === '["Design","ux-research"]');
check("tags as a list, or nothing", JSON.stringify(tagNames(["a", " b "])) === '["a","b"]' && tagNames(undefined).length === 0 && tagNames(null).length === 0);

// ---- what counts as read
const items = [
  toItem(doc({ id: "1", title: "Read", reading_progress: 0.95, last_moved_at: "2026-11-02T00:00:00Z" })),
  toItem(doc({ id: "2", title: "Skimmed", reading_progress: 0.05, last_moved_at: "2026-11-01T00:00:00Z" })),
  toItem(doc({ id: "3", title: "Unknown progress", reading_progress: null, last_moved_at: "2026-11-03T00:00:00Z" })),
  toItem(doc({ id: "4", title: "Private one", tags: { private: { name: "private" } }, last_moved_at: "2026-11-04T00:00:00Z" })),
  toItem(doc({ id: "5", title: "For cycles", tags: { Cycles: { name: "Cycles" } }, last_moved_at: "2026-11-05T00:00:00Z" })),
];
const titles = (list) => list.map((i) => i.title).join("|");
check("no filters keeps everything, oldest first", titles(readItems(items)) === "Skimmed|Read|Unknown progress|Private one|For cycles");
check("minProgress drops the skimmed one but keeps unknown progress", titles(readItems(items, { minProgress: 0.25 })) === "Read|Unknown progress|Private one|For cycles");
check("excludeTags ignores case", !titles(readItems(items, { excludeTags: ["PRIVATE"] })).includes("Private one"));
check("onlyTags keeps only tagged ones", titles(readItems(items, { onlyTags: ["cycles"] })) === "For cycles");

// ---- keeping things private
const bank = toItem(doc({ id: "8", title: "My statement", source_url: "https://secure.mybank.example/statements/1" }));
const lookalike = toItem(doc({ id: "9", title: "Not the bank", source_url: "https://notmybank.example/post" }));
const shared = toItem(doc({ id: "10", title: "Shareable", tags: { share: { name: "Share" } } }));
const both = toItem(doc({ id: "11", title: "Tagged both ways", tags: { share: { name: "share" }, private: { name: "private" } } }));
check("a whole website can be excluded, subdomains included", leftOutReason(bank, { excludeDomains: ["mybank.example"] }) === "website mybank.example is excluded" && leftOutReason(bank, { excludeDomains: ["www.MyBank.example"] }) !== "");
check("excluding a website does not catch a similar-looking one", leftOutReason(lookalike, { excludeDomains: ["mybank.example"] }) === "");
check("onlyTags is opt-in: nothing is shown unless tagged", leftOutReason(items[0], { onlyTags: ["share"] }) === "no share tag" && leftOutReason(shared, { onlyTags: ["share"] }) === "");
check("onlyTags with several tags means any of them", leftOutReason(shared, { onlyTags: ["cycles", "share"] }) === "");
check("private wins over share when an article has both", leftOutReason(both, { onlyTags: ["share"], excludeTags: ["private"] }) === "tagged private");
check("privacy is reported before progress", leftOutReason(toItem(doc({ tags: { private: {} }, reading_progress: 0.01 })), { excludeTags: ["private"], minProgress: 0.5 }) === "tagged private");
check("low progress is reported with its percentage", leftOutReason(items[1], { minProgress: 0.25 }) === "only 5% read" && leftOutReason(items[0], { minProgress: 0.25 }) === "");
check("nothing set means nothing is left out", leftOutReason(bank) === "" && readItems([bank, shared]).length === 2);
check("readItems and leftOutReason agree", (() => { const o = { excludeTags: ["private"], excludeDomains: ["mybank.example"], onlyTags: ["share"], minProgress: 0.25 }; const pool = [...items, bank, lookalike, shared, both]; return readItems(pool, o).every((i) => leftOutReason(i, o) === "") && readItems(pool, o).length === pool.filter((i) => leftOutReason(i, o) === "").length; })());

// ---- downloading from a pretend Readwise
const reply = (body, status = 200, headers = {}) => ({ ok: status >= 200 && status < 300, status, headers: { get: (k) => headers[k] }, json: async () => body });
function pretend(pages, { onCall } = {}) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url: new URL(url), init });
    onCall?.(calls);
    const next = typeof pages === "function" ? pages(calls) : pages[Math.min(calls.length, pages.length) - 1];
    return next;
  };
  impl.calls = calls;
  return impl;
}
const noWait = () => { const waits = []; const fn = async (ms) => { waits.push(ms); }; fn.waits = waits; return fn; };

let fetchImpl = pretend([
  reply({ count: 3, nextPageCursor: "cursor-2", results: [doc({ id: "a", title: "One" }), doc({ id: "b", title: "Two" })] }),
  reply({ count: 3, nextPageCursor: null, results: [doc({ id: "c", title: "Three" }), doc({ id: "a", title: "One again" }), { id: "bad", title: "No link" }] }),
]);
let sleep = noWait();
const got = await downloadReads({ token: "T0KEN", since: "2026-07-12", fetchImpl, sleep });
check("follows the cursor to the next page", fetchImpl.calls.length === 2 && fetchImpl.calls[1].url.searchParams.get("pageCursor") === "cursor-2" && !fetchImpl.calls[0].url.searchParams.has("pageCursor"));
check("asks for archived articles updated after the date", fetchImpl.calls[0].url.origin + fetchImpl.calls[0].url.pathname === LIST_URL.replace(/\/$/, "/") && fetchImpl.calls[0].url.searchParams.get("location") === "archive" && fetchImpl.calls[0].url.searchParams.get("category") === "article" && fetchImpl.calls[0].url.searchParams.get("updatedAfter") === "2026-07-12T00:00:00.000Z");
check("sends the token the way Readwise wants it", fetchImpl.calls[0].init.headers.Authorization === "Token T0KEN");
check("merges pages, de-duplicates by id, drops what can't be shown", got.length === 3 && got.find((i) => i.id === "a").title === "One again");
check("pauses between pages to stay under 20 a minute", sleep.waits.length === 1 && sleep.waits[0] >= 3000);

sleep = noWait();
fetchImpl = pretend([reply({}, 429, { "Retry-After": "7" }), reply({ results: [doc()] })]);
const retried = await downloadReads({ token: "t", fetchImpl, sleep });
check("waits for Retry-After on a 429 and tries again", retried.length === 1 && sleep.waits[0] === 7000 && fetchImpl.calls.length === 2);

fetchImpl = pretend(() => reply({}, 429, { "Retry-After": "1" }));
let message = ""; try { await downloadReads({ token: "t", fetchImpl, sleep: noWait() }); } catch (e) { message = e.message; }
check("gives up after a few 429s", /429/.test(message) && fetchImpl.calls.length === 4, message);

fetchImpl = pretend([reply({}, 401)]);
message = ""; try { await downloadReads({ token: "bad", fetchImpl, sleep: noWait() }); } catch (e) { message = e.message; }
check("a wrong token gets a message that says so", /401/.test(message) && /READWISE_TOKEN/.test(message), message);

// ---- the cached copy
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "readwise-"));
const cacheFile = path.join(dir, "readwise.json");
const log = () => { const lines = []; return { warn: (m) => lines.push(`warn ${m}`), info: (m) => lines.push(`info ${m}`), lines }; };
let clock = 1_000_000;
const common = { cacheFile, sleep: noWait(), now: () => clock };

let l = log();
let list = await fetchReads({ ...common, token: undefined, log: l });
check("no token and no cache: an empty list and a warning, not an error", list.length === 0 && l.lines.some((m) => /READWISE_TOKEN is not set/.test(m)));

fetchImpl = pretend(() => reply({ results: [doc({ id: "x", title: "First fetch", reading_progress: 0.9 }), doc({ id: "y", title: "Skimmed", reading_progress: 0.01 })] }));
l = log();
list = await fetchReads({ ...common, token: "t", fetchImpl, minProgress: 0.25, log: l });
check("fetches, filters, and says how many", titles(list) === "First fetch" && l.lines.some((m) => /fetched 2 archived/.test(m)));
check("saves everything it downloaded, before filtering", JSON.parse(fs.readFileSync(cacheFile, "utf8")).items.length === 2);

clock += 10 * 60_000;
list = await fetchReads({ ...common, token: "t", fetchImpl, maxAgeMinutes: 60, log: log() });
check("a recent copy is reused without calling Readwise", fetchImpl.calls.length === 1 && list.length === 2, list.length);

list = await fetchReads({ ...common, token: "t", fetchImpl, maxAgeMinutes: 60, minProgress: 0, log: log() });
list = await fetchReads({ ...common, token: "t", fetchImpl, maxAgeMinutes: 60, excludeDomains: ["example.com"], log: log() });
check("excludeDomains reaches fetchReads, still with no new download", fetchImpl.calls.length === 1 && list.length === 0, list.length);
list = await fetchReads({ ...common, token: "t", fetchImpl, maxAgeMinutes: 60, minProgress: 0, log: log() });
check("changing the filter works on the saved copy, with no new download", fetchImpl.calls.length === 1 && list.length === 2);

clock += 3 * 3_600_000;
list = await fetchReads({ ...common, token: "t", fetchImpl, maxAgeMinutes: 60, log: log() });
check("an old copy is replaced", fetchImpl.calls.length === 2);

list = await fetchReads({ ...common, token: "t", fetchImpl, maxAgeMinutes: 0, log: log() });
check("maxAgeMinutes 0 always fetches", fetchImpl.calls.length === 3);

fetchImpl = pretend(() => reply({}, 500));
l = log();
list = await fetchReads({ ...common, token: "t", fetchImpl, maxAgeMinutes: 0, log: l });
check("if Readwise fails the last saved copy is used and the build carries on", list.length === 2 && l.lines.some((m) => /could not fetch from Readwise \(Readwise answered 500\)/.test(m)));

fetchImpl = async () => { throw new Error("getaddrinfo ENOTFOUND"); };
list = await fetchReads({ ...common, token: "t", fetchImpl, maxAgeMinutes: 0, log: log() });
check("a network error does not throw either", list.length === 2);

fs.writeFileSync(cacheFile, "{ not json");
list = await fetchReads({ ...common, token: undefined, log: log() });
check("a broken cache file is ignored", Array.isArray(list) && list.length === 0);
fs.rmSync(dir, { recursive: true });


// ---- articles you added
const addedDoc = (over = {}) => ({ id: "n1", title: "Saved", source_url: "https://example.com/saved", site_name: "Example", category: "article", location: "later", saved_at: "2026-11-03T08:00:00.000000+00:00", created_at: "2026-11-03T08:00:01.000000+00:00", reading_progress: 0, tags: {}, ...over });
check("an article's added day is when it was saved", toAdded(addedDoc()).addedAt === "2026-11-03");
check("created_at is the fallback, and no date at all is nothing", toAdded(addedDoc({ saved_at: null })).addedAt === "2026-11-03" && toAdded(addedDoc({ saved_at: "", created_at: "2026-10-01T00:00:00Z" })).addedAt === "2026-10-01" && toAdded(addedDoc({ saved_at: null, created_at: null })) === null);
check("no id is nothing", toAdded(addedDoc({ id: undefined })) === null);
check("an article with no web address is still counted as added", (a => a && a.url === "" && a.addedAt === "2026-11-03")(toAdded(addedDoc({ source_url: null }))));
check("a non-web address is never kept", toAdded(addedDoc({ source_url: "javascript:alert(1)" })).url === "");
check("tags and site are kept for the privacy rules", (a => a.site === "Example" && a.tags[0] === "private")(toAdded(addedDoc({ tags: { private: { name: "private" } } }))));
const pool = [toAdded(addedDoc({ id: "1", saved_at: "2026-11-05T00:00:00Z" })), toAdded(addedDoc({ id: "2", tags: { private: {} }, saved_at: "2026-11-01T00:00:00Z" })), toAdded(addedDoc({ id: "3", source_url: "https://secure.mybank.example/x", saved_at: "2026-11-02T00:00:00Z" })), toAdded(addedDoc({ id: "4", tags: { share: {} }, saved_at: "2026-11-04T00:00:00Z" }))];
check("added articles are oldest first", addedItems(pool).map((a) => a.id).join("") === "2341");
check("a private article is not counted as added", addedItems(pool, { excludeTags: ["private"] }).map((a) => a.id).join("") === "341");
check("an excluded website is not counted either", addedItems(pool, { excludeDomains: ["mybank.example"] }).map((a) => a.id).join("") === "241");
check("onlyTags counts only what is shared", addedItems(pool, { onlyTags: ["share"] }).map((a) => a.id).join("") === "4");
check("reading progress never stops an article counting as added", addedItems([toAdded(addedDoc({ reading_progress: 0 }))], { minProgress: 0.9 }).length === 1);
check("nothing in, nothing out", addedItems(undefined).length === 0);

// ---- downloading both lists from a pretend Readwise, one place at a time
const byLocation = {
  new: [addedDoc({ id: "n1", location: "new" })],
  later: [addedDoc({ id: "l1", location: "later" }), addedDoc({ id: "l2", location: "later", saved_at: "2026-11-09T00:00:00Z" })],
  shortlist: [],
  archive: [doc({ id: "r1", title: "Read one", saved_at: "2026-10-20T00:00:00Z", last_moved_at: "2026-11-02T10:00:00Z" }), doc({ id: "r2", title: "Read two", saved_at: "2026-11-04T00:00:00Z", last_moved_at: "2026-11-06T10:00:00Z" })],
  feed: [addedDoc({ id: "f1", location: "feed" })],
};
const places = pretend((calls) => reply({ count: 1, nextPageCursor: null, results: byLocation[calls.at(-1).url.searchParams.get("location")] ?? [] }));
sleep = noWait();
const everything = await downloadReader({ token: "t", since: "2026-07-12", fetchImpl: places, sleep });
const askedPlaces = places.calls.map((c) => c.url.searchParams.get("location"));
check("it asks for new, later, shortlist and archive, and never the feed", askedPlaces.join(",") === "new,later,shortlist,archive" && !askedPlaces.includes("feed") && LOCATIONS.join() === "new,later,shortlist,archive", askedPlaces.join());
check("every request is for articles updated after the date", places.calls.every((c) => c.url.searchParams.get("category") === "article" && c.url.searchParams.get("updatedAfter") === "2026-07-12T00:00:00.000Z"));
check("only the archive counts as read", everything.items.map((i) => i.id).sort().join() === "r1,r2");
check("added is everything added, wherever it is now, archive included", everything.added.map((a) => a.id).sort().join() === "l1,l2,n1,r1,r2", everything.added.map((a) => a.id).join());
check("the added day is the saved day, not the day it was read", everything.added.find((a) => a.id === "r1").addedAt === "2026-10-20" && everything.items.find((i) => i.id === "r1").readAt === "2026-11-02");
check("it pauses between every request, even between places", sleep.waits.length === 3 && sleep.waits.every((w) => w >= 3000), sleep.waits.length);

const paged = pretend((calls) => {
  const location = calls.at(-1).url.searchParams.get("location");
  const cursor = calls.at(-1).url.searchParams.get("pageCursor");
  if (location === "later" && !cursor) return reply({ nextPageCursor: "c2", results: [addedDoc({ id: "p1" })] });
  if (location === "later") return reply({ nextPageCursor: null, results: [addedDoc({ id: "p2" })] });
  return reply({ nextPageCursor: null, results: [] });
});
const pagedGot = await downloadReader({ token: "t", fetchImpl: paged, sleep: noWait() });
check("it follows the cursor inside one place, then moves to the next place", pagedGot.added.length === 2 && paged.calls.length === 5 && paged.calls[2].url.searchParams.get("pageCursor") === "c2" && paged.calls[3].url.searchParams.get("location") === "shortlist");
check("downloadReads still asks for the archive only", await (async () => { const f = pretend(() => reply({ results: [] })); await downloadReads({ token: "t", fetchImpl: f, sleep: noWait() }); return f.calls.length === 1 && f.calls[0].url.searchParams.get("location") === "archive"; })());

// ---- fetchReader: both lists, the saved copy and privacy
const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), "readwise2-"));
const cache2 = path.join(dir2, "readwise.json");
let clock2 = 5_000_000;
const c2 = { cacheFile: cache2, sleep: noWait(), now: () => clock2, token: "t", maxAgeMinutes: 60 };
const secretDoc = addedDoc({ id: "s1", title: "Hush", tags: { private: { name: "private" } }, location: "later" });
const places2 = pretend((calls) => reply({ nextPageCursor: null, results: { new: [], later: [addedDoc({ id: "l1", location: "later" }), secretDoc], shortlist: [], archive: [doc({ id: "r1", saved_at: "2026-10-20T00:00:00Z" }), doc({ id: "r2", tags: { private: { name: "private" } }, saved_at: "2026-10-21T00:00:00Z" })] }[calls.at(-1).url.searchParams.get("location")] }));
let l2 = log();
let got2 = await fetchReader({ ...c2, fetchImpl: places2, excludeTags: ["private"], log: l2 });
check("fetchReader gives read and added, with the privacy rules applied to both", got2.read.map((i) => i.id).join() === "r1" && got2.added.map((a) => a.id).sort().join() === "l1,r1", JSON.stringify(got2.added.map((a) => a.id)));
check("it says how many of each it fetched, before the privacy rules", l2.lines.some((m) => /fetched 2 archived articles and 4 added/.test(m)), l2.lines.join("|"));
const saved2 = JSON.parse(fs.readFileSync(cache2, "utf8"));
check("the saved copy keeps both lists, before the privacy rules", saved2.items.length === 2 && saved2.added.length === 4 && saved2.added.some((a) => a.id === "s1"));
clock2 += 5 * 60_000;
got2 = await fetchReader({ ...c2, fetchImpl: places2, excludeTags: ["private"], log: log() });
check("a recent copy is reused: no new requests", places2.calls.length === 4 && got2.added.length === 2);
got2 = await fetchReader({ ...c2, fetchImpl: places2, log: log() });
check("changing the privacy settings works on the saved copy", places2.calls.length === 4 && got2.added.length === 4 && got2.read.length === 2);

fs.writeFileSync(cache2, JSON.stringify({ fetchedAt: clock2, items: saved2.items }));
got2 = await fetchReader({ ...c2, fetchImpl: places2, excludeTags: ["private"], log: log() });
check("a copy saved before articles were counted is replaced, not trusted", places2.calls.length === 8 && got2.added !== null && got2.added.length === 2);

fs.writeFileSync(cache2, JSON.stringify({ fetchedAt: 1, items: saved2.items }));
l2 = log();
got2 = await fetchReader({ ...c2, fetchImpl: pretend(() => reply({}, 500)), maxAgeMinutes: 0, log: l2 });
check("if Readwise fails and the old copy has no added list, added is null rather than 0", got2.added === null && got2.read.length === 2 && l2.lines.some((m) => /could not fetch/.test(m)));
fs.rmSync(cache2);
got2 = await fetchReader({ ...c2, token: undefined, fetchImpl: places2, log: l2 });
check("no token and no copy: nothing read and added unknown", got2.read.length === 0 && got2.added === null);

console.log(`${ok} of ${n} passed`);
process.exit(ok === n ? 0 : 1);
