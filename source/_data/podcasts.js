// The podcast episodes you have finished, available in every template as {{ podcasts }}.
// The cycle posts use it: {% cycleLinks only="podcasts" %}. Settings are in audiobookshelfSettings.js. See docs/audiobookshelf.md.
//
// This only reads source/_data/podcastHistory.json, which `npm run podcasts` saves. It never calls your Audiobookshelf
// server, because Netlify can't reach a server on your home network.
import { readHistory, visibleEpisodes } from "../../_config/audiobookshelf.js";
import settings from "./audiobookshelfSettings.js";

export default function () {
  return visibleEpisodes(readHistory(new URL("./podcastHistory.json", import.meta.url)), settings);
}
