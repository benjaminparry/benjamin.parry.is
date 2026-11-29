// Podcast episodes (and books) you have finished, from your own Audiobookshelf server.
// Plain JavaScript with nothing from Eleventy in it. Used by scripts/podcasts-sync.mjs (which talks to the server)
// and source/_data/podcasts.js (which only reads a saved file). See docs/audiobookshelf.md.
//
// The server lives on your home network, so Netlify can never reach it. That is why this works in two steps:
//   1. npm run podcasts      (at home) asks the server what you have finished and saves it in
//                            source/_data/podcastHistory.json, which you commit with the cycle post.
//   2. the build             reads that file. It never calls the server.
//
// Fields used, from the Audiobookshelf API docs (https://api.audiobookshelf.org):
//   GET /api/me                 mediaProgress[]: libraryItemId, episodeId (podcasts only), isFinished, finishedAt, startedAt (ms)
//   GET /api/items/{id}?expanded=1   media.metadata.title / author / authorName / itunesPageUrl, media.episodes[] (id, title), media.tags

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { safeUrl } from "./webmentions.js";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clean = (value) => String(value ?? "").trim();
const lower = (list) => (list ?? []).map((t) => clean(t).toLowerCase()).filter(Boolean);

// A time from the server in milliseconds -> the calendar day it was, where you live: 1790000000000 -> "2026-09-21".
// A cycle is a range of days, so a late-night finish has to land on the day you remember, not the UTC day.
// A number that looks like seconds (older than 1973 in milliseconds) is accepted too.
export function dayInZone(time, timeZone = "Europe/London") {
  let ms = Number(time);
  if (!Number.isFinite(ms) || ms <= 0) return "";
  if (ms < 1e11) ms *= 1000;
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

// "http://192.168.1.20:13378/" -> "http://192.168.1.20:13378". A path is kept, for a server behind a reverse proxy.
export function baseOf(url) {
  let parsed;
  try {
    parsed = new URL(clean(url));
  } catch {
    parsed = null;
  }
  if (!parsed || !/^https?:$/.test(parsed.protocol)) {
    throw new Error(`AUDIOBOOKSHELF_URL ("${clean(url)}") is not a web address. Use something like http://192.168.1.20:13378`);
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, "");
}

// --- one finished item -----------------------------------------------------------------------------

// A finished podcast episode. `tags` are the tags you gave the show in Audiobookshelf; they are only used to decide
// whether to keep it and are never saved. null if the title or date is missing.
export function toEpisode(progress, item, timeZone) {
  const finished = dayInZone(progress?.finishedAt, timeZone);
  const episode = (item?.media?.episodes ?? []).find((e) => e.id === progress?.episodeId);
  const title = clean(episode?.title);
  if (!finished || !title) return null;
  const metadata = item?.media?.metadata ?? {};
  return {
    id: `${progress.libraryItemId}:${progress.episodeId}`,
    title,
    show: clean(metadata.title),
    link: safeUrl(metadata.itunesPageUrl),     // the show's page: the server has no page for an episode
    finished,
    tags: item?.media?.tags ?? [],
  };
}

// A finished book (audiobook or ebook). Only used to print `read:` entries for your /reading/ posts.
export function toBook(progress, item, timeZone) {
  const finished = dayInZone(progress?.finishedAt, timeZone);
  const metadata = item?.media?.metadata ?? {};
  const title = clean(metadata.title);
  if (!finished || !title) return null;
  const author = clean(metadata.authorName) || (metadata.authors ?? []).map((a) => clean(a?.name)).filter(Boolean).join(", ");
  return {
    id: `${progress.libraryItemId}:book`,
    title,
    author,
    started: dayInZone(progress.startedAt, timeZone),
    finished,
    tags: item?.media?.tags ?? [],
  };
}

// --- what is shown ----------------------------------------------------------------------------------

// Why an episode is not shown, or "" if it is. Tags and shows are privacy rules, so they come first.
//   excludeTags    a tag you gave the show in Audiobookshelf: [ "private" ]. Only known while syncing.
//   excludeShows   never show these shows: [ "Some Private Show" ]
//   onlyShows      if not empty, show ONLY these shows
//   since          "2025-01-01": earlier than this is ignored
export function leftOutReason(episode, { excludeTags = [], excludeShows = [], onlyShows = [], since = "" } = {}) {
  const tags = lower(episode.tags);
  const blockedTag = lower(excludeTags).find((t) => tags.includes(t));
  if (blockedTag) return `tagged ${blockedTag}`;

  const show = clean(episode.show).toLowerCase();
  if (lower(excludeShows).includes(show)) return `show "${episode.show}" is excluded`;
  const only = lower(onlyShows);
  if (only.length && !only.includes(show)) return `show "${episode.show}" is not in onlyShows`;

  if (since && episode.finished < since) return `finished before ${since}`;
  return "";
}

// The saved history as the build sees it: only what the settings allow, oldest first, ready for the cycle posts.
//   showLinks   { "Show name": "https://..." }: where an episode of that show links to (instead of its Apple Podcasts page)
//   linkShows   false: no links at all, the titles are plain text
export function visibleEpisodes(history, settings = {}) {
  const { showLinks = {}, linkShows = true } = settings;
  const links = new Map(Object.entries(showLinks).map(([show, url]) => [clean(show).toLowerCase(), safeUrl(url)]));
  return (Array.isArray(history) ? history : [])
    .filter((e) => e?.title && e.finished && !leftOutReason(e, settings))
    .map((e) => ({
      title: e.title,
      show: e.show ?? "",
      url: linkShows ? links.get(clean(e.show).toLowerCase()) || safeUrl(e.link) : "",
      finished: e.finished,
    }))
    .sort((a, b) => a.finished.localeCompare(b.finished) || a.title.localeCompare(b.title));
}

// --- talking to the server ---------------------------------------------------------------------------

async function get(path, { base, token, fetchImpl, timeoutMs = 20_000 }) {
  let response;
  try {
    response = await fetchImpl(`${base}${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    const why = error?.name === "TimeoutError" ? "it took too long to answer" : error?.cause?.code ?? error?.message;
    throw new Error(`could not reach Audiobookshelf at ${base} (${why}). Is the server running, and are you on your home network?`);
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error(`Audiobookshelf answered ${response.status}: is AUDIOBOOKSHELF_TOKEN right? (Settings, Users, your user, in the Audiobookshelf web page)`);
  }
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Audiobookshelf answered ${response.status} for ${path}`);
  return response.json();
}

// Everything you have finished, looked up on the server. Throws if the server can't be reached or the token is wrong.
// Returns { episodes, books, problems }: problems are finished things that could not be looked up (taken off the
// server since), as plain sentences.
export async function downloadFinished({ url, token, timeZone = "Europe/London", fetchImpl = globalThis.fetch, sleep = wait, pauseMs = 100 } = {}) {
  const options = { base: baseOf(url), token, fetchImpl };
  const me = await get("/api/me", options);
  const list = me?.mediaProgress ?? me?.user?.mediaProgress;
  if (!Array.isArray(list)) throw new Error("Audiobookshelf's answer to /api/me had no mediaProgress list. Which version of Audiobookshelf is it?");

  const finished = list.filter((p) => p?.isFinished === true && p.finishedAt && p.libraryItemId);
  const items = new Map();            // one lookup for each show or book, not for each episode
  const episodes = [];
  const books = [];
  const problems = [];

  for (const progress of finished) {
    if (!items.has(progress.libraryItemId)) {
      if (items.size) await sleep(pauseMs);
      items.set(progress.libraryItemId, await get(`/api/items/${encodeURIComponent(progress.libraryItemId)}?expanded=1`, options));
    }
    const item = items.get(progress.libraryItemId);
    if (!item) {
      problems.push(`${progress.libraryItemId} is no longer on the server`);
      continue;
    }
    if (progress.episodeId) {
      const episode = toEpisode(progress, item, timeZone);
      if (episode) episodes.push(episode);
      else problems.push(`an episode of "${clean(item.media?.metadata?.title)}" has been removed from the server`);
    } else {
      const book = toBook(progress, item, timeZone);
      if (book) books.push(book);
    }
  }
  return { episodes, books, problems };
}

// --- the saved file -----------------------------------------------------------------------------------

export function readHistory(file) {
  try {
    const list = JSON.parse(readFileSync(file, "utf8"));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

const byDate = (a, b) => a.finished.localeCompare(b.finished) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id);

// What is saved: no tags, nothing that would say why something was left out.
const record = ({ id, title, show, link, finished }) => ({ id, title, show, link, finished });

// Brings the saved history up to date. Used by the sync script.
//   - everything the server reports now replaces what was saved for it, so changing a tag in Audiobookshelf takes effect
//   - something you have since tagged private (or put in excludeShows) is taken OUT of the file
//   - an episode the server no longer has (a podcast that deletes old episodes) stays, so the history keeps growing
// Returns { history, added, removed, left } where left is [{ episode, reason }] for the ones the settings kept out.
export function syncHistory(saved, downloaded, settings = {}) {
  const map = new Map((saved ?? []).map((e) => [e.id, e]));
  const left = [];
  for (const episode of downloaded) {
    const reason = leftOutReason(episode, settings);
    if (reason) {
      map.delete(episode.id);
      left.push({ episode, reason });
    } else {
      map.set(episode.id, record(episode));
    }
  }
  // the show and date rules also apply to what was saved earlier and has not been seen again
  const history = [...map.values()].filter((e) => !leftOutReason(e, { ...settings, excludeTags: [] })).sort(byDate);
  const before = new Set((saved ?? []).map((e) => e.id));
  const after = new Set(history.map((e) => e.id));
  return {
    history,
    added: history.filter((e) => !before.has(e.id)),
    removed: (saved ?? []).filter((e) => !after.has(e.id)),
    left,
  };
}

export function writeHistory(file, history) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(history, null, 2)}\n`);
}
