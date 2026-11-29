# Audiobookshelf: podcasts you have finished, in your cycle posts

Each cycle post can list the podcast episodes you finished in your own [Audiobookshelf](https://www.audiobookshelf.org) server
during that cycle's dates.

```
at home:   Audiobookshelf ──► npm run podcasts ──► source/_data/podcastHistory.json ──► you commit it
on build:  podcastHistory.json ──► {{ podcasts }} ──► {% cycleLinks only="podcasts" %} in a cycle post
```

Your server is on your home network, so Netlify can never reach it. That is why there are two steps. `npm run podcasts` talks to
the server and saves a list in a file. The build only reads that file and never calls the server. A build on Netlify, or on a train,
works exactly the same.

## What counts

An episode is listed in a cycle if:

1. You **finished** it: Audiobookshelf marks it finished (`isFinished`), which happens when you reach the end or when you mark it
   as finished yourself. Episodes you started and stopped halfway are not counted.
2. The day it was marked finished is inside the cycle's dates, both end days included. The day is worked out in `timeZone`
   (`Europe/London`), so an episode finished at 23:30 in summer counts for that evening, not for the next UTC day.
3. It is not kept private (see below).

Your own link posts about a show do **not** hide its episodes. Podcasts are not de-duplicated the way articles are, because one post about
a show would otherwise hide every episode of it.

## Setup (once)

1. **Get a token.** In Audiobookshelf's web page: *Settings*, *Users*, click your user. The token is shown there. Treat it like a password.
2. **Put the address and token in `.env`** (the file in the site folder that git ignores, where `READWISE_TOKEN` is). No quotes, no spaces:
   ```
   AUDIOBOOKSHELF_URL=http://192.168.1.20:13378
   AUDIOBOOKSHELF_TOKEN=paste-your-token-here
   ```
   Use the address you open Audiobookshelf at from your computer. If it is behind a reverse proxy with a path, include it:
   `https://home.example/audiobookshelf`.
3. **Add the command to `package.json`**, in `"scripts"`:
   ```
   "podcasts": "node --env-file-if-exists=.env scripts/podcasts-sync.mjs"
   ```
   Put a comma at the end of the line above it. This new line, if it is the last in the list, must **not** have a comma, or npm says "Invalid package.json".
4. **Add the section to `source/_data/cycleSettings.js`** if you did not copy the whole file. It is the `podcasts` line.
5. **Try it.** `npm run podcasts -- --dry` lists what it found and saves nothing. When it looks right, run `npm run podcasts`.

You do not need to give Netlify anything.

## The routine

When you write a cycle post at home:

```
npm run podcasts
git diff source/_data/podcastHistory.json      # optional: see what was added
```

Then put this where you want the list:

```
### Yours

{% cycleLinks only="podcasts", headings="none" %}
```

and commit `source/_data/podcastHistory.json` along with the post. If you forget to run it, the post just has no new episodes. Nothing breaks,
and you can run it later.

A different cycle: `npm run podcasts -- --since 2026-07-12 --to 2026-11-22` shows which episodes fall in it. Add `--days 90` for the last 90 days.

## Lots of episodes: grouping by show

A long cycle can have dozens of episodes. `groupFrom` in the `podcasts` line of `cycleSettings.js` gathers a show's episodes under one entry
once there are that many of them. With `groupFrom: 3`:

```
Without grouping                     With grouping (a show with 3 or more episodes)
* Episode A - Show 1                 * Show 1
* Episode B - Show 2                     * Episode A
* Episode C - Show 1                     * Episode C
* Episode D - Show 1                     * Episode D
                                     * Episode B - Show 2
```

- The group sits where the show's first episode was, and the show name is linked if it has a page.
- A show with fewer episodes than the limit is listed as before, with the show after the title.
- `groupFrom: 0` never groups. In a post, `{% cycleLinks only="podcasts", groupFrom=4 %}` overrides the setting for that post, and `groupFrom=0` turns it off.
- Show names are matched ignoring capitals and extra spaces.
- It applies to the normal grouped style, not `style="flat"`.

## What it saves

`source/_data/podcastHistory.json` holds, for each episode: its title, the show, a link and the day you finished it. Nothing else.

- Each run **adds** new episodes. An episode the server no longer has (some podcasts delete old episodes) **stays** in the file, so
  your history keeps growing.
- Something you have since marked private, or excluded in the settings, is **taken out** of the file on the next run.
- Anything left out for privacy is never written to the file. Remember the file is in git, and git remembers earlier versions of it.
  Decide what is private **before** the first run.

## Keeping a show private

Settings are in `source/_data/audiobookshelfSettings.js`.

- `excludeTags: ["private"]`: in Audiobookshelf, give a show the tag `private` (open the show, *Edit*, *Tags*). Tags are read when you run
  `npm run podcasts`, so run it again after tagging.
- `excludeShows: ["Some Private Show"]`: name them here instead. This is applied by the build as well, so it takes effect without a new run.
- `onlyShows: ["Unfinished Business"]`: the safest way. Only the shows you name are ever saved or shown.

## Links

Audiobookshelf has no web page for an episode, only for the show (its Apple Podcasts page, if the show has one). So an episode links to its show.
You can choose where:

```js
showLinks: { "Unfinished Business": "https://unfinished.bz/episodes" },
```

`linkShows: false` makes every title plain text. A show with no page and no `showLinks` entry is listed as plain text, with the show name after it.
Your server's own address is never used as a link, because nobody else can open it.

## Books

Finished books are **not** saved or added to your reading posts. At the end of the output, `npm run podcasts` prints each book finished in the time window
in the form a post in `source/reading/` uses, to paste into its `read:` list:

```
  Deep Work, Cal Newport
    - started: 2026-09-17
      finished: 2026-11-18
      context: audio
```

Change `context` to whatever you call audio in your other posts. Merging them in automatically would mean the script editing your posts,
which I would leave as a separate decision.

## If something is wrong

| You see | What it means |
| --- | --- |
| `Set AUDIOBOOKSHELF_URL and AUDIOBOOKSHELF_TOKEN` | They are not in `.env`, or `npm run podcasts` is not using the `--env-file-if-exists=.env` line from step 3. |
| `could not reach Audiobookshelf ... Is the server running, and are you on your home network?` | The address is wrong, the server is off, or you are not at home (or on your VPN). |
| `answered 401` or `403` | The token is wrong or has been reset. Copy it again. |
| `had no mediaProgress list. Which version ...` | This version of Audiobookshelf answers `/api/me` differently from the documentation. Tell me the version and what `/api/me` returns, with anything private removed. |
| `N could not be looked up` | Episodes or shows you finished have since been removed from the server. Anything already saved is kept. |
| An episode finished at home is missing from the list | Check its day with `npm run podcasts -- --dry --days 7`. If it is the wrong day, check `timeZone`. |

## Tests

`node scripts/audiobookshelf-test.mjs` runs against a pretend server, with no real server or token needed.
