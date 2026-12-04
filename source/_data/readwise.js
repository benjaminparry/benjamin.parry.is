// The web articles you have read and added in Readwise Reader, available in every template as {{ readwise }}:
// {{ readwise.read }} (the ones you read) and {{ readwise.added }} (the ones you added).
// The cycle posts use it: {% cycleLinks only="articles" %}. Settings are in readwiseSettings.js. See docs/readwise.md.
//
// Needs the READWISE_TOKEN environment variable (your token from https://readwise.io/access_token).
// Without it the build still works, the cycle posts just have no articles.
import { fetchReader } from "../../_config/readwise.js";
import settings from "./readwiseSettings.js";

export default async function () {
  return fetchReader({
    ...settings,
    token: process.env.READWISE_TOKEN,
    cacheFile: ".cache/readwise.json",
    // On Netlify (or any CI) always fetch fresh. On your own computer reuse the last copy for an hour,
    // so `npm start` doesn't call Readwise every time you save a file.
    maxAgeMinutes: process.env.NETLIFY || process.env.CI ? 0 : 60,
  });
}
