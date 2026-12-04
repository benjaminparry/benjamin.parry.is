# Readwise: articles you have read, in your cycle posts

Each cycle post can list the web articles you finished in [Readwise Reader](https://readwise.io/read) during
that cycle's dates.

```
Reader ──► build ──► {{ readwise.read }} and {{ readwise.added }} ──► {% cycleLinks only="articles" %} in a cycle post
```

Nothing runs in a visitor's browser. Every time the site is built, `source/_data/readwise.js` downloads your archived
articles and the cycle posts pick the ones whose date falls inside their dates.

## What counts as "read"

An article is in a cycle if all of these are true:

1. It is **archived** in Reader (finished articles are moved to the archive).
2. It was **last moved** (archived) on a day inside the cycle's dates, both end days included. This is Reader's `last_moved_at`.
3. It is at least **25% read** (`minProgress`), so articles you archived to clear the pile are not counted. One with no progress recorded is kept.
4. It is not kept private: no Reader tag from `excludeTags` (`private`), not from a website in `excludeDomains`, and, if you use `onlyTags`, it has one of those tags. See *Keeping articles private*.
5. It is not an article you have your own link post for (`bookmarkOf` on a post in `collecting/links`). That one is
   already listed under "Mine".

Reader's documentation does not explain `last_moved_at` or `reading_progress`, so this is an assumption about how they
behave. Check it once with `npm run readwise` (below) against what you remember reading.

## The sentence above the list: "4 articles added, 6 read."

Above the list of articles is one sentence with two numbers:

- **read** is the number of articles you read in the cycle, as defined above. It counts an article you have your own link post for
  (that one is listed under "Mine", not repeated here), so it can be more than the number of links in the list.
- **added** is the number of articles you **added to Reader** in the cycle's dates, wherever they are now (inbox, later,
  shortlist or archive). It is the date you saved the article (`saved_at`, or `created_at` if that is missing), not the date you read
  it. Items that arrive in your RSS **feed** are not counted, because you did not choose them.

The same privacy rules apply to both numbers, so a `private` article is not counted as added or as read. A cycle where you added some
articles and read none still shows the sentence, with no list.

Reader's documentation does not say exactly what `saved_at` means, so check the first run with `npm run readwise`, which prints the sentence
and the articles behind each number.

The wording is the `summary` setting on the `articles` line of `source/_data/cycleSettings.js`. In one post, leave it out with
`{% cycleLinks only="articles", summary=false %}`.

## Setup (once)

1. **Get your token** at <https://readwise.io/access_token>. Treat it like a password.
2. **Try it on your computer.** In Terminal, in the site folder:
   ```
   READWISE_TOKEN=paste-your-token-here npm run readwise
   ```
   It lists the articles that count as read over the last 30 days, and the ones left out and why. Try a whole cycle with
   `npm run readwise -- --since 2026-07-12 --to 2026-11-22`.
3. **Give Netlify the token**: Netlify dashboard, your site, *Site configuration*, *Environment variables*, *Add a variable*.
   Key `READWISE_TOKEN`, value your token. Keep it for **Builds**. Do not put the token in any file in the repository.
4. **Show the articles in a cycle post**, under the heading you want:
   ```
   ### Yours

   {% cycleLinks only="articles", headings="none" %}
   ```
   `headings="none"` gives just the list, for under a heading you wrote yourself. Without it, the list has an "Articles" heading.
   A plain `{% cycleLinks %}` does **not** include articles, so your existing "Mine" lists stay as they are.
5. To see them while writing, run the site with the token: `READWISE_TOKEN=... npm start`.

## Keeping articles private

Three ways, which you can combine. Reader has no custom folders (its locations are fixed: new, later, archive, feed), so
tags are the tool. The check is done on every build and never leaves your computer or Netlify: a private article's title is
not written to any page.

| Way | How | Good for | Risk |
| --- | --- | --- | --- |
| **Tag it private** (opt-out) | In Reader, add the tag `private` to the article. `excludeTags: ["private"]` is already set. | A few odd ones | If you forget to tag one, it is published |
| **Tag it to share** (opt-in) | In `readwiseSettings.js` set `onlyTags: ["share"]`. Only articles you tag `share` in Reader are shown. | Anyone who wants certainty | You must tag the ones you want shown, or nothing appears |
| **Exclude a website** | `excludeDomains: ["mybank.example"]` leaves out that site and its subdomains, however it is tagged. | Whole kinds of site: banking, health, work intranets, dating | It matches the website, not the topic |

The opt-in way is the safest, because a forgotten tag leaves an article out instead of publishing it. If you choose it, tag as
you finish reading (or when you archive). If both `share` and `private` are on an article, `private` wins.

Check what any setting does with `npm run readwise -- --since 2026-07-12 --to 2026-11-22`. Every article it leaves out is listed with
the reason (`tagged private`, `website mybank.example is excluded`, `no share tag`, `only 5% read`).

Nothing else is published: only the title, the website name and the link of each article that is shown. Your highlights, notes
and tags are never written to the site.

## Settings

`source/_data/readwiseSettings.js`:

| Setting | Meaning |
| --- | --- |
| `since` | Only articles updated after this date are downloaded. Use the start of your first cycle. |
| `category` | Which Reader category: `article`, `email`, `rss`, `pdf`, `epub`, `tweet`, `video` |
| `minProgress` | 0 to 1. Archived with less read than this does not count. 0 counts everything archived. |
| `excludeTags` | Reader tags that keep an article off the site. Tag anything you read in private `private` in Reader. |
| `excludeDomains` | Websites that are never shown, with their subdomains: `["mybank.example"]` |
| `onlyTags` | If not empty, only articles with one of these tags are shown (for example `["share"]`). The safest way. |

What is shown after each link (the website name) is in `source/_data/cycleSettings.js`, on the `articles` line.

## Good to know

- **Public repository, public site.** Only articles that fall inside a cycle appear on the page, with their title, link and website.
  Your Readwise data is never committed: the downloaded copy is in `.cache/` (already ignored by git). Use
  the tag and website settings (see *Keeping articles private*) if you want control over what is shown.
- **The lists are worked out on every build.** If you archive an old article later, or un-archive one, the matching cycle
  changes on the next build. A cycle is not frozen when you publish it.
- **A build never fails because of Readwise.** With no token, or if Readwise can't be reached, the last saved copy in
  `.cache/readwise.json` is used, or there are no articles. On Netlify there is no saved copy between builds, so the
  deploy log says why: `[readwise] fetched 212 archived articles and 340 added since 2025-01-01 from Readwise`, or
  `[readwise] READWISE_TOKEN is not set ...`, or `could not fetch from Readwise (...)`.
- **Speed.** Readwise allows 20 requests a minute. Each request returns up to 100 articles, with a pause of a few seconds between
  requests. To count the articles you added, it now looks in four places (new, later, shortlist and archive) one after the other, so a build
  takes a little longer than it did. Setting `since` to the start of your first cycle keeps the download short.
- **`{{ readwise }}` has changed shape.** It used to be a list. It is now `{ read: [...], added: [...] }`, and `cycleSettings.js` points at
  `readwise.read` and `readwise.added`. If you have written your own template using `readwise`, use `readwise.read`.
- **An older saved copy is replaced.** A copy of `.cache/readwise.json` saved before this change has no "added" list, so the next
  build downloads again. Until it can, the sentence says only "6 read." rather than a wrong "0 added".
- On your own computer the downloaded copy is reused for an hour, so `npm start` does not call Readwise on every save.
  Delete `.cache/readwise.json` to force a fresh download.

## If it doesn't work

| What you see | Check |
| --- | --- |
| No articles in a cycle post, deploy log says `READWISE_TOKEN is not set` | The Netlify variable name must be exactly `READWISE_TOKEN`, and available for **Builds**. Then trigger a new deploy. |
| `Readwise answered 401` | The token is wrong or was reset. Copy it again from readwise.io/access_token. |
| `Readwise answered 429` | Too many requests. It waits and tries again by itself. If it keeps failing, wait a minute and rebuild. |
| An article you read is missing | `npm run readwise -- --since ... --to ...` says why: archived outside the dates, under `minProgress`, or a tag. |
| An article is there that you didn't read | It was archived inside the cycle's dates. Raise `minProgress`, tag it `private`, or switch to `onlyTags`. |
| The `articles` heading appears under "Mine" | Use `only="articles"`. It is left out of a plain `{% cycleLinks %}` only if its `optIn: true` line is still in `cycleSettings.js`. |

## Tests

`node scripts/readwise-test.mjs` runs against a pretend Readwise, so it needs no token or network. `node scripts/cycles-test.mjs` covers the cycle side.
