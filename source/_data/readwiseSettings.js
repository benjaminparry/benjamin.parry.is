// What counts as an article you have read, and how far back to look. Used by readwise.js (the build) and
// scripts/readwise-check.mjs. See docs/readwise.md.
export default {
  since: "2025-01-01",         // the start of your first cycle: older articles are not downloaded
  category: "article",         // Reader's category: article, email, rss, pdf, epub, tweet, video ...
  minProgress: 0.25,           // an article archived with less than a quarter read is not counted as read
  excludeTags: ["private"],    // an article with this Reader tag never appears on the site
  excludeDomains: [],          // never show articles from these websites, for example ["mybank.example"]
  onlyTags: [],                // the safest way: list a tag, like ["share"], to show ONLY articles that have it
};
