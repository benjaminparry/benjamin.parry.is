// Cycle posts: find everything published (or watched, played, listened to) between two dates.
// Plain JavaScript with no Eleventy code in it apart from addCycles() at the bottom, so it is easy to test.
// Settings (which folders, which front matter keys) live in source/_data/cycleSettings.js. See docs/cycles.md.

// ---- Dates ---------------------------------------------------------------------------------------------------
// Everything is compared as a calendar day written "YYYY-MM-DD", so there are no time zone surprises.
export function day(value) {
  if (value == null || value === "") return undefined;
  if (value instanceof Date) return Number.isNaN(+value) ? undefined : value.toISOString().slice(0, 10);
  const m = String(value).trim().match(/^(\d{4})-?(\d{2})-?(\d{2})/); // 2026-07-11, 20260711, 2026-07-11T14:16:00
  return m ? `${m[1]}-${m[2]}-${m[3]}` : undefined;
}
export const addDays = (d, n) => day(new Date(Date.parse(d) + n * 86_400_000));
const within = (d, range) => Boolean(d) && d >= range.from && d <= range.to;

// ---- Working out a cycle's dates -----------------------------------------------------------------------------
// Order of trust: front matter `cycle: { from, to }`, then the file name (...-cycles-20260608-20260711.md),
// then "the day after the previous cycle ended" up to this post's own date.
export function ownRange(inputPath, data = {}) {
  const m = String(inputPath).split("/").pop().match(/(\d{8})-(\d{8})/);
  const fm = data.cycle ?? {};
  const from = day(fm.from);
  const to = day(fm.to);
  return {
    from: from ?? (m ? day(m[1]) : undefined),
    to: to ?? (m ? day(m[2]) : undefined),
    fromSource: from ? "front matter" : m ? "file name" : undefined,
  };
}

const endOf = (post) => ownRange(post.inputPath, post.data).to ?? day(post.date);

export function cycleRange(current, cyclePosts) {
  const own = ownRange(current.inputPath, current.data);
  const to = own.to ?? day(current.date);
  const previousEnds = cyclePosts
    .filter((p) => p.inputPath !== current.inputPath)
    .map(endOf)
    .filter((e) => e && e < to)
    .sort();
  const previousEnd = previousEnds.at(-1);

  let from = own.from;
  let source = own.fromSource;
  if (!from) {
    if (!previousEnd) throw new Error(`cycles: can't work out where ${current.inputPath} starts. Add  cycle: { from: YYYY-MM-DD }  to its front matter.`);
    from = addDays(previousEnd, 1);
    source = "previous cycle";
  }
  if (from > to) throw new Error(`cycles: ${current.inputPath} starts (${from}) after it ends (${to}).`);

  const warnings = [];
  if (previousEnd && source !== "previous cycle" && addDays(previousEnd, 1) !== from) {
    warnings.push(`starts ${from} but the previous cycle ended ${previousEnd}`);
  }
  return { from, to, source, warnings };
}

// ---- Finding the content -------------------------------------------------------------------------------------
// Items with a list of dated entries (watched:, listened:, played: ...) count by those dates, not the post date.
//   - date: 2026-01-02                          done in one sitting
//   - started: 2026-09-01                       started, not finished yet
//   - started: 2025-02-01, finished: 2025-03-10 finished
export function activityEvents(entries, range) {
  const events = [];
  for (const e of Array.isArray(entries) ? entries : []) {
    const done = day(e.finished ?? e.date);
    if (done) {
      if (within(done, range)) events.push({ date: done, kind: e.finished ? "finished" : "done" });
    } else if (within(day(e.started), range)) {
      events.push({ date: day(e.started), kind: "started" });
    }
  }
  return events;
}

const cleanPath = (p) => String(p).replace(/^\.\//, "");

export function sectionItems(section, all, range, inputDir = "source") {
  const prefix = `${inputDir}/${section.folder}/`;
  const skip = (section.skip ?? []).map((s) => `${prefix}${s}/`);
  const out = [];

  for (const item of all) {
    const path = cleanPath(item.inputPath);
    if (!path.startsWith(prefix) || skip.some((s) => path.startsWith(s))) continue;
    if (/^index\./.test(path.split("/").pop())) continue;

    const rest = path.slice(prefix.length).split("/");
    const type = rest.length > 1 ? rest[0] : undefined; // e.g. "thoughts" for collecting/thoughts/x.md
    const data = item.data ?? {};

    let date, kind, count = 1;
    if (section.activityKey && Array.isArray(data[section.activityKey])) {
      const events = activityEvents(data[section.activityKey], range);
      if (!events.length) continue;
      const latest = events.sort((a, b) => a.date.localeCompare(b.date)).at(-1);
      ({ date, kind } = latest);
      count = events.length;
    } else {
      date = day(item.date);
      if (!within(date, range)) continue;
    }

    out.push({
      section: section.key,
      title: data.title ?? item.fileSlug ?? item.url,
      url: item.url,
      date,
      kind,
      count,
      type,
      note: section.note ? section.note(data) || undefined : undefined,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

// ---- Items that are not posts on this site ------------------------------------------------------------------
// A section with `data: "readwise"` takes its items from that list in the data cascade ({{ readwise }}) instead of from
// folders of posts. Each entry needs a title and url, and a date (`readAt`, or whatever `dateOf` returns).
//   dateOf   (entry) => date           which date puts it in a cycle
//   note     (entry) => text           shown after the link
//   dedupe   false to keep an entry even when you have your own link post (bookmarkOf) for the same page
//   allowNoLink  true to keep an entry that has no web address: it is shown as plain text
//   addedData    "readwise.added"          a second list, counted but not listed: how many were added in the cycle
//   addedDateOf  (entry) => date           which date puts an added entry in the cycle (default: its addedAt)
//   summary      ({ added, read, listed, range }) => text    a sentence shown above the list. added is undefined when not known.
//   groupBy      (entry) => text           what entries are grouped under, like the show an episode belongs to
//   groupFrom    3                         group when at least this many entries share the same text (see renderCycle)

// "http://www.Example.com/a/?utm_source=x&id=2#top" and "https://example.com/a?id=2" are the same page
export function normaliseLink(url) {
  try {
    const u = new URL(String(url).trim());
    if (!/^https?:$/.test(u.protocol)) return "";
    const keep = [...u.searchParams].filter(([k]) => !/^(utm_|ref$|fbclid$|gclid$|mc_)/i.test(k)).sort(([a], [b]) => a.localeCompare(b));
    const query = keep.length ? `?${keep.map(([k, v]) => `${k}=${v}`).join("&")}` : "";
    const path = u.pathname.replace(/index\.html?$/, "").replace(/\/+$/, "");
    return `${u.hostname.replace(/^www\./, "").toLowerCase()}${path}${query}`;
  } catch {
    return "";
  }
}

// "readwise.read" -> external.readwise.read. A plain name works too. undefined if any step is missing.
export function lookup(external, path) {
  return String(path ?? "").split(".").filter(Boolean).reduce((value, key) => (value == null ? undefined : value[key]), external);
}

// The entries of a list that fall inside the cycle, by whichever date puts them there
export function countIn(list, dateOf, range) {
  return (Array.isArray(list) ? list : []).filter((entry) => within(day(dateOf(entry)), range)).length;
}

export function externalItems(section, list, all, range) {
  const mine = new Set(all.map((item) => normaliseLink(item.data?.bookmarkOf)).filter(Boolean));
  const out = [];
  for (const entry of Array.isArray(list) ? list : []) {
    const date = day(section.dateOf ? section.dateOf(entry) : entry.readAt);
    const url = /^https?:\/\//i.test(String(entry?.url ?? "")) ? String(entry.url) : "";   // only ever link to web addresses
    if ((!url && !section.allowNoLink) || !within(date, range)) continue;
    if (url && section.dedupe !== false && mine.has(normaliseLink(url))) continue;
    if (!url && !entry?.title) continue;                                                      // nothing to show
    out.push({
      section: section.key,
      title: String(entry.title || url),
      url,
      date,
      kind: undefined,
      count: 1,
      type: undefined,
      note: section.note ? section.note(entry) || undefined : undefined,
      group: section.groupBy ? String(section.groupBy(entry) ?? "").trim() || undefined : undefined,
      external: true,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

// `external` is where the data lists are found: the template's data (ctx) for the shortcode
export function buildCycle({ current, all, settings, external = {} }) {
  const inputDir = settings.inputDir ?? "source";
  const cyclePrefix = `${inputDir}/${settings.cyclesFolder ?? "collecting/cycles"}/`;
  const cyclePosts = all.filter((i) => cleanPath(i.inputPath).startsWith(cyclePrefix));
  const range = cycleRange(current, cyclePosts);

  const others = all.filter((i) => i.inputPath !== current.inputPath);
  const sections = settings.sections.map((section) => {
    const list = section.data ? lookup(external, section.data) : undefined;
    const items = section.data ? externalItems(section, list, others, range) : sectionItems(section, others, range, inputDir);
    const out = { key: section.key, title: section.title, optIn: Boolean(section.optIn), groupFrom: section.groupFrom, items };
    if (section.data && section.summary) {
      // "read" counts everything inside the cycle, including what you have your own link post for (that is listed under "Mine")
      const listable = (Array.isArray(list) ? list : []).filter((e) => section.allowNoLink || /^https?:\/\//i.test(String(e?.url ?? "")));
      const read = countIn(listable, section.dateOf ?? ((e) => e.readAt), range);
      const addedList = section.addedData ? lookup(external, section.addedData) : undefined;
      const added = Array.isArray(addedList) ? countIn(addedList, section.addedDateOf ?? ((e) => e.addedAt), range) : undefined;
      out.counts = { added, read };
      out.summary = section.summary({ added, read, listed: items.length, range }) || undefined;
    }
    return out;
  });
  return { range, sections };
}

// ---- Output --------------------------------------------------------------------------------------------------
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);

const KIND_LABEL = { started: "started", finished: "finished" };

function itemHtml(item, { showType }) {
  const bits = [item.url ? `<a href="${esc(item.url)}">${esc(item.title)}</a>` : esc(item.title)];
  if (item.kind && KIND_LABEL[item.kind]) bits.push(`<span class="cycle-links__kind">${KIND_LABEL[item.kind]}</span>`);
  if (showType && item.type) bits.push(`<span class="cycle-links__type">${esc(item.type)}</span>`);
  if (item.note) bits.push(`<span class="cycle-links__note">${esc(item.note)}</span>`);
  return `<li>${bits.join(" ")}</li>`;
}

// A list of items as <li>s. When `groupFrom` is 2 or more, items that share a `group` (the show an episode is from) are
// gathered under one entry once there are at least that many of them. The group sits where its first item was.
//   without grouping:   <li>Episode - Show</li>                 with:   <li>Show <ul><li>Episode</li> ...</ul></li>
function listHtml(items, { showType, groupFrom }) {
  const key = (item) => String(item.group ?? "").trim().toLowerCase();
  const size = new Map();
  if (groupFrom >= 1) for (const item of items) if (key(item)) size.set(key(item), (size.get(key(item)) ?? 0) + 1);
  const grouped = (item) => key(item) && size.get(key(item)) >= groupFrom;

  const lines = [];
  const done = new Set();
  for (const item of items) {
    if (!grouped(item)) {
      lines.push(itemHtml(item, { showType }));
      continue;
    }
    if (done.has(key(item))) continue;
    done.add(key(item));
    const members = items.filter((other) => key(other) === key(item));
    const url = members.map((m) => m.url).find(Boolean) ?? "";
    const label = url ? `<a href="${esc(url)}">${esc(item.group)}</a>` : esc(item.group);
    // an episode that would link to the same page as the heading is plain text: the heading already links there
    const rows = members.map((m) => itemHtml({ ...m, note: undefined, url: m.url === url ? "" : m.url }, { showType: false }));
    lines.push(`<li>${label}`, "<ul>", ...rows, "</ul>", "</li>");
  }
  return lines;
}

// options: only ("writing,watching" or an array), style ("grouped" | "flat"), headings (true | false | "none"), level (3),
//          order ("asc" | "desc"), empty (text to show when nothing is found), class,
//          summary (false: leave out the sentence above a list, like "4 articles added, 6 read."),
//          groupFrom (a number: gather items of the same show once there are this many; 0 = never. Replaces the setting in cycleSettings.js)
export function renderCycle(cycle, options = {}) {
  const only = typeof options.only === "string" ? options.only.split(",").map((s) => s.trim()) : options.only;
  const style = options.style ?? "grouped";
  const headings = options.headings !== false && options.headings !== "false";
  const noLabels = options.headings === "none";     // just the list, for under a heading you wrote yourself
  const level = Math.min(6, Math.max(1, Number(options.level) || 3));
  const desc = options.order === "desc";
  const showSummary = options.summary !== false && options.summary !== "false";
  const groupOption = options.groupFrom === undefined ? undefined : Number(options.groupFrom === "false" || options.groupFrom === false || options.groupFrom === "off" ? 0 : options.groupFrom);

  const sections = cycle.sections
    .filter((s) => (only ? only.includes(s.key) : !s.optIn))     // an opt-in section is shown only when asked for by name
    .map((s) => ({ ...s, items: desc ? [...s.items].reverse() : s.items }))
    .filter((s) => s.items.length || s.counts?.added || s.counts?.read);

  const cls = `cycle-links${options.class ? ` ${esc(options.class)}` : ""}`;
  if (!sections.length) return options.empty ? `<p class="${cls}">${esc(options.empty)}</p>` : "";

  const lines = [`<div class="${cls}">`];
  if (style === "flat") {
    lines.push("<ul>");
    for (const s of sections) for (const item of s.items) {
      lines.push(itemHtml({ ...item, type: item.type ?? s.title.toLowerCase() }, { showType: true }));
    }
    lines.push("</ul>");
  } else {
    for (const s of sections) {
      if (!noLabels) lines.push(headings ? `<h${level}>${esc(s.title)}</h${level}>` : `<p><strong>${esc(s.title)}</strong></p>`);
      if (s.summary && showSummary) lines.push(`<p class="cycle-links__summary">${esc(s.summary)}</p>`);
      const groupFrom = Number.isFinite(groupOption) ? groupOption : Number(s.groupFrom) || 0;
      if (s.items.length) lines.push("<ul>", ...listHtml(s.items, { showType: s.key === "collecting", groupFrom }), "</ul>");
    }
  }
  lines.push("</div>");
  return lines.join("\n");
}

// ---- Eleventy ------------------------------------------------------------------------------------------------
// Nunjucks passes keyword arguments as one object: {% cycleLinks only="writing", style="flat" %}
function readOptions(args) {
  const o = {};
  for (const a of args) if (a && typeof a === "object") { const { __keywords, ...rest } = a; Object.assign(o, rest); }
  return o;
}

export function addCycles(eleventyConfig) {
  const settingsFrom = (ctx) => {
    if (!ctx?.cycleSettings) throw new Error("cycles: source/_data/cycleSettings.js is missing.");
    return ctx.cycleSettings;
  };

  // Ready-made list:   {% cycleLinks %}   or   {% cycleLinks only="writing,watching", style="flat" %}
  // It reads the current page from the template context, so it needs no arguments. Must be a normal function (not an arrow).
  eleventyConfig.addShortcode("cycleLinks", function (...args) {
    const ctx = this.ctx;
    const current = { inputPath: ctx.page.inputPath, date: ctx.page.date, data: ctx };
    const cycle = buildCycle({ current, all: ctx.collections.all, settings: settingsFrom(ctx), external: ctx });
    for (const w of cycle.range.warnings) console.warn(`[cycles] ${ctx.page.inputPath}: ${w}`);
    return renderCycle(cycle, readOptions(args));
  });

  // Raw data for your own template:   {% set cycle = collections.all | cycleContent(page, cycleSettings, { readwise: readwise }) %}
  // The last argument is for sections that take their items from data, like readwise. It can be left out.
  eleventyConfig.addFilter("cycleContent", function (all, page, settings, external = {}) {
    const self = all.find((i) => i.inputPath === page.inputPath);
    const current = { inputPath: page.inputPath, date: page.date, data: self?.data ?? {} };
    return buildCycle({ current, all, settings, external });
  });
}
