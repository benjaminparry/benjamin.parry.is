// What goes into a cycle's list of links, and where to find it. Edit this file to add or change a type of content.
//
// folder      the folder inside source/ (so "watching" means source/watching/)
// skip        folders inside it to leave out
// activityKey for things you watch, play or listen to: the front matter list of dated entries (watched:, listened: ...)
//             A post is included if one of those dates is in the cycle. Without it, the post's own date is used.
// note        optional: a short bit of text to show after the link (return nothing to show nothing)
// data        instead of folder: take the items from a list in the data cascade, like readwise
// optIn       true = only shown when asked for with only="..."
export default {
  inputDir: "source",
  cyclesFolder: "collecting/cycles", // where cycle posts live, used to find the previous cycle

  sections: [
    { key: "writing",   title: "Writing",   folder: "writing" },
    { key: "collecting", title: "Collecting", folder: "collecting", skip: ["cycles"] },
    { key: "watching",  title: "Watching",  folder: "watching",  activityKey: "watched",  note: (d) => d.rating_emoji },
    { key: "playing",   title: "Playing",   folder: "playing",   activityKey: "played" },
    { key: "listening", title: "Listening", folder: "listening", activityKey: "listened", note: (d) => d.artist },
    // Web articles read in Readwise Reader (see docs/readwise.md). Shown only where you ask for them by name:
    //   {% cycleLinks only="articles", headings="none" %}
    // data       the list of articles you read: readwise.read in source/_data/readwise.js
    // addedData  the list of articles you added: counted for the sentence above the list, not listed
    // summary    that sentence. added is how many you added in the cycle, read how many you read. added is
    //            unknown (undefined) until Readwise has been fetched with the new code, so it says only the read count then.
    //            In a post, {% cycleLinks only="articles", summary=false %} leaves it out.
    // optIn      left out of a plain {% cycleLinks %}, so they do not end up under "Mine"
    // note       what is shown after the link: the website it is on
    {
      key: "articles", title: "Articles", data: "readwise.read", addedData: "readwise.added", optIn: true,
      summary: ({ added, read }) => (added === undefined ? `${read} read.` : `${added} ${added === 1 ? "article" : "articles"} added, ${read} read.`),
      note: (item) => item.site,
    },
    { key: "podcasts", title: "Podcasts", data: "podcasts", optIn: true, dateOf: (e) => e.finished, dedupe: false, allowNoLink: true, note: (e) => e.show, groupBy: (e) => e.show, groupFrom: 3 },
    // To add another type later, copy a line, for example:
    // { key: "reading", title: "Reading", folder: "reading", activityKey: "read" },
  ],
};
