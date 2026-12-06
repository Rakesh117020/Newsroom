import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { hashPassword, verifyPassword, makeSession, readSession } from "./auth";
import { type Env, esc, slugify, httpsOnly } from "./util";
import pub, { notFoundPage } from "./public";
import api from "./api";
import { canMove, movesFor, STATUS_LABEL, type Status } from "./workflow";

type User = { id: number; email: string; name: string; role: string };
type Vars = { user: User };

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

const CSS = `
:root{--bg:#fff;--fg:#1b1b1f;--mute:#62626b;--line:#dcdce2;--accent:#0b3d91;--bad:#a4161a}
@media (prefers-color-scheme:dark){:root{--bg:#14141a;--fg:#ececf1;--mute:#a0a0ab;--line:#2c2c36;--accent:#8db4ff;--bad:#ff8a8d}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 Georgia,'Times New Roman',serif}
main{max-width:860px;margin:0 auto;padding:1.25rem}
h1,h2,label,button,input,select,textarea,th,.ui{font-family:system-ui,-apple-system,Segoe UI,sans-serif}
h1{font-size:1.6rem;margin:.2rem 0 1rem}h2{font-size:1.1rem;margin:2rem 0 .6rem}
a{color:var(--accent)}
header.bar{display:flex;justify-content:space-between;align-items:center;gap:1rem;border-bottom:1px solid var(--line);padding:.8rem 1.25rem;font-family:system-ui,sans-serif}
header.bar strong{font-size:1.05rem}
label{display:block;margin:.8rem 0 .25rem;font-size:.9rem;color:var(--mute)}
input,select,textarea{width:100%;padding:.6rem;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--fg);font-size:1rem}
textarea{min-height:9rem;font-family:inherit}
button{padding:.55rem .9rem;border:1px solid var(--accent);background:var(--accent);color:var(--bg);border-radius:6px;font-size:.9rem;cursor:pointer}
button.ghost{background:transparent;color:var(--accent)}
button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible,a:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.err{color:var(--bad);font-family:system-ui,sans-serif}
.counts{display:flex;flex-wrap:wrap;gap:.6rem;font-family:system-ui,sans-serif}
.counts span{border:1px solid var(--line);border-radius:6px;padding:.4rem .7rem}
.row{border-top:1px solid var(--line);padding:.8rem 0}
.row small{color:var(--mute);font-family:system-ui,sans-serif}
.row form{display:inline-block;margin:.4rem .4rem 0 0}
.empty{color:var(--mute);font-family:system-ui,sans-serif}
`;

function page(title: string, body: string, site: string, nav = "") {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)} · ${esc(site)}</title>
<style>${CSS}</style></head><body>${nav}<main>${body}</main></body></html>`;
}

// Block cross-site form posts (in addition to SameSite=Strict cookies).
app.use("*", async (c, next) => {
  if (c.req.method === "POST") {
    const origin = c.req.header("origin");
    if (origin && new URL(origin).host !== new URL(c.req.url).host) return c.text("Forbidden", 403);
  }
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
});

// ---------- First-time setup ----------
app.get("/admin/setup", async (c) => {
  const n = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
  if (n!.n > 0) return c.redirect("/admin/login");
  return c.html(setupPage(c.env.SITE_NAME, ""));
});

function setupPage(site: string, error: string) {
  return page("Create admin", `<h1>Create the first admin</h1>
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ""}
<form method="post" action="/admin/setup">
<label for="name">Your name</label><input id="name" name="name" required>
<label for="email">Email</label><input id="email" name="email" type="email" required autocomplete="username">
<label for="password">Password (at least 12 characters)</label>
<input id="password" name="password" type="password" minlength="12" required autocomplete="new-password">
<label for="token">Setup token (the SETUP_TOKEN secret you saved)</label>
<input id="token" name="token" type="password" required>
<p><button>Create admin</button></p></form>`, site);
}

app.post("/admin/setup", async (c) => {
  const n = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
  if (n!.n > 0) return c.redirect("/admin/login");
  const f = await c.req.parseBody();
  const name = String(f.name || "").trim(), email = String(f.email || "").trim().toLowerCase();
  const password = String(f.password || "");
  if (!c.env.SETUP_TOKEN || f.token !== c.env.SETUP_TOKEN)
    return c.html(setupPage(c.env.SITE_NAME, "That setup token is not correct."), 403);
  if (!name || !email.includes("@") || password.length < 12)
    return c.html(setupPage(c.env.SITE_NAME, "Enter a name, a valid email and a password of 12+ characters."), 400);
  await c.env.DB.prepare("INSERT INTO users (email,name,password_hash,role) VALUES (?,?,?, 'admin')")
    .bind(email, name, await hashPassword(password)).run();
  return c.redirect("/admin/login");
});

// ---------- Login / logout ----------
function loginPage(site: string, error: string) {
  return page("Sign in", `<h1>Sign in</h1>
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ""}
<form method="post" action="/admin/login">
<label for="email">Email</label><input id="email" name="email" type="email" required autocomplete="username">
<label for="password">Password</label><input id="password" name="password" type="password" required autocomplete="current-password">
<p><button>Sign in</button></p></form>`, site);
}

app.get("/admin/login", async (c) => {
  const n = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
  if (n!.n === 0) return c.redirect("/admin/setup");
  return c.html(loginPage(c.env.SITE_NAME, ""));
});

app.post("/admin/login", async (c) => {
  const ip = c.req.header("cf-connecting-ip") || "unknown";
  const since = Date.now() - 15 * 60_000;
  const tries = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM login_attempts WHERE ip=? AND at>?")
    .bind(ip, since).first<{ n: number }>();
  if (tries!.n >= 5)
    return c.html(loginPage(c.env.SITE_NAME, "Too many attempts. Try again in 15 minutes."), 429);
  const f = await c.req.parseBody();
  const u = await c.env.DB.prepare("SELECT id,password_hash FROM users WHERE email=?")
    .bind(String(f.email || "").trim().toLowerCase()).first<{ id: number; password_hash: string }>();
  const ok = u ? await verifyPassword(String(f.password || ""), u.password_hash) : false;
  if (!ok) {
    await c.env.DB.prepare("INSERT INTO login_attempts (ip,at) VALUES (?,?)").bind(ip, Date.now()).run();
    await c.env.DB.prepare("DELETE FROM login_attempts WHERE at<?").bind(since).run();
    return c.html(loginPage(c.env.SITE_NAME, "Email or password is incorrect."), 401);
  }
  setCookie(c, "session", await makeSession(c.env.SESSION_SECRET, u!.id), {
    httpOnly: true, secure: true, sameSite: "Strict", path: "/", maxAge: 12 * 3600,
  });
  return c.redirect("/admin");
});

app.post("/admin/logout", (c) => {
  deleteCookie(c, "session", { path: "/" });
  return c.redirect("/admin/login");
});

// ---------- Auth guard for everything else under /admin ----------
app.use("/admin/*", async (c, next) => {
  const p = new URL(c.req.url).pathname;
  if (p === "/admin/login" || p === "/admin/setup") return next();
  const uid = await readSession(c.env.SESSION_SECRET, getCookie(c, "session"));
  const user = uid
    ? await c.env.DB.prepare("SELECT id,email,name,role FROM users WHERE id=?").bind(uid).first<User>()
    : null;
  if (!user) return c.redirect("/admin/login");
  c.set("user", user);
  await next();
});

// ---------- Dashboard ----------
app.get("/admin", async (c) => {
  const user = c.get("user");
  const db = c.env.DB;
  const counts = (await db.prepare("SELECT status, COUNT(*) AS n FROM articles GROUP BY status")
    .all<{ status: Status; n: number }>()).results;
  const cats = (await db.prepare("SELECT id,name FROM categories ORDER BY sort_order")
    .all<{ id: number; name: string }>()).results;
  const arts = (await db.prepare(
    `SELECT a.id,a.title,a.status,a.updated_at,c.name AS cat FROM articles a
     LEFT JOIN categories c ON c.id=a.category_id ORDER BY a.updated_at DESC LIMIT 50`
  ).all<{ id: number; title: string; status: Status; updated_at: string; cat: string | null }>()).results;
  const mode = await db.prepare("SELECT value FROM settings WHERE key='publish_mode'").first<{ value: string }>();

  const countHtml = (Object.keys(STATUS_LABEL) as Status[]).map((s) =>
    `<span>${STATUS_LABEL[s]}: ${counts.find((x) => x.status === s)?.n ?? 0}</span>`).join("");
  const rows = arts.length ? arts.map((a) => `<div class="row">
<strong>${esc(a.title)}</strong> <a class="ui" href="/admin/articles/${a.id}/edit">Edit</a><br><small>${STATUS_LABEL[a.status]} · ${esc(a.cat ?? "No category")} · updated ${esc(a.updated_at)}</small><br>
${movesFor(a.status, user.role).map((m) => `<form method="post" action="/admin/articles/${a.id}/status">
<input type="hidden" name="to" value="${m.to}"><button class="ghost">${m.label}</button></form>`).join("")}</div>`).join("")
    : `<p class="empty">No articles yet. Write the first draft below.</p>`;

  const nav = `<header class="bar"><span><strong>${esc(c.env.SITE_NAME)} admin</strong> <a href="/" target="_blank">View site</a> ${user.role === "admin" ? '<a href="/admin/settings">Settings</a>' : ""}</span>
<form method="post" action="/admin/logout" class="ui">${esc(user.name)} (${user.role}) <button class="ghost">Sign out</button></form></header>`;
  return c.html(page("Dashboard", `
<h1>Newsroom</h1>
<div class="counts">${countHtml}</div>
<p class="ui">Publishing mode: <strong>${mode?.value === "manual" ? "Manual approval" : esc(mode?.value)}</strong></p>
<h2>Articles</h2>${rows}
<h2>New draft</h2>
<form method="post" action="/admin/articles">
<label for="title">Headline</label><input id="title" name="title" required maxlength="200">
<label for="category">Category</label>
<select id="category" name="category_id">${cats.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select>
<label for="body">Article text</label><textarea id="body" name="body"></textarea>
<p><button>Save draft</button></p></form>`, c.env.SITE_NAME, nav));
});

app.post("/admin/articles", async (c) => {
  const f = await c.req.parseBody();
  const title = String(f.title || "").trim().slice(0, 200);
  if (!title) return c.redirect("/admin");
  const slug = `${slugify(title)}-${crypto.randomUUID().slice(0, 6)}`;
  await c.env.DB.prepare("INSERT INTO articles (slug,title,body,category_id) VALUES (?,?,?,?)")
    .bind(slug, title, String(f.body || ""), Number(f.category_id) || null).run();
  return c.redirect("/admin");
});

app.post("/admin/articles/:id/status", async (c) => {
  const user = c.get("user");
  const id = Number(c.req.param("id"));
  const to = String((await c.req.parseBody()).to) as Status;
  const a = await c.env.DB.prepare("SELECT status FROM articles WHERE id=?").bind(id).first<{ status: Status }>();
  if (!a || !(to in STATUS_LABEL) || !canMove(a.status, to, user.role)) return c.text("Not allowed", 403);
  await c.env.DB.prepare(
    `UPDATE articles SET status=?, updated_at=datetime('now'),
     published_at = CASE WHEN ?='published' THEN datetime('now') ELSE published_at END WHERE id=?`
  ).bind(to, to, id).run();
  return c.redirect("/admin");
});


// ---------- Edit article ----------
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
type Full = { id: number; title: string; subtitle: string | null; body: string; category_id: number | null; image_url: string | null;
  image_credit: string | null; seo_title: string | null; seo_description: string | null; tags: string | null; scheduled_at: string | null;
  is_featured: number; is_breaking: number; is_ai_generated: number; status: Status };

app.get("/admin/articles/:id/edit", async (c) => {
  const user = c.get("user"), db = c.env.DB, id = Number(c.req.param("id"));
  const a = await db.prepare("SELECT * FROM articles WHERE id=?").bind(id).first<Full>();
  if (!a) return c.redirect("/admin");
  const cats = (await db.prepare("SELECT id,name FROM categories ORDER BY sort_order").all<{ id: number; name: string }>()).results;
  const srcs = (await db.prepare("SELECT url,publisher,note FROM article_sources WHERE article_id=?").bind(id).all<{ url: string; publisher: string; note: string }>()).results;
  const v = (x: unknown) => esc(x ?? "");
  const sched = a.scheduled_at ? a.scheduled_at.slice(0, 16).replace(" ", "T") : "";
  return c.html(page("Edit article", `<p class="ui"><a href="/admin">&larr; Back to dashboard</a></p>
<h1>Edit article</h1><p class="ui">Status: <strong>${STATUS_LABEL[a.status]}</strong>${a.is_ai_generated ? " · Prepared by the AI newsroom. Check the facts and sources before approving." : ""}</p>
<form method="post" action="/admin/articles/${id}">
<label for="title">Headline</label><input id="title" name="title" required maxlength="200" value="${v(a.title)}">
<label for="subtitle">Summary</label><input id="subtitle" name="subtitle" maxlength="300" value="${v(a.subtitle)}">
<label for="cat">Category</label><select id="cat" name="category_id">${cats.map((x) => `<option value="${x.id}"${x.id === a.category_id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select>
<label for="body">Article text (blank line between paragraphs; start a line with ## for a subheading)</label><textarea id="body" name="body" style="min-height:18rem">${v(a.body)}</textarea>
<label for="img">Image address (https only)</label><input id="img" name="image_url" value="${v(a.image_url)}">
<label for="cr">Image credit</label><input id="cr" name="image_credit" value="${v(a.image_credit)}">
<label for="st">Search title (up to 70 characters)</label><input id="st" name="seo_title" maxlength="70" value="${v(a.seo_title)}">
<label for="sd">Search description (up to 160 characters)</label><input id="sd" name="seo_description" maxlength="160" value="${v(a.seo_description)}">
<label for="tg">Tags (comma separated)</label><input id="tg" name="tags" value="${v(a.tags)}">
<label for="sc">Schedule publishing, UTC (article must be Approved)</label><input id="sc" name="scheduled_at" type="datetime-local" value="${sched}">
<label><input type="checkbox" name="is_featured" value="1" style="width:auto"${a.is_featured ? " checked" : ""}> Featured on home page</label>
${user.role === "admin" ? `<label><input type="checkbox" name="is_breaking" value="1" style="width:auto"${a.is_breaking ? " checked" : ""}> Breaking news (only after you have confirmed it)</label>` : ""}
<p><button>Save changes</button></p></form>
<h2>Sources</h2>${srcs.length ? srcs.map((x) => `<p class="ui"><a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.publisher || x.url)}</a> ${esc(x.note)}</p>`).join("") : '<p class="empty">No sources recorded.</p>'}
${user.role === "admin" ? `<h2>Delete</h2><form method="post" action="/admin/articles/${id}/delete" onsubmit="return confirm('Delete this article permanently?')"><button class="ghost">Delete article</button></form>` : ""}`, c.env.SITE_NAME));
});

app.post("/admin/articles/:id", async (c) => {
  const user = c.get("user"), id = Number(c.req.param("id"));
  const f = await c.req.parseBody();
  const title = str(f.title, 200);
  if (!title) return c.redirect(`/admin/articles/${id}/edit`);
  const sc = str(f.scheduled_at, 16);
  const cur = await c.env.DB.prepare("SELECT is_breaking FROM articles WHERE id=?").bind(id).first<{ is_breaking: number }>();
  if (!cur) return c.redirect("/admin");
  const breaking = user.role === "admin" ? (f.is_breaking === "1" ? 1 : 0) : cur.is_breaking;
  await c.env.DB.prepare(`UPDATE articles SET title=?,subtitle=?,category_id=?,body=?,image_url=?,image_credit=?,seo_title=?,
    seo_description=?,tags=?,scheduled_at=?,is_featured=?,is_breaking=?,updated_at=datetime('now') WHERE id=?`)
    .bind(title, str(f.subtitle, 300), Number(f.category_id) || null, str(f.body, 30000), httpsOnly(str(f.image_url, 500)),
      str(f.image_credit, 200), str(f.seo_title, 70), str(f.seo_description, 160), str(f.tags, 200),
      /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(sc) ? sc.replace("T", " ") + ":00" : null, f.is_featured === "1" ? 1 : 0, breaking, id).run();
  return c.redirect("/admin");
});

app.post("/admin/articles/:id/delete", async (c) => {
  if (c.get("user").role !== "admin") return c.text("Not allowed", 403);
  await c.env.DB.prepare("DELETE FROM articles WHERE id=?").bind(Number(c.req.param("id"))).run();
  return c.redirect("/admin");
});

// ---------- Settings (admin only) ----------
app.get("/admin/settings", async (c) => {
  if (c.get("user").role !== "admin") return c.text("Not allowed", 403);
  const db = c.env.DB;
  const mode = (await db.prepare("SELECT value FROM settings WHERE key='publish_mode'").first<{ value: string }>())?.value;
  const cats = (await db.prepare("SELECT id,name,restricted_for_auto FROM categories ORDER BY sort_order").all<{ id: number; name: string; restricted_for_auto: number }>()).results;
  const opt = (v: string, t: string) => `<option value="${v}"${mode === v ? " selected" : ""}>${t}</option>`;
  return c.html(page("Settings", `<p class="ui"><a href="/admin">&larr; Back to dashboard</a></p><h1>Settings</h1>
<form method="post" action="/admin/settings"><label for="m">How AI articles are published</label>
<select id="m" name="mode">${opt("manual", "Manual approval (recommended)")}${opt("auto", "Automatic for confirmed stories with 2+ sources")}${opt("auto_restricted", "Automatic, except in restricted categories below")}</select>
<h2>Restricted categories (always need a human)</h2>
${cats.map((x) => `<label><input type="checkbox" name="r" value="${x.id}" style="width:auto"${x.restricted_for_auto ? " checked" : ""}> ${esc(x.name)}</label>`).join("")}
<p><button>Save settings</button></p></form>`, c.env.SITE_NAME));
});

app.post("/admin/settings", async (c) => {
  if (c.get("user").role !== "admin") return c.text("Not allowed", 403);
  const f = await c.req.parseBody({ all: true });
  const mode = ["manual", "auto", "auto_restricted"].includes(String(f.mode)) ? String(f.mode) : "manual";
  const r = (Array.isArray(f.r) ? f.r : f.r ? [f.r] : []).map(Number).filter(Boolean);
  const db = c.env.DB;
  await db.batch([
    db.prepare("INSERT INTO settings (key,value) VALUES ('publish_mode',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(mode),
    db.prepare("UPDATE categories SET restricted_for_auto=0"),
    ...r.map((id) => db.prepare("UPDATE categories SET restricted_for_auto=1 WHERE id=?").bind(id)),
  ]);
  return c.redirect("/admin/settings");
});

app.route("/", pub);
app.route("/api", api);

app.notFound((c) => notFoundPage(c));
app.onError((e, c) => { console.error(e); return c.text("Something went wrong.", 500); });

export default {
  fetch: app.fetch,
  // Runs every 15 minutes: publishes Approved articles whose scheduled time has arrived.
  async scheduled(_e: unknown, env: Env) {
    await env.DB.prepare(`UPDATE articles SET status='published', published_at=datetime('now'), updated_at=datetime('now')
      WHERE status='approved' AND scheduled_at IS NOT NULL AND scheduled_at <= datetime('now')`).run();
  },
};
