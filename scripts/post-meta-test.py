"""Tests partials/syndication-links.html, partials/webmention-count.html and macros/webmentions.html, and that the
layouts use them in the right places. Real Nunjucks can't run here, so Jinja2 stands in: the templates use only syntax both
understand, and the site's own filters are replaced by small Python versions (the real ones are tested in webmentions tests).
Run:  python3 scripts/post-meta-test.py
"""
import re, sys, pathlib
from urllib.parse import urlparse
from jinja2 import Environment, FileSystemLoader, select_autoescape

root = pathlib.Path(__file__).resolve().parent.parent
inc = root / "source/_includes"
ok = n = 0
def check(name, cond, detail=""):
    global ok, n
    n += 1
    if cond: ok += 1
    else: print("FAIL", name, detail)

def hostname(url):
    h = urlparse(str(url)).hostname
    return re.sub(r"^www\.", "", h) if h else str(url)

env = Environment(loader=FileSystemLoader(str(inc)), autoescape=select_autoescape(["html"]))
env.filters["hostname"] = hostname
# webmentionsFor: the mentions whose target is this page (types option honoured), summary: just the total
def mentions_for(all_, url, options=None):
    types = (options or {}).get("types")
    return [m for m in (all_ or []) if m["target"] == url and (not types or m["type"] in types)]
env.filters["webmentionsFor"] = mentions_for
env.filters["webmentionSummary"] = lambda found: {"total": len(found), "breakdown": f"{len(found)} things"}
env.filters["isoDateTime"] = env.filters["longDateTime"] = lambda d: d

def render(name, **ctx):
    ctx.setdefault("posse", {"mastodon": {"instance": "https://mastodon.social"}})
    return env.get_template(name).render(**ctx)
squash = lambda s: re.sub(r"\s+", " ", s).strip()

# ---------------- syndication links
S = "partials/syndication-links.html"
m, b, l = "https://mastodon.social/@benjaminparry/1", "https://bsky.app/profile/benjamin.parry.is/post/3abc", "https://www.linkedin.com/feed/update/urn:li:share:1"
check("no syndication: nothing at all", render(S).strip() == "" and render(S, syndication=[]).strip() == "")
one = render(S, syndication=[m])
check("one copy", squash(one) == f'<p class="syndication-links">Also posted on <a rel="syndication" href="{m}">Mastodon</a></p>', squash(one))
two = squash(render(S, syndication=[m, b]))
check("two copies are joined with 'and'", two.endswith('<a rel="syndication" href="%s">Mastodon</a> and <a rel="syndication" href="%s">Bluesky</a></p>' % (m, b)), two)
three = squash(render(S, syndication=[m, b, l]))
check("three copies: commas, then 'and' before the last", ">Mastodon</a>, <a" in three and ">Bluesky</a> and <a" in three and three.count(",") == 1 and three.endswith('>LinkedIn</a></p>'), three)
check("the three networks get their names, not their addresses", all(x not in three.split("href")[0] for x in ["mastodon.social", "bsky.app"]) and ">LinkedIn<" in three)
check("a link is plain text and has no stray spaces inside the tag", ' >' not in three and '< ' not in three and '"> ' not in three and ' </a>' not in three, three)
other = squash(render(S, syndication=["https://www.news.ycombinator.com/item?id=1", "https://micro.blog/ben/1"]))
check("any other site is named by its address, without www", ">news.ycombinator.com</a> and" in other and ">micro.blog</a></p>" in other, other)
check("a single address in the front matter (not a list) works", squash(render(S, syndication=b)) == f'<p class="syndication-links">Also posted on <a rel="syndication" href="{b}">Bluesky</a></p>')
check("Mastodon is whichever instance is in the settings", ">Mastodon</a>" in render(S, syndication=["https://hachyderm.io/@x/1"], posse={"mastodon": {"instance": "https://hachyderm.io"}}) and ">hachyderm.io</a>" in render(S, syndication=["https://hachyderm.io/@x/1"]))
check("it copes with no posse settings at all", ">hachyderm.io</a>" in render(S, syndication=["https://hachyderm.io/@x/1"], posse={}))
check("the visible links are rel=syndication only: no u-syndication, so parsers do not see each twice", "u-syndication" not in three)
check("an address is escaped", "&amp;" in render(S, syndication=["https://x.example/a?b=1&c=2"]) and "&c=2" not in render(S, syndication=["https://x.example/a?b=1&c=2"]))
check("no blank lines to upset Markdown", not re.search(r"\n\s*\n", three))

# ---------------- webmention count
C = "partials/webmention-count.html"
page = {"url": "/writing/a-post/"}
wm = lambda n, t="like-of", url="/writing/a-post/": [{"target": url, "type": t} for _ in range(n)]
check("webmentions switched off: nothing", render(C, showWebmentions=False, webmentions=wm(3), page=page).strip() == "")
check("switched on, none yet: nothing, not even the bar", render(C, showWebmentions=True, webmentions=[], page=page).strip() == "")
check("none for this page: nothing", render(C, showWebmentions=True, webmentions=wm(2, url="/other/"), page=page).strip() == "")
three_wm = squash(render(C, showWebmentions=True, webmentions=wm(3), page=page))
check("several: a bar and a link to the section", three_wm == '<span aria-hidden="true">|</span> <a class="webmention-count" href="#webmentions">3 webmentions</a>', three_wm)
check("one is not plural", squash(render(C, showWebmentions=True, webmentions=wm(1), page=page)).endswith(">1 webmention</a>"))
check("it uses the same options as the section", squash(render(C, showWebmentions=True, webmentions=wm(2, "like-of") + wm(1, "in-reply-to"), webmentionOptions={"types": ["in-reply-to"]}, page=page)).endswith(">1 webmention</a>"))
check("the id can be changed with the same option as the section", 'href="#replies"' in render(C, showWebmentions=True, webmentions=wm(2), webmentionOptions={"id": "replies"}, page=page))
check("the output is a link, not escaped text", "&lt;" not in three_wm and "<a " in three_wm)

# ---------------- the section has the id the link points to
M = env.get_template("macros/webmentions.html")
section = M.module.mentions(wm(2), page, None) if False else None
tmpl = env.from_string('{% from "macros/webmentions.html" import mentions %}{{ mentions(webmentions, page, options) }}')
sec = tmpl.render(webmentions=[{"target": "/writing/a-post/", "type": "like-of", "author": {"name": "A"}, "verb": "liked"}] * 2, page=page, options=None)
check("the section has the id the count links to", 'id="webmentions"' in sec and 'class="webmentions"' in sec, sec[:120])
sec2 = tmpl.render(webmentions=[{"target": "/writing/a-post/", "type": "like-of", "author": {"name": "A"}, "verb": "liked"}], page=page, options={"id": "replies"})
check("and it follows the id option", 'id="replies"' in sec2 and 'id="webmentions"' not in sec2)
check("the section's heading and count are unchanged", "<h2>Webmentions (2)</h2>" in sec and "2 webmentions:" in sec)

# ---------------- the layouts
layouts = ["attending-post", "celebrating-post", "collecting-post", "making-post", "now-post", "sending-post", "speaking-post", "working-project", "writing-post"]
for name in layouts:
    text = (inc / f"layouts/{name}.html").read_text()
    date_p = re.search(r"<p>(?:(?!</p>).)*?dt-published(?:(?!</p>).)*?</p>", text, re.S)
    check(f"{name}: the count is inside the paragraph with the date", bool(date_p) and 'partials/webmention-count.html' in date_p.group(0), name)
    check(f"{name}: the count comes after the date", bool(date_p) and date_p.group(0).index("dt-published") < date_p.group(0).index("webmention-count"))
    i_tags, i_syn, i_meta, i_wm = (text.find(x) for x in ['partials/tags.html', 'partials/syndication-links.html', 'partials/h-entry-meta.html', 'partials/webmentions.html'])
    check(f"{name}: syndication links are after the tags and before the microformats and the webmentions", -1 < i_tags < i_syn < i_meta < i_wm, (i_tags, i_syn, i_meta, i_wm))
    check(f"{name}: each include appears once", text.count("partials/syndication-links.html") == 1 and text.count("partials/webmention-count.html") == 1)
# a layout that has no webmentions section at all must not get a count linking nowhere
for name in ["listening-item", "playing-item", "watching-item", "reading-item", "listening-artist", "working-engagement", "working-organisation"]:
    text = (inc / f"layouts/{name}.html").read_text()
    check(f"{name}: left alone (it has no webmentions section)", "webmention-count" not in text and "syndication-links" not in text)
check("every layout with a webmentions section has a count", all(("partials/webmentions.html" in p.read_text()) == ("webmention-count" in p.read_text()) for p in (inc / "layouts").glob("*.html")))

print(f"{ok}/{n} checks passed")
sys.exit(0 if ok == n else 1)
