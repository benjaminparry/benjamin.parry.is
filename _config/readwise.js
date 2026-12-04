// The web articles you have read, from Readwise Reader (https://readwise.io/read).
// Plain JavaScript with nothing from Eleventy in it. Used by source/_data/readwise.js, which makes the list
// available to every template as {{ readwise }}, and by the cycle posts (_config/cycles.js). See docs/readwise.md.
//
// "Read" means: archived in Reader (an article you have finished is moved to the archive), at least `minProgress`
// of the way through, and the date is when it was last moved. Reader's documentation does not say exactly what
// last_moved_at or reading_progress mean, so check the first run against what you remember (npm run readwise).

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { safeUrl, hostOf } from "./webmentions.js";

export const LIST_URL = "https://readwise.io/api/v3/list/";

// Where an article can be in Reader. The feed (RSS) is left out: nothing in it is something you chose to add.
export const LOCATIONS = ["new", "later", "shortlist", "archive"];

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// "2026-11-21T09:30:00.123456+00:00" -> "2026-11-21"
const dayOf = (value) => {
  const match = String(value ?? "").match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const date = new Date(value);
  return value && !Number.isNaN(+date) ? date.toISOString().slice(0, 10) : "";
};

// Reader sends tags as { "design": { name, type, created }, ... }. Accept a list too.
export function tagNames(tags) {
  if (!tags) return [];
  const names = Array.isArray(tags) ? tags : Object.entries(tags).map(([key, value]) => value?.name ?? key);
  return names.map((t) => String(typeof t === "object" ? t?.name ?? "" : t).trim()).filter(Boolean);
}

// 0.62 or 62 -> 0.62. Not a number -> null.
const progressOf = (value) => {
  const n = Number(value);
  if (value == null || value === "" || !Number.isFinite(n)) return null;
  return n > 1 ? Math.min(n / 100, 1) : Math.max(n, 0);
};

// A document from Reader, reduced to what a cycle post needs. null if it cannot be shown.
// Note: `url` in Reader is a link into Reader. `source_url` is the article itself, which is what is linked.
export function toItem(doc) {
  const url = safeUrl(doc?.source_url);
  const readAt = dayOf(doc?.last_moved_at ?? doc?.last_opened_at);
  if (!url || !readAt) return null;
  return {
    id: String(doc.id ?? url),
    title: String(doc.title ?? "").trim() || hostOf(url) || url,
    url,
    author: String(doc.author ?? "").trim(),
    site: String(doc.site_name ?? "").trim() || hostOf(url),
    readAt,
    progress: progressOf(doc.reading_progress),
    tags: tagNames(doc.tags),
  };
}

// Why an article is not shown, or "" if it is. This is the one place the rules live: the build and
// `npm run readwise` both use it, so they always agree.
//   excludeTags     never show an article with any of these Reader tags: [ "private" ]
//   excludeDomains  never show articles from these websites (and their subdomains): [ "mybank.example" ]
//   onlyTags        if not empty, show ONLY articles with at least one of these tags: [ "share" ]
//   minProgress     skip articles archived without being read (0 to 1). One with no progress at all is kept.
// Tags and websites are checked first, because those are about privacy.
export function leftOutReason(item, { minProgress = 0, excludeTags = [], excludeDomains = [], onlyTags = [] } = {}) {
  const lower = (list) => list.map((t) => String(t).trim().toLowerCase().replace(/^www\./, "")).filter(Boolean);
  const tags = lower(item.tags);
  const blockedTag = lower(excludeTags).find((t) => tags.includes(t));
  if (blockedTag) return `tagged ${blockedTag}`;

  const host = hostOf(item.url).toLowerCase();
  const blockedSite = lower(excludeDomains).find((d) => host === d || host.endsWith(`.${d}`));
  if (blockedSite) return `website ${blockedSite} is excluded`;

  const only = lower(onlyTags);
  if (only.length && !only.some((t) => tags.includes(t))) return `no ${only.join(" or ")} tag`;

  if (item.progress != null && item.progress < minProgress) return `only ${Math.round(item.progress * 100)}% read`;
  return "";
}

// Which of the items count as read, oldest first. Applied every time, so changing the settings needs no new download.
export function readItems(items, options = {}) {
  return items
    .filter((item) => !leftOutReason(item, options))
    .sort((a, b) => a.readAt.localeCompare(b.readAt) || a.title.localeCompare(b.title));
}

// An article you added to Reader, in any place but the feed, reduced to what the "added" count needs.
// null if it has no date. `saved_at` is when it was added (`created_at` if that is missing). Reader's documentation does
// not say exactly what either means, so check the first run against what you remember adding (npm run readwise).
export function toAdded(doc) {
  const addedAt = dayOf(doc?.saved_at || doc?.created_at);
  if (!addedAt || !doc?.id) return null;
  const url = safeUrl(doc.source_url);
  return {
    id: String(doc.id),
    addedAt,
    url,
    site: String(doc.site_name ?? "").trim() || hostOf(url),
    tags: tagNames(doc.tags),
  };
}

// Which of the added articles count, oldest first. The privacy rules (tags, websites, onlyTags) apply exactly as they do to
// articles you read, so an article kept off the site is not counted either. Reading progress does not matter for "added".
export function addedItems(items, options = {}) {
  const { minProgress, ...privacy } = options;
  return (items ?? [])
    .filter((item) => !leftOutReason(item, privacy))
    .sort((a, b) => a.addedAt.localeCompare(b.addedAt) || a.id.localeCompare(b.id));
}

// --- downloading --------------------------------------------------------------------------------
// Reader allows 20 requests a minute for each token and answers 429 with a Retry-After header when it is
// exceeded, so a long archive is fetched a page at a time with a pause between pages.

async function getPage(url, { token, fetchImpl, sleep, retries = 3 }) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetchImpl(url, { headers: { Authorization: `Token ${token}` } });
    if (response.status === 429 && attempt < retries) {
      const seconds = Math.min(Number(response.headers?.get?.("Retry-After")) || 30, 90);
      await sleep(seconds * 1000);
      continue;
    }
    if (response.status === 401 || response.status === 403) throw new Error(`Readwise answered ${response.status}: is READWISE_TOKEN right? (readwise.io/access_token)`);
    if (!response.ok) throw new Error(`Readwise answered ${response.status}`);
    return response.json();
  }
}

// Everything updated after `since` ("2025-01-01") in each of `locations`, as { items, added }:
//   items  the archived articles you have read, reduced with toItem
//   added  every article you added, wherever it is now, reduced with toAdded
// An article updated after it was added, so asking for "updated after" the start of a cycle also finds every article added in it.
// Throws if Readwise says no.
export async function downloadReader({ token, since, category = "article", locations = LOCATIONS, maxPages = 100, pauseMs = 3200, fetchImpl = globalThis.fetch, sleep = wait } = {}) {
  const read = new Map();
  const added = new Map();
  let requests = 0;
  for (const location of locations) {
    let cursor;
    for (let page = 0; page < maxPages; page++) {
      if (requests++) await sleep(pauseMs);
      const query = new URLSearchParams({ location, category });
      if (since) query.set("updatedAfter", new Date(since).toISOString());
      if (cursor) query.set("pageCursor", cursor);
      const body = await getPage(`${LIST_URL}?${query}`, { token, fetchImpl, sleep });
      for (const doc of body.results ?? []) {
        if (location === "archive") {
          const item = toItem(doc);
          if (item) read.set(item.id, item);
        }
        const entry = toAdded(doc);
        if (entry) added.set(entry.id, entry);
      }
      cursor = body.nextPageCursor;
      if (!cursor) break;
    }
  }
  return { items: [...read.values()], added: [...added.values()] };
}

// Just the archived articles you have read.
export async function downloadReads(options = {}) {
  return (await downloadReader({ ...options, locations: ["archive"] })).items;
}

// --- keeping a copy -----------------------------------------------------------------------------
const readCache = (file) => {
  try {
    const cache = JSON.parse(readFileSync(file, "utf8"));
    // `added` is null in a copy saved before it was counted, so that copy is replaced rather than trusted
    return { fetchedAt: Number(cache.fetchedAt) || 0, items: Array.isArray(cache.items) ? cache.items : [], added: Array.isArray(cache.added) ? cache.added : null };
  } catch {
    return { fetchedAt: 0, items: [], added: null };
  }
};

const writeCache = (file, cache) => {
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(cache));
  } catch (error) {
    console.warn(`[readwise] could not write the cache: ${error.message}`);
  }
};

// The articles you have read and the ones you added, as { read, added }. Never throws: if there is no token, or Readwise
// can't be reached, the last saved copy is used (empty if there is none), so a build never fails because of Readwise.
// `added` is null when it is not known (no saved copy has it), so a post says nothing rather than "0 added".
//
//   token          your Readwise access token (process.env.READWISE_TOKEN)
//   since          only articles updated after this date are downloaded: use the date of your first cycle
//   cacheFile      the last download. Reused for maxAgeMinutes, so `npm start` doesn't call Readwise on every save.
//   maxAgeMinutes  0 = always download
//   locations      where to look (LOCATIONS)
// The remaining options (minProgress, excludeTags, excludeDomains, onlyTags) are described at leftOutReason.
export async function fetchReader({
  token,
  since,
  category = "article",
  locations = LOCATIONS,
  minProgress = 0,
  excludeTags = [],
  excludeDomains = [],
  onlyTags = [],
  cacheFile = ".cache/readwise.json",
  maxAgeMinutes = 60,
  fetchImpl = globalThis.fetch,
  sleep = wait,
  now = () => Date.now(),
  log = console,
} = {}) {
  const filter = { minProgress, excludeTags, excludeDomains, onlyTags };
  const shape = (items, added) => ({ read: readItems(items, filter), added: added ? addedItems(added, filter) : null });
  const cache = readCache(cacheFile);

  if (maxAgeMinutes > 0 && cache.fetchedAt && cache.added && now() - cache.fetchedAt < maxAgeMinutes * 60_000) return shape(cache.items, cache.added);

  if (!token) {
    log.warn("[readwise] READWISE_TOKEN is not set, so the articles you have read are not included.");
    return shape(cache.items, cache.added);
  }

  try {
    const { items, added } = await downloadReader({ token, since, category, locations, fetchImpl, sleep });
    writeCache(cacheFile, { fetchedAt: now(), items, added });
    log.info?.(`[readwise] fetched ${items.length} archived articles and ${added.length} added since ${since ?? "the start"} from Readwise`);
    return shape(items, added);
  } catch (error) {
    log.warn(`[readwise] could not fetch from Readwise (${error.message}); using the last saved copy (${cache.items.length}).`);
    return shape(cache.items, cache.added);
  }
}
