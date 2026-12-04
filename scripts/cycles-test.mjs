import { createRequire } from "node:module";
import settings from "../source/_data/cycleSettings.js";
import { day, addDays, ownRange, cycleRange, activityEvents, buildCycle, renderCycle, addCycles, normaliseLink, externalItems, lookup, countIn } from "../_config/cycles.js";
const MarkdownIt = createRequire("/opt/npm-tools/x.js")("markdown-it");
let n = 0, ok = 0;
const check = (name, cond) => { n++; if (cond) ok++; else console.log("FAIL", name); };

const item = (path, date, data = {}) => ({
  inputPath: `./source/${path}`, date: new Date(date), url: `/${path.replace(/\.md$/, "")}/`, fileSlug: path.split("/").pop().replace(/\.md$/, ""),
  data: { title: path.split("/").pop(), ...data },
});

// ---- dates
check("day accepts Date, ISO, compact and time strings", day(new Date("2026-07-11T00:00:00Z")) === "2026-07-11" && day("2026-07-11T14:16:00") === "2026-07-11" && day("20260711") === "2026-07-11" && day("") === undefined && day("nope") === undefined);
check("addDays crosses month and year ends", addDays("2026-07-31", 1) === "2026-08-01" && addDays("2026-12-31", 1) === "2027-01-01");

// ---- ranges
const prev = item("collecting/cycles/2026-06-07-cycles-20260511-20260607.md", "2026-06-07", {});
const cur = item("collecting/cycles/2026-07-11-cycles-20260608-20260711.md", "2026-07-11T14:16:00", {});
check("range from file name", JSON.stringify(ownRange(cur.inputPath, {})) === JSON.stringify({ from: "2026-06-08", to: "2026-07-11", fromSource: "file name" }));
check("front matter overrides file name", ownRange(cur.inputPath, { cycle: { from: "2026-06-01" } }).from === "2026-06-01" && ownRange(cur.inputPath, { cycle: { from: "2026-06-01" } }).fromSource === "front matter");
const r1 = cycleRange(cur, [prev, cur]);
check("file name range, no warnings when it follows the previous cycle", r1.from === "2026-06-08" && r1.to === "2026-07-11" && r1.source === "file name" && !r1.warnings.length);
const bare = { inputPath: "./source/collecting/cycles/2026-08-01-cycles.md", date: new Date("2026-08-01"), data: {} };
const r2 = cycleRange(bare, [prev, cur, bare]);
check("fallback: day after the previous cycle to this post's date", r2.from === "2026-07-12" && r2.to === "2026-08-01" && r2.source === "previous cycle");
const gap = cycleRange({ ...bare, data: { cycle: { from: "2026-07-20" } } }, [prev, cur, bare]);
check("warns about a gap", gap.warnings.length === 1 && gap.warnings[0].includes("2026-07-11"));
let threw = false; try { cycleRange(bare, [bare]); } catch (e) { threw = /cycle: \{ from/.test(e.message); }
check("first ever cycle with no dates explains what to add", threw);
threw = false; try { cycleRange({ ...bare, data: { cycle: { from: "2026-09-01" } } }, [bare]); } catch { threw = true; }
check("start after end is an error", threw);

// ---- activity
const range = { from: "2026-06-08", to: "2026-07-11" };
check("single sitting inside the range", activityEvents([{ date: "2026-06-20" }], range)[0].kind === "done");
check("outside the range is ignored", activityEvents([{ date: "2026-05-20" }, { date: "2026-07-12" }], range).length === 0);
check("range ends are inclusive", activityEvents([{ date: "2026-06-08" }, { date: "2026-07-11" }], range).length === 2);
check("finished series counts on the finished date", activityEvents([{ started: "2026-01-01", finished: "2026-07-01" }], range)[0].kind === "finished");
check("started-only counts as started", activityEvents([{ started: "2026-06-30" }], range)[0].kind === "started");
check("started long ago and finished later is not in the range", activityEvents([{ started: "2026-06-30", finished: "2026-08-01" }], range).length === 0);
check("Date objects from YAML work", activityEvents([{ date: new Date("2026-06-20T00:00:00Z") }], range).length === 1);

// ---- build
const all = [
  prev, cur,
  item("writing/2026-06-10-essay.md", "2026-06-10", { title: "An essay" }),
  item("writing/2026-05-10-old-essay.md", "2026-05-10"),
  item("writing/2026-07-11-same-day.md", "2026-07-11T23:00:00", { title: "Same day" }),
  item("writing/2026-07-12-later.md", "2026-07-12"),
  item("collecting/thoughts/2026-06-20-a-thought.md", "2026-06-20", { title: "A thought" }),
  item("collecting/links/2026-06-25-a-link.md", "2026-06-25", { title: "A link & more" }),
  item("collecting/cycles/2026-06-20-another-cycle.md", "2026-06-20"),
  item("watching/alien.md", "2024-10-30", { title: "Alien: Romulus", rating_emoji: "🍿", watched: [{ date: "2024-10-30" }, { date: "2026-06-30" }] }),
  item("watching/old.md", "2020-01-01", { title: "Old", watched: [{ date: "2020-01-01" }] }),
  item("watching/series.md", "2026-06-01", { title: "A series", watched: [{ started: "2026-06-01", finished: "2026-07-05" }] }),
  item("listening/gig.md", "2026-11-06", { title: "THE WAMEKI", artist: "THE WAMEKI", listened: [{ date: "2026-06-12" }] }),
  item("listening/index.md", "2026-06-12", { title: "Index" }),
  item("playing/game.md", "2026-06-15", { title: "A game" }),
  item("reading/book.md", "2026-06-15", { title: "A book" }),
];
const cycle = buildCycle({ current: cur, all, settings });
const by = Object.fromEntries(cycle.sections.map((s) => [s.key, s.items]));
check("writing in range, both ends inclusive, ordered", by.writing.map((i) => i.title).join("|") === "An essay|Same day");
check("collecting includes subfolders, skips cycles, labels the type", by.collecting.map((i) => `${i.title}:${i.type}`).join("|") === "A thought:thoughts|A link & more:links");
check("watching uses watch dates not post dates; rewatch counted once", by.watching.length === 2 && by.watching.find((i) => i.title === "Alien: Romulus").date === "2026-06-30" && by.watching.find((i) => i.title === "Alien: Romulus").note === "🍿");
check("finished series flagged", by.watching.find((i) => i.title === "A series").kind === "finished");
check("listening uses the listened date and ignores index files", by.listening.length === 1 && by.listening[0].date === "2026-06-12" && by.listening[0].note === "THE WAMEKI");
check("playing without activity entries falls back to the post date", by.playing.length === 1 && by.playing[0].title === "A game");
check("folders not in settings (reading) are ignored", !JSON.stringify(cycle).includes("A book"));
check("the current cycle post is never listed", !JSON.stringify(cycle.sections).includes("cycles-20260608"));

// ---- render
const html = renderCycle(cycle);
check("grouped output has a heading per non-empty section", ["Writing", "Collecting", "Watching", "Listening", "Playing"].every((t) => html.includes(`<h3>${t}</h3>`)));
check("escapes titles", html.includes("A link &amp; more") && !html.includes("A link & more"));
check("collecting items show their type", html.includes('<span class="cycle-links__type">thoughts</span>'));
check("series shows finished label", html.includes('<span class="cycle-links__kind">finished</span>'));
check("no blank lines in the output", !/\n\s*\n/.test(html));
check("only= limits sections", !renderCycle(cycle, { only: "writing" }).includes("Watching") && renderCycle(cycle, { only: ["writing"] }).includes("Writing"));
check("level and headings options", renderCycle(cycle, { level: 4 }).includes("<h4>Writing</h4>") && renderCycle(cycle, { headings: false }).includes("<p><strong>Writing</strong></p>"));
const flat = renderCycle(cycle, { style: "flat" });
check("flat style is one list with types", (flat.match(/<ul>/g) || []).length === 1 && flat.includes('cycle-links__type">writing<'));
check("order desc reverses", renderCycle(cycle, { only: "writing", order: "desc" }).indexOf("Same day") < renderCycle(cycle, { only: "writing", order: "desc" }).indexOf("An essay"));
check("empty cycle renders nothing or the empty text", renderCycle({ sections: [] }) === "" && renderCycle({ sections: [] }, { empty: "Quiet one." }).includes("Quiet one."));
const md = new MarkdownIt({ html: true }).render(`Intro.\n\n## Rollup\n\n${html}\n\nAfter.\n`);
check("Markdown keeps the block intact", !md.includes("<pre") && !md.includes("&lt;ul") && md.includes("<p>After.</p>") && md.includes("<h2>Rollup</h2>"));

// ---- registration through a fake config, using this.ctx like Nunjucks does
const reg = {};
addCycles({ addShortcode: (name, fn) => (reg[name] = fn), addFilter: (name, fn) => (reg[name] = fn) });
const ctx = { page: { inputPath: cur.inputPath, date: cur.date }, ...cur.data, collections: { all }, cycleSettings: settings };
const viaShortcode = reg.cycleLinks.call({ ctx }, { only: "writing", __keywords: true });
check("shortcode reads the page from this.ctx and takes keyword args", viaShortcode.includes("An essay") && !viaShortcode.includes("Watching"));
const viaFilter = reg.cycleContent(all, { inputPath: cur.inputPath, date: cur.date }, settings);
check("filter returns the same data", JSON.stringify(viaFilter.sections) === JSON.stringify(cycle.sections) && viaFilter.range.from === "2026-06-08");
let msg = ""; try { reg.cycleLinks.call({ ctx: { ...ctx, cycleSettings: undefined } }); } catch (e) { msg = e.message; }
check("missing settings gives a clear message", msg.includes("cycleSettings.js"));


// ---- items from data (Readwise)
check("the articles section is in the settings, from data, and opt-in", (s => s && s.data === "readwise.read" && s.addedData === "readwise.added" && s.optIn === true)(settings.sections.find((x) => x.key === "articles")));
check("normaliseLink: same page, different spellings", normaliseLink("http://www.Example.com/a/?utm_source=x&ref=y#top") === normaliseLink("https://example.com/a") && normaliseLink("https://example.com/a?id=2&b=1") === normaliseLink("https://example.com/a/?b=1&id=2#x"));
check("normaliseLink: a different query is a different page, and non-web links are nothing", normaliseLink("https://example.com/a?id=2") !== normaliseLink("https://example.com/a?id=3") && normaliseLink("javascript:alert(1)") === "" && normaliseLink("") === "" && normaliseLink(undefined) === "");

const readwise = [
  { id: "1", title: "In range, early", url: "https://example.com/one", site: "example.com", readAt: "2026-06-08" },
  { id: "2", title: "In range, late", url: "https://blog.example.org/two/", site: "Blog", readAt: "2026-07-11" },
  { id: "3", title: "Day before", url: "https://example.com/three", site: "example.com", readAt: "2026-06-07" },
  { id: "4", title: "Day after", url: "https://example.com/four", site: "example.com", readAt: "2026-07-12" },
  { id: "5", title: "Already have a link post", url: "https://www.Example.com/five/?utm_source=rss", site: "example.com", readAt: "2026-06-20" },
  { id: "6", title: "Not a web link", url: "javascript:alert(1)", site: "x", readAt: "2026-06-20" },
  { id: "7", title: "No title", url: "https://example.com/seven", site: "", readAt: "2026-06-21" },
];
// articles added to Reader: two inside the cycle (one on each end day), two just outside, one more inside
const addedRw = [
  { id: "a1", addedAt: "2026-06-08" }, { id: "a2", addedAt: "2026-07-11" }, { id: "a3", addedAt: "2026-06-07" },
  { id: "a4", addedAt: "2026-07-12" }, { id: "a5", addedAt: "2026-06-30" },
];
const rw = { read: readwise, added: addedRw };
const withLink = [...all, item("collecting/links/2026-06-20-five.md", "2026-06-20", { title: "Five", bookmarkOf: "https://example.com/five" })];
const cycleRw = buildCycle({ current: cur, all: withLink, settings, external: { readwise: rw } });
const art = cycleRw.sections.find((x) => x.key === "articles");
check("articles are the ones read inside the cycle, both ends included", art.items.map((i) => i.title).join("|") === "In range, early|No title|In range, late", art.items.map((i) => i.title));
check("an article you already have a link post for is not repeated", !art.items.some((i) => i.title === "Already have a link post"));
check("non-web links are never listed", !JSON.stringify(art).includes("javascript"));
check("the note is the site, and the link is the article itself", art.items[0].note === "example.com" && art.items[0].url === "https://example.com/one" && art.items[0].external === true);
check("an entry can keep itself with dedupe: false", externalItems({ key: "k", dedupe: false }, readwise, withLink, { from: "2026-06-20", to: "2026-06-20" }).length === 1);
check("a custom dateOf and missing data both work", externalItems({ key: "k", dateOf: (e) => e.when }, [{ title: "T", url: "https://e.com/", when: "2026-06-10" }], [], { from: "2026-06-08", to: "2026-07-11" }).length === 1 && externalItems({ key: "k" }, undefined, [], { from: "2026-06-08", to: "2026-07-11" }).length === 0);
check("no readwise data at all: an empty section, no error", buildCycle({ current: cur, all, settings, external: {} }).sections.find((x) => x.key === "articles").items.length === 0);

const plain = renderCycle(cycleRw);
check("a plain cycleLinks does not include the opt-in section", !plain.includes("In range, early") && !plain.includes("Articles"));
const asked = renderCycle(cycleRw, { only: "articles", level: 4 });
check("only=articles shows them under their own heading, with the site", asked.includes("<h4>Articles</h4>") && asked.includes('<a href="https://example.com/one">In range, early</a> <span class="cycle-links__note">example.com</span>'));
const listOnly = renderCycle(cycleRw, { only: "articles", headings: "none" });
check("headings=none gives just the sentence and the list", !/<h\d|<strong>/.test(listOnly) && listOnly.startsWith('<div class="cycle-links">\n<p class="cycle-links__summary">') && renderCycle(cycleRw, { only: "articles", headings: "none", summary: false }).startsWith('<div class="cycle-links">\n<ul>') && listOnly.includes("No title"));
check("articles and posts can be asked for together", (r => r.includes("An essay") && r.includes("In range, late"))(renderCycle(cycleRw, { only: "writing,articles" })));
check("article output has no blank lines and escapes titles", !/\n\s*\n/.test(asked) && renderCycle({ sections: [{ key: "articles", title: "Articles", items: [{ title: "A <b>&</b>", url: "https://e.com/?a=1&b=2", note: "x" }] }] }, { only: "articles" }).includes("A &lt;b&gt;&amp;&lt;/b&gt;"));

const viaShortcodeRw = reg.cycleLinks.call({ ctx: { ...ctx, collections: { all: withLink }, readwise: rw } }, { only: "articles", headings: "none", __keywords: true });
check("the shortcode finds the readwise list in the template data", viaShortcodeRw.includes("In range, late") && !viaShortcodeRw.includes("Already have a link post"));
const viaFilterRw = reg.cycleContent(withLink, { inputPath: cur.inputPath, date: cur.date }, settings, { readwise: rw });
check("the filter takes the data as a fourth argument", viaFilterRw.sections.find((x) => x.key === "articles").items.length === 3 && reg.cycleContent(withLink, { inputPath: cur.inputPath, date: cur.date }, settings).sections.find((x) => x.key === "articles").items.length === 0);

// ---- podcasts (from Audiobookshelf, see docs/audiobookshelf.md)
const podcasts = [
  { title: "Episode one", show: "Unfinished Business", url: "https://unfinished.bz/episodes", finished: "2026-06-08" },
  { title: "Episode two", show: "Unfinished Business", url: "https://unfinished.bz/episodes", finished: "2026-07-11" },
  { title: "No page", show: "Mystery <Show>", url: "", finished: "2026-06-15" },
  { title: "Day before", show: "X", url: "https://x.example/", finished: "2026-06-07" },
  { title: "Day after", show: "X", url: "https://x.example/", finished: "2026-07-12" },
];
const podSection = settings.sections.find((x) => x.key === "podcasts");
check("the podcasts section is in the settings, from data, opt-in, unlinked allowed and not de-duplicated", podSection && podSection.data === "podcasts" && podSection.optIn === true && podSection.allowNoLink === true && podSection.dedupe === false);
const withShowPost = [...all, item("collecting/podcasts/2026-06-09-ub.md", "2026-06-09", { title: "UB", bookmarkOf: "https://unfinished.bz/episodes" })];
const cyclePod = buildCycle({ current: cur, all: withShowPost, settings, external: { podcasts } });
const pod = cyclePod.sections.find((x) => x.key === "podcasts");
check("podcasts are the ones finished inside the cycle, both ends included", pod.items.map((i) => i.title).join("|") === "Episode one|No page|Episode two", pod.items.map((i) => i.title));
check("your own post about a show does not hide its episodes", pod.items.filter((i) => i.url === "https://unfinished.bz/episodes").length === 2);
check("an episode with no page is kept, with no link, and the note is the show", pod.items[1].url === "" && pod.items[1].note === "Mystery <Show>" && pod.items[0].note === "Unfinished Business");
const podHtml = renderCycle(cyclePod, { only: "podcasts", headings: "none" });
check("a linked episode is a link and an unlinked one is plain escaped text", podHtml.includes('<li><a href="https://unfinished.bz/episodes">Episode one</a> <span class="cycle-links__note">Unfinished Business</span></li>') && podHtml.includes('<li>No page <span class="cycle-links__note">Mystery &lt;Show&gt;</span></li>') && !podHtml.includes("<a href=\"\""), podHtml);
check("a plain cycleLinks does not include podcasts", !renderCycle(cyclePod).includes("Episode one"));
check("podcast output has no blank lines", !/\n\s*\n/.test(podHtml));
check("an entry with neither a page nor a title is never listed", externalItems({ key: "k", allowNoLink: true }, [{ title: "", url: "", readAt: "2026-06-10" }], [], { from: "2026-06-08", to: "2026-07-11" }).length === 0);
check("without allowNoLink an entry with no page is still dropped (articles)", externalItems({ key: "k" }, [{ title: "T", url: "", readAt: "2026-06-10" }], [], { from: "2026-06-08", to: "2026-07-11" }).length === 0);
check("articles and podcasts can be shown together", (r => r.includes("In range, late") && r.includes("Episode two"))(renderCycle(buildCycle({ current: cur, all: withLink, settings, external: { readwise: rw, podcasts } }), { only: "articles,podcasts" })));

// ---- grouping episodes of the same show
const sec = (items, groupFrom) => ({ sections: [{ key: "podcasts", title: "Podcasts", optIn: true, groupFrom, items }] });
const ep = (title, show, url = "") => ({ title, url, note: show, group: show, finished: "2026-06-10" });
const example = [ep("E1", "Podcast 01", "https://one.example/"), ep("E2", "Podcast 02", "https://two.example/"), ep("E3", "Podcast 01", "https://one.example/"), ep("E4", "Podcast 01", "https://one.example/")];
const ungrouped = renderCycle(sec(example, 3), { only: "podcasts", groupFrom: 0 });
check("groupFrom 0 (or off, or false) lists every episode with its show", ungrouped.match(/<li>/g).length === 4 && !ungrouped.includes("<ul><li>") && renderCycle(sec(example, 3), { only: "podcasts", groupFrom: "off" }) === ungrouped && renderCycle(sec(example, 3), { only: "podcasts", groupFrom: false }) === ungrouped);
const grouped = renderCycle(sec(example, 3), { only: "podcasts", headings: "none" });
check("a show with 3 episodes becomes one entry with its episodes under it", grouped.includes('<li><a href="https://one.example/">Podcast 01</a>\n<ul>\n<li>E1</li>\n<li>E3</li>\n<li>E4</li>\n</ul>\n</li>'), grouped);
check("a show with fewer is left as it was, in its place in the order", grouped.indexOf("Podcast 01</a>") < grouped.indexOf("E2") && grouped.includes('<li><a href="https://two.example/">E2</a> <span class="cycle-links__note">Podcast 02</span></li>'), grouped);
check("the grouped entry sits where its first episode was", grouped.indexOf("Podcast 01") < grouped.indexOf("E2"));
check("grouped episodes do not repeat the show name", (grouped.match(/Podcast 01/g) ?? []).length === 1);
check("grouped output has no blank lines and nests properly", !/\n\s*\n/.test(grouped) && (grouped.match(/<ul>/g) ?? []).length === (grouped.match(/<\/ul>/g) ?? []).length && (grouped.match(/<li>/g) ?? []).length === (grouped.match(/<\/li>/g) ?? []).length);
check("exactly at the limit groups, one above does not", renderCycle(sec(example, 4), { only: "podcasts" }).includes('<a href="https://one.example/">E1</a>') && renderCycle(sec(example, 3), { only: "podcasts" }).includes("<li>E1</li>"));
check("the option in the post beats the setting", renderCycle(sec(example, 3), { only: "podcasts", groupFrom: 4 }).includes("E1</a>") && renderCycle(sec(example, 0), { only: "podcasts", groupFrom: 2 }).includes("<ul>\n<li>"));
check("a number given as text works (it comes from a template)", renderCycle(sec(example, 0), { only: "podcasts", groupFrom: "3" }).includes('Podcast 01</a>\n<ul>'));
check("groupFrom 1 groups every show, even one episode", renderCycle(sec(example, 1), { only: "podcasts" }).includes("Podcast 02</a>\n<ul>"));
check("show names match in any case and with spaces", (r => r.includes("<ul>\n<li>E1</li>\n<li>E2</li>\n<li>E3</li>") && (r.match(/<ul>/g) ?? []).length === 2)(renderCycle(sec([ep("E1", "The Show"), ep("E2", " the show "), ep("E3", "THE SHOW")], 3), { only: "podcasts" })));
check("episodes whose link differs from the heading keep their own link", renderCycle(sec([ep("E1", "S", "https://s.example/"), ep("E2", "S", "https://s.example/two"), ep("E3", "S", "https://s.example/")], 3), { only: "podcasts" }).includes('<li><a href="https://s.example/two">E2</a></li>'));
check("a show with no page is a plain heading", renderCycle(sec([ep("E1", "S"), ep("E2", "S"), ep("E3", "S")], 3), { only: "podcasts" }).startsWith('<div class="cycle-links">\n<h3>Podcasts</h3>\n<ul>\n<li>S\n<ul>'));
check("items with no group are never grouped", renderCycle(sec([{ title: "A", url: "https://a.example/" }, { title: "B", url: "https://b.example/" }, { title: "C", url: "https://c.example/" }], 2), { only: "podcasts" }).match(/<li>/g).length === 3);
check("the group and the show are escaped", renderCycle(sec([ep("E1", "A <b>"), ep("E2", "A <b>"), ep("E3", "A <b>")], 3), { only: "podcasts" }).includes("<li>A &lt;b&gt;\n<ul>"));
check("newest first keeps the group at its first place", (r => r.indexOf("<li>E3</li>") < r.indexOf("<li>E1</li>"))(renderCycle(sec(example, 3), { only: "podcasts", order: "desc" })));
// through the real settings and data
const podGroup = [...podcasts, { title: "Episode three", show: "Unfinished Business", url: "https://unfinished.bz/episodes", finished: "2026-06-30" }];
const cycleGroup = buildCycle({ current: cur, all, settings, external: { podcasts: podGroup } });
check("the real podcasts section groups by show, from 3", (s => s.groupFrom === 3 && s.items.every((i) => i.group === i.note))(cycleGroup.sections.find((x) => x.key === "podcasts")));
const realGrouped = renderCycle(cycleGroup, { only: "podcasts", headings: "none" });
check("three episodes of one show in the real settings are grouped, the others are not", realGrouped.includes('<li><a href="https://unfinished.bz/episodes">Unfinished Business</a>\n<ul>\n<li>Episode one</li>\n<li>Episode three</li>\n<li>Episode two</li>') && realGrouped.includes("<li>No page <span"), realGrouped);

// ---- "n articles added, n read." above the list
const artSection = (c) => c.sections.find((x) => x.key === "articles");
check("the counts: added inside the cycle (both ends included) and read inside the cycle", (c => c.added === 3 && c.read === 4)(artSection(cycleRw).counts), JSON.stringify(artSection(cycleRw).counts));
check("read counts the one you have your own link post for (listed under Mine), but not one with no web address", artSection(cycleRw).items.length === 3 && artSection(cycleRw).counts.read === 4);
check("the sentence is made by the setting", artSection(cycleRw).summary === "3 articles added, 4 read.", artSection(cycleRw).summary);
const sumHtml = renderCycle(cycleRw, { only: "articles", headings: "none" });
check("the sentence is a paragraph above the list", sumHtml.startsWith('<div class="cycle-links">\n<p class="cycle-links__summary">3 articles added, 4 read.</p>\n<ul>'), sumHtml);
check("with a heading it comes after the heading", renderCycle(cycleRw, { only: "articles", level: 4 }).startsWith('<div class="cycle-links">\n<h4>Articles</h4>\n<p class="cycle-links__summary">'));
check("summary=false (or the text 'false') leaves it out", !renderCycle(cycleRw, { only: "articles", summary: false }).includes("summary") && !renderCycle(cycleRw, { only: "articles", summary: "false" }).includes("summary"));
check("a plain cycleLinks still does not show articles or their sentence", !renderCycle(cycleRw).includes("added"));
check("one is not plural", (c => artSection(c).summary === "1 article added, 1 read.")(buildCycle({ current: cur, all, settings, external: { readwise: { read: [readwise[0]], added: [addedRw[0]] } } })));
check("nothing added is 0, not blank", (c => artSection(c).summary === "0 articles added, 1 read.")(buildCycle({ current: cur, all, settings, external: { readwise: { read: [readwise[0]], added: [] } } })));
const noneRead = buildCycle({ current: cur, all, settings, external: { readwise: { read: [], added: [addedRw[0]] } } });
check("articles added but none read still gives the sentence, with no empty list", (h => h.includes("1 article added, 0 read.") && !h.includes("<ul>"))(renderCycle(noneRead, { only: "articles", headings: "none" })), renderCycle(noneRead, { only: "articles", headings: "none" }));
check("nothing added and nothing read shows nothing at all", renderCycle(buildCycle({ current: cur, all, settings, external: { readwise: { read: [], added: [] } } }), { only: "articles" }) === "");
check("with no added list (an old saved copy), it says only how many were read", artSection(buildCycle({ current: cur, all, settings, external: { readwise: { read: readwise, added: null } } })).summary === "4 read.");
check("with no readwise data at all there is no sentence and no section", renderCycle(buildCycle({ current: cur, all, settings, external: {} }), { only: "articles" }) === "");
check("the sentence is escaped", renderCycle({ sections: [{ key: "k", title: "K", summary: "5 <b>", counts: { read: 5 }, items: [] }] }, { only: "k" }).includes("5 &lt;b&gt;"));
check("the sentence does not appear in the flat style", !renderCycle(cycleRw, { only: "articles", style: "flat" }).includes("summary"));
check("lookup follows a dotted path and tolerates gaps", lookup({ a: { b: [1] } }, "a.b").length === 1 && lookup({}, "a.b") === undefined && lookup({ a: null }, "a.b") === undefined && lookup({ a: 1 }, "a") === 1 && lookup({ a: 1 }, "") !== 1);
check("countIn uses the date you give it, and ignores rubbish", countIn([{ w: "2026-06-08" }, { w: "2026-07-12" }, {}], (e) => e.w, { from: "2026-06-08", to: "2026-07-11" }) === 1 && countIn(undefined, (e) => e, { from: "a", to: "b" }) === 0);
check("a section without a summary has no counts", buildCycle({ current: cur, all, settings, external: { podcasts } }).sections.find((x) => x.key === "podcasts").summary === undefined);
const viaShortcodeSum = reg.cycleLinks.call({ ctx: { ...ctx, collections: { all: withLink }, readwise: rw } }, { only: "articles", headings: "none", __keywords: true });
check("the shortcode shows the sentence from the template's data", viaShortcodeSum.includes("3 articles added, 4 read."));

console.log(`${ok} of ${n} passed`);
process.exit(ok === n ? 0 : 1);
