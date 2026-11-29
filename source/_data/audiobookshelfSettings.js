// Podcasts you have finished in your own Audiobookshelf server. Used by scripts/podcasts-sync.mjs (npm run podcasts)
// and source/_data/podcasts.js (the build). See docs/audiobookshelf.md.
export default {
  timeZone: "Europe/London",   // which calendar day a finish counts for, so a late-night episode lands on the day you remember
  since: "2025-01-01",         // the start of your first cycle: episodes finished before this are ignored
  excludeTags: ["private"],    // a tag you give a show in Audiobookshelf. Checked when you run npm run podcasts
  excludeShows: [],            // never show these shows, by name exactly as Audiobookshelf has it: ["Some Private Show"]
  onlyShows: [],               // the safest way: list shows, like ["Unfinished Business"], to show ONLY those
  linkShows: true,             // false = the episode titles are plain text, with no link at all
  showLinks: {},               // where a show's episodes link to, instead of its Apple Podcasts page:
                               //   { "Unfinished Business": "https://unfinished.bz/episodes" }
};
