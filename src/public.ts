import { Hono, type Context } from "hono";
import { type Env, esc, iso, fmt, readMins } from "./util";

type Ctx = Context<any>;
type Art = {
  id: number; slug: string; title: string; subtitle: string | null; body: string;
  image_url: string | null; image_credit: string | null; published_at: string; updated_at: string;
  cat: string | null; cat_slug: string | null; author: string | null; views: number;
  is_breaking: number; seo_title: string | null; seo_description: string | null; tags: string | null;
};
const SEL = `SELECT a.*, c.name AS cat, c.slug AS cat_slug, u.name AS author FROM articles a
  LEFT JOIN categories c ON c.id=a.category_id LEFT JOIN authors u ON u.id=a.author_id`;
const PUB = `a.status='published'`;
const PAGE = 12;

const CSS = `
:root{--bg:#fff;--fg:#16161a;--mute:#5d5d66;--line:#e3e3e8;--accent:#b3122a;--soft:#f5f5f7}
:root[data-theme=dark]{--bg:#121216;--fg:#ececf0;--mute:#a2a2ad;--line:#2b2b33;--accent:#ff6b7d;--soft:#1b1b21}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:17px/1.6 Georgia,'Times New Roman',serif}
a{color:inherit;text-decoration:none}a:hover h3,a:hover h2{text-decoration:underline}
a:focus-visible,button:focus-visible,input:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.w{max-width:1100px;margin:0 auto;padding:0 1rem}
.sans,header,nav,small,button,input,footer{font-family:system-ui,-apple-system,Segoe UI,sans-serif}
.top{display:flex;align-items:center;justify-content:space-between;gap:1rem;padding:.9rem 0}
.brand{font:700 1.7rem Georgia,serif;letter-spacing:-.02em}
.tools{display:flex;gap:.5rem}.tools input{padding:.45rem .6rem;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--fg);width:9rem}
button{padding:.45rem .7rem;border:1px solid var(--line);background:var(--bg);color:var(--fg);border-radius:6px;cursor:pointer}
nav{border-top:1px solid var(--line);border-bottom:1px solid var(--line);overflow-x:auto;white-space:nowrap;position:sticky;top:0;background:var(--bg);z-index:5}
nav a{display:inline-block;padding:.7rem .8rem;font-size:.92rem}nav a:hover{color:var(--accent)}
.brk{background:var(--accent);color:#fff;font:.9rem system-ui,sans-serif;padding:.5rem 0}.brk b{margin-right:.6rem}.brk a{margin-right:1.2rem;text-decoration:underline}
.grid{display:grid;gap:1.5rem;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));margin:1.5rem 0}
.card img,.hero img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:6px;background:var(--soft)}
.card h3{font-size:1.15rem;line-height:1.25;margin:.5rem 0 .3rem}.card p{margin:0 0 .3rem;color:var(--mute);font-size:.95rem}
small{color:var(--mute)}
.hero{display:grid;gap:1.2rem;margin:1.5rem 0;grid-template-columns:1fr}
@media(min-width:800px){.hero{grid-template-columns:3fr 2fr;align-items:center}}
.hero h2{font-size:clamp(1.7rem,4vw,2.6rem);line-height:1.12;margin:.3rem 0}
.cols{display:grid;gap:2rem}@media(min-width:900px){.cols{grid-template-columns:2fr 1fr}}
.side{border-left:1px solid var(--line);padding-left:1.2rem}.side li{margin:.7rem 0}
h1.t{font-size:clamp(1.9rem,5vw,3rem);line-height:1.1;margin:1.2rem 0 .5rem}
.sub{font-size:1.2rem;color:var(--mute)}
.art{max-width:680px;margin:0 auto}.art p{margin:1.1rem 0}.art h2{font-size:1.4rem;margin:2rem 0 .5rem}
.art img.f{width:100%;border-radius:6px}.cap{font-size:.85rem}
.share a,.share button{display:inline-block;margin:0 .4rem .4rem 0;padding:.35rem .7rem;border:1px solid var(--line);border-radius:6px;font-size:.85rem}
.srcs{background:var(--soft);padding:1rem 1.2rem;border-radius:6px;font-size:.92rem}
.pn{display:flex;justify-content:space-between;gap:1rem;margin:2rem 0}
footer{border-top:1px solid var(--line);margin-top:3rem;padding:1.5rem 0;font-size:.9rem;color:var(--mute)}footer a{margin-right:1rem}
.pg{display:flex;justify-content:space-between;margin:1rem 0}
#rp{position:fixed;top:0;left:0;height:3px;width:0;background:var(--accent);z-index:10}
.empty{color:var(--mute);padding:2rem 0}
`;

async function layout(c: Ctx, o: {
  title: string; desc?: string; path: string; image?: string | null; og?: string;
  ld?: object[]; body: string; noindex?: boolean; progress?: boolean;
}) {
  const site = c.env.SITE_NAME, origin = new URL(c.req.url).origin;
  const cats = (await c.env.DB.prepare("SELECT slug,name FROM categories ORDER BY sort_order")
    .all<{ slug: string; name: string }>()).results;
  const brk = (await c.env.DB.prepare(
    `SELECT slug,title FROM articles WHERE status='published' AND is_breaking=1
     AND published_at > datetime('now','-1 day') ORDER BY published_at DESC LIMIT 3`
  ).all<{ slug: string; title: string }>()).results;
  const full = o.title === site ? site : `${o.title} | ${site}`;
  const url = origin + o.path;
  const ld = (o.ld || []).map((j) =>
    `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, "\\u003c")}</script>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(full)}</title>
<meta name="description" content="${esc(o.desc || "")}">
<link rel="canonical" href="${esc(url)}">
${o.noindex ? '<meta name="robots" content="noindex">' : '<meta name="robots" content="index,follow,max-image-preview:large">'}
<meta property="og:site_name" content="${esc(site)}"><meta property="og:title" content="${esc(o.title)}">
<meta property="og:description" content="${esc(o.desc || "")}"><meta property="og:url" content="${esc(url)}">
<meta property="og:type" content="${o.og || "website"}">${o.image ? `<meta property="og:image" content="${esc(o.image)}">` : ""}
<meta name="twitter:card" content="${o.image ? "summary_large_image" : "summary"}">
<link rel="alternate" type="application/rss+xml" title="${esc(site)}" href="/rss.xml">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='12' fill='%23b3122a'/%3E%3Ctext x='32' y='46' font-size='40' font-family='Georgia' font-weight='700' text-anchor='middle' fill='white'%3ED%3C/text%3E%3C/svg%3E">
<script>try{var t=localStorage.getItem('t')||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light');document.documentElement.dataset.theme=t}catch(e){}</script>
<style>${CSS}</style>${ld}</head><body>
${o.progress ? '<div id="rp"></div>' : ""}
${brk.length ? `<div class="brk"><div class="w"><b>Breaking</b>${brk.map((b) => `<a href="/article/${esc(b.slug)}">${esc(b.title)}</a>`).join("")}</div></div>` : ""}
<header><div class="w top"><a class="brand" href="/">${esc(site)}</a>
<form class="tools" action="/search" role="search"><input name="q" type="search" placeholder="Search" aria-label="Search">
<button type="button" id="th" aria-label="Switch dark or light mode">Theme</button></form></div></header>
<nav aria-label="Sections"><div class="w"><a href="/">Home</a>${cats.map((x) => `<a href="/category/${x.slug}">${esc(x.name)}</a>`).join("")}<a href="/trending">Trending</a></div></nav>
<main class="w">${o.body}</main>
<footer><div class="w"><p>${["about", "contact", "editorial-policy", "privacy", "terms", "corrections-policy", "advertise"].map((p) => `<a href="/page/${p}">${p.replace("-", " ").replace(/^./, (m) => m.toUpperCase())}</a>`).join("")}<a href="/bookmarks">Saved</a><a href="/rss.xml">RSS</a></p>
<p>&copy; ${new Date().getFullYear()} ${esc(site)}. All rights reserved.</p></div></footer>
<script>document.getElementById('th').onclick=function(){var d=document.documentElement,n=d.dataset.theme==='dark'?'light':'dark';d.dataset.theme=n;try{localStorage.setItem('t',n)}catch(e){}};
var rp=document.getElementById('rp');if(rp)addEventListener('scroll',function(){var h=document.documentElement;rp.style.width=(h.scrollTop/(h.scrollHeight-h.clientHeight||1)*100)+'%'});</script>
</body></html>`;
}

const card = (a: Art) => `<article class="card"><a href="/article/${esc(a.slug)}">
${a.image_url ? `<img src="${esc(a.image_url)}" alt="" loading="lazy" width="640" height="360">` : ""}<h3>${esc(a.title)}</h3></a>
${a.subtitle ? `<p>${esc(a.subtitle)}</p>` : ""}<small>${esc(a.cat ?? "")} <time datetime="${iso(a.published_at)}">${fmt(a.published_at)}</time></small></article>`;

const pager = (base: string, page: number, more: boolean) => (page > 1 || more) ? `<div class="pg sans">
${page > 1 ? `<a href="${base}${base.includes("?") ? "&" : "?"}page=${page - 1}">Newer</a>` : "<span></span>"}
${more ? `<a href="${base}${base.includes("?") ? "&" : "?"}page=${page + 1}">Older</a>` : ""}</div>` : "";

const pageNum = (c: Ctx) => Math.max(1, Math.min(500, Number(c.req.query("page")) || 1));

function renderBody(b: string) {
  return b.split(/\n{2,}/).map((p) => {
    p = p.trim();
    if (!p) return "";
    if (p.startsWith("## ")) return `<h2>${esc(p.slice(3))}</h2>`;
    return `<p>${esc(p).replace(/\n/g, "<br>")}</p>`;
  }).join("");
}

export async function notFoundPage(c: Ctx) {
  return c.html(await layout(c, { title: "Page not found", path: new URL(c.req.url).pathname, noindex: true,
    body: `<div class="empty"><h1>Page not found</h1><p>That page does not exist or has been removed. <a href="/"><u>Go to the home page</u></a>.</p></div>` }), 404);
}

const app = new Hono<{ Bindings: Env }>();

app.get("/", async (c) => {
  const db = c.env.DB, page = pageNum(c);
  const hero = page === 1 ? await db.prepare(`${SEL} WHERE ${PUB} ORDER BY a.is_featured DESC, a.published_at DESC LIMIT 1`).first<Art>() : null;
  const rows = (await db.prepare(`${SEL} WHERE ${PUB} AND a.id != ? ORDER BY a.published_at DESC LIMIT ? OFFSET ?`)
    .bind(hero?.id ?? 0, PAGE + 1, (page - 1) * PAGE).all<Art>()).results;
  const top = (await db.prepare(`${SEL} WHERE ${PUB} AND a.views>0 ORDER BY a.views DESC LIMIT 5`).all<Art>()).results;
  const more = rows.length > PAGE;
  if (!hero && !rows.length && page === 1)
    return c.html(await layout(c, { title: c.env.SITE_NAME, path: "/", body: `<p class="empty">No stories yet. Publish one from the admin dashboard.</p>` }));
  const heroHtml = hero ? `<article class="hero"><a href="/article/${esc(hero.slug)}">${hero.image_url ? `<img src="${esc(hero.image_url)}" alt="" width="800" height="450">` : ""}</a>
<div><small>${esc(hero.cat ?? "")}</small><a href="/article/${esc(hero.slug)}"><h2>${esc(hero.title)}</h2></a>
<p class="sub">${esc(hero.subtitle ?? "")}</p><small><time datetime="${iso(hero.published_at)}">${fmt(hero.published_at)}</time></small></div></article>` : "";
  return c.html(await layout(c, { title: c.env.SITE_NAME, path: page > 1 ? `/?page=${page}` : "/",
    desc: `Latest news from ${c.env.SITE_NAME}.`,
    ld: [{ "@context": "https://schema.org", "@type": "NewsMediaOrganization", name: c.env.SITE_NAME, url: new URL(c.req.url).origin }],
    body: `${heroHtml}<div class="cols"><section><h2 class="sans">Latest</h2><div class="grid">${rows.slice(0, PAGE).map(card).join("")}</div>${pager("/", page, more)}</section>
${top.length ? `<aside class="side"><h2 class="sans">Most read</h2><ol>${top.map((a) => `<li><a href="/article/${esc(a.slug)}">${esc(a.title)}</a></li>`).join("")}</ol></aside>` : ""}</div>` }));
});

app.get("/category/:slug", async (c) => {
  const db = c.env.DB, page = pageNum(c);
  const cat = await db.prepare("SELECT id,name,slug FROM categories WHERE slug=?").bind(c.req.param("slug")).first<{ id: number; name: string; slug: string }>();
  if (!cat) return notFoundPage(c);
  const rows = (await db.prepare(`${SEL} WHERE ${PUB} AND a.category_id=? ORDER BY a.published_at DESC LIMIT ? OFFSET ?`)
    .bind(cat.id, PAGE + 1, (page - 1) * PAGE).all<Art>()).results;
  return c.html(await layout(c, { title: cat.name, path: `/category/${cat.slug}${page > 1 ? `?page=${page}` : ""}`, desc: `${cat.name} news and analysis.`,
    body: `<h1 class="t">${esc(cat.name)}</h1>${rows.length ? `<div class="grid">${rows.slice(0, PAGE).map(card).join("")}</div>` : `<p class="empty">No stories in this section yet.</p>`}${pager(`/category/${cat.slug}`, page, rows.length > PAGE)}` }));
});

app.get("/article/:slug", async (c) => {
  const db = c.env.DB;
  const a = await db.prepare(`${SEL} WHERE ${PUB} AND a.slug=?`).bind(c.req.param("slug")).first<Art>();
  if (!a) return notFoundPage(c);
  c.executionCtx.waitUntil(db.prepare("UPDATE articles SET views=views+1 WHERE id=?").bind(a.id).run());
  const [src, rel, prev, next] = await Promise.all([
    db.prepare("SELECT url,publisher,title FROM article_sources WHERE article_id=?").bind(a.id).all<{ url: string; publisher: string; title: string }>(),
    db.prepare(`${SEL} WHERE ${PUB} AND a.category_id=(SELECT category_id FROM articles WHERE id=?) AND a.id!=? ORDER BY a.published_at DESC LIMIT 3`).bind(a.id, a.id).all<Art>(),
    db.prepare(`${SEL} WHERE ${PUB} AND a.published_at<? ORDER BY a.published_at DESC LIMIT 1`).bind(a.published_at).first<Art>(),
    db.prepare(`${SEL} WHERE ${PUB} AND a.published_at>? ORDER BY a.published_at ASC LIMIT 1`).bind(a.published_at).first<Art>(),
  ]);
  const origin = new URL(c.req.url).origin, url = `${origin}/article/${a.slug}`;
  const desc = a.seo_description || a.subtitle || a.body.slice(0, 150);
  const ld = [{
    "@context": "https://schema.org", "@type": "NewsArticle", headline: (a.seo_title || a.title).slice(0, 110),
    datePublished: iso(a.published_at), dateModified: iso(a.updated_at), mainEntityOfPage: url,
    author: [{ "@type": "Person", name: a.author || "Newsroom Desk" }],
    publisher: { "@type": "Organization", name: c.env.SITE_NAME, url: origin },
    ...(a.image_url ? { image: [a.image_url] } : {}),
  }, {
    "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: origin },
      { "@type": "ListItem", position: 2, name: a.cat || "News", item: `${origin}/category/${a.cat_slug}` },
      { "@type": "ListItem", position: 3, name: a.title }] }];
  const enc = encodeURIComponent;
  const body = `<article class="art"><small>${a.cat_slug ? `<a href="/category/${a.cat_slug}">${esc(a.cat)}</a>` : ""}</small>
<h1 class="t">${esc(a.title)}</h1>${a.subtitle ? `<p class="sub">${esc(a.subtitle)}</p>` : ""}
<p><small>By ${esc(a.author || "Newsroom Desk")}<br>Published <time datetime="${iso(a.published_at)}">${fmt(a.published_at)}</time>
${a.updated_at > a.published_at ? `<br>Updated <time datetime="${iso(a.updated_at)}">${fmt(a.updated_at)}</time>` : ""}<br>${readMins(a.body)} min read</small></p>
${a.image_url ? `<figure style="margin:0"><img class="f" src="${esc(a.image_url)}" alt="${esc(a.title)}" width="1200" height="675">${a.image_credit ? `<figcaption class="cap"><small>Image: ${esc(a.image_credit)}</small></figcaption>` : ""}</figure>` : ""}
${renderBody(a.body)}
${src.results.length ? `<div class="srcs"><strong>Sources</strong><ul>${src.results.map((s) => `<li><a href="${esc(s.url)}" rel="noopener noreferrer nofollow" target="_blank"><u>${esc(s.publisher || s.title || s.url)}</u></a></li>`).join("")}</ul></div>` : ""}
<p class="share sans"><a href="https://wa.me/?text=${enc(a.title + " " + url)}" rel="noopener">WhatsApp</a><a href="https://twitter.com/intent/tweet?url=${enc(url)}&text=${enc(a.title)}" rel="noopener">X</a><a href="https://www.facebook.com/sharer/sharer.php?u=${enc(url)}" rel="noopener">Facebook</a><button id="bm" data-s="${esc(a.slug)}" data-t="${esc(a.title)}">Save</button></p></article>
<div class="art pn sans">${prev ? `<a href="/article/${esc(prev.slug)}"><small>Previous</small><br>${esc(prev.title)}</a>` : "<span></span>"}${next ? `<a href="/article/${esc(next.slug)}" style="text-align:right"><small>Next</small><br>${esc(next.title)}</a>` : ""}</div>
${rel.results.length ? `<h2 class="sans">Related</h2><div class="grid">${rel.results.map(card).join("")}</div>` : ""}
<script>(function(){var b=document.getElementById('bm'),k='bm',g=function(){try{return JSON.parse(localStorage.getItem(k)||'[]')}catch(e){return[]}};
function r(){b.textContent=g().some(function(x){return x.s==b.dataset.s})?'Saved':'Save'}r();
b.onclick=function(){var l=g(),i=l.findIndex(function(x){return x.s==b.dataset.s});if(i>-1)l.splice(i,1);else l.push({s:b.dataset.s,t:b.dataset.t});try{localStorage.setItem(k,JSON.stringify(l))}catch(e){}r()}})();</script>`;
  return c.html(await layout(c, { title: a.seo_title || a.title, desc, path: `/article/${a.slug}`, image: a.image_url, og: "article", ld, body, progress: true }));
});

app.get("/search", async (c) => {
  const q = (c.req.query("q") || "").trim().slice(0, 80);
  let rows: Art[] = [];
  if (q.length >= 2) {
    const l = `%${q}%`;
    rows = (await c.env.DB.prepare(`${SEL} WHERE ${PUB} AND (a.title LIKE ?1 OR a.subtitle LIKE ?1 OR a.body LIKE ?1 OR a.tags LIKE ?1) ORDER BY a.published_at DESC LIMIT 30`)
      .bind(l).all<Art>()).results;
  }
  return c.html(await layout(c, { title: q ? `Search: ${q}` : "Search", path: "/search", noindex: true,
    body: `<h1 class="t">Search</h1><form action="/search" class="tools" role="search"><input name="q" value="${esc(q)}" aria-label="Search" style="width:100%;max-width:420px"><button>Search</button></form>
${q.length >= 2 ? (rows.length ? `<div class="grid">${rows.map(card).join("")}</div>` : `<p class="empty">No results for “${esc(q)}”. Try different words.</p>`) : ""}` }));
});

app.get("/trending", async (c) => {
  const rows = (await c.env.DB.prepare(`${SEL} WHERE ${PUB} AND a.views>0 ORDER BY a.views DESC LIMIT 20`).all<Art>()).results;
  return c.html(await layout(c, { title: "Trending", path: "/trending", desc: "The most-read stories, ranked by real reader views.",
    body: `<h1 class="t">Trending</h1>${rows.length ? `<div class="grid">${rows.map(card).join("")}</div>` : `<p class="empty">Nothing is trending yet. Rankings appear as readers open stories.</p>`}` }));
});

app.get("/bookmarks", async (c) => c.html(await layout(c, { title: "Saved stories", path: "/bookmarks", noindex: true,
  body: `<h1 class="t">Saved stories</h1><ul id="l"></ul><p class="empty" id="e" hidden>You have not saved any stories. Saved stories stay on this device only.</p>
<script>try{var l=JSON.parse(localStorage.getItem('bm')||'[]'),u=document.getElementById('l');l.forEach(function(x){var li=document.createElement('li'),a=document.createElement('a');a.href='/article/'+encodeURIComponent(x.s);a.textContent=x.t;li.appendChild(a);u.appendChild(li)});if(!l.length)document.getElementById('e').hidden=false}catch(e){}</script>` })));

const PAGES: Record<string, [string, string]> = {
  about: ["About Us", "We publish news and analysis for a general audience. Replace this text with your publication's story, mission and team."],
  contact: ["Contact Us", "Reach the newsroom at the email address you add here. Replace this text with your real contact details."],
  "editorial-policy": ["Editorial Policy", "We aim to report accurately and fairly. Some stories are prepared with AI assistance and are reviewed by a human editor before publication unless stated otherwise. Every story lists its sources. We separate confirmed facts from claims and speculation, and we do not publish fabricated quotes or images. Edit this policy to match how you actually work."],
  "corrections-policy": ["Corrections Policy", "If we get something wrong we correct it promptly and note the update on the article. Send corrections to the contact address on the Contact page."],
  privacy: ["Privacy Policy", "This site does not use advertising or tracking cookies. Your theme choice and saved stories are kept in your own browser and are never sent to us. We count article views without identifying you. Have this policy reviewed before launch, and update it if you add analytics or ads."],
  terms: ["Terms & Conditions", "Content on this site is provided for general information. Do not republish our articles without permission. Replace this with terms reviewed for your situation."],
  advertise: ["Advertise With Us", "To discuss advertising, use the contact details on the Contact page."],
};
app.get("/page/:slug", async (c) => {
  const p = PAGES[c.req.param("slug")];
  if (!p) return notFoundPage(c);
  return c.html(await layout(c, { title: p[0], path: `/page/${c.req.param("slug")}`, desc: p[1].slice(0, 150),
    body: `<div class="art"><h1 class="t">${esc(p[0])}</h1><p>${esc(p[1])}</p></div>` }));
});

// ---------- SEO feeds ----------
const xml = (c: Ctx, body: string) => c.body(body, 200, { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=900" });

app.get("/robots.txt", (c) => c.text(`User-agent: *\nDisallow: /admin\nDisallow: /api\nDisallow: /search\n\nSitemap: ${new URL(c.req.url).origin}/sitemap.xml\nSitemap: ${new URL(c.req.url).origin}/news-sitemap.xml\n`));

app.get("/sitemap.xml", async (c) => {
  const o = new URL(c.req.url).origin;
  const arts = (await c.env.DB.prepare("SELECT slug,updated_at FROM articles WHERE status='published' ORDER BY published_at DESC LIMIT 5000").all<{ slug: string; updated_at: string }>()).results;
  const cats = (await c.env.DB.prepare("SELECT slug FROM categories").all<{ slug: string }>()).results;
  return xml(c, `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${o}/</loc></url>
${cats.map((x) => `<url><loc>${o}/category/${x.slug}</loc></url>`).join("")}
${arts.map((a) => `<url><loc>${o}/article/${esc(a.slug)}</loc><lastmod>${iso(a.updated_at)}</lastmod></url>`).join("")}</urlset>`);
});

app.get("/news-sitemap.xml", async (c) => {
  const o = new URL(c.req.url).origin;
  const arts = (await c.env.DB.prepare("SELECT slug,title,published_at FROM articles WHERE status='published' AND published_at > datetime('now','-2 days') ORDER BY published_at DESC LIMIT 1000").all<{ slug: string; title: string; published_at: string }>()).results;
  return xml(c, `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${arts.map((a) => `<url><loc>${o}/article/${esc(a.slug)}</loc><news:news><news:publication><news:name>${esc(c.env.SITE_NAME)}</news:name><news:language>en</news:language></news:publication><news:publication_date>${iso(a.published_at)}</news:publication_date><news:title>${esc(a.title)}</news:title></news:news></url>`).join("")}</urlset>`);
});

app.get("/rss.xml", async (c) => {
  const o = new URL(c.req.url).origin;
  const arts = (await c.env.DB.prepare(`${SEL} WHERE ${PUB} ORDER BY a.published_at DESC LIMIT 30`).all<Art>()).results;
  return xml(c, `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${esc(c.env.SITE_NAME)}</title><link>${o}</link><description>Latest news</description>
${arts.map((a) => `<item><title>${esc(a.title)}</title><link>${o}/article/${esc(a.slug)}</link><guid>${o}/article/${esc(a.slug)}</guid><pubDate>${new Date(iso(a.published_at)).toUTCString()}</pubDate><description>${esc(a.subtitle || a.body.slice(0, 200))}</description></item>`).join("")}</channel></rss>`);
});

export default app;
