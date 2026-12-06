import { Hono } from "hono";
import { type Env, slugify, httpsOnly } from "./util";

const api = new Hono<{ Bindings: Env }>();

function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

api.use("*", async (c, next) => {
  const key = c.env.NEWSROOM_API_KEY;
  const got = (c.req.header("authorization") || "").replace(/^Bearer /, "");
  if (!key || key.length < 32 || !same(got, key)) return c.json({ error: "unauthorized" }, 401);
  await next();
});

api.post("/v1/articles", async (c) => {
  let b: any;
  try { b = await c.req.json(); } catch { return c.json({ error: "Body must be valid JSON" }, 400); }
  const bad = (m: string) => c.json({ error: m }, 400);
  const s = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const title = s(b.title, 200), body = s(b.body, 30000);
  if (title.length < 10) return bad("title must be at least 10 characters");
  if (body.length < 300) return bad("body must be at least 300 characters");
  const sources = (Array.isArray(b.sources) ? b.sources.slice(0, 20) : []).filter(
    (x: any) => x && typeof x.url === "string" && /^https?:\/\/\S+$/.test(x.url));
  if (!sources.length) return bad("sources: at least one item with an http(s) url is required");
  const db = c.env.DB;
  const cat = await db.prepare("SELECT id, restricted_for_auto FROM categories WHERE slug=?")
    .bind(s(b.category, 40)).first<{ id: number; restricted_for_auto: number }>();
  if (!cat) return bad("category must be an existing category slug, e.g. 'world'");

  const recent = await db.prepare(
    "SELECT COUNT(*) AS n FROM articles WHERE is_ai_generated=1 AND created_at > datetime('now','-1 hour')"
  ).first<{ n: number }>();
  if (recent!.n >= 30) return c.json({ error: "rate limit: max 30 AI articles per hour" }, 429);

  const mode = (await db.prepare("SELECT value FROM settings WHERE key='publish_mode'").first<{ value: string }>())?.value;
  const confirmed = b.confidence === "confirmed" && sources.length >= 2;
  const auto = confirmed && (mode === "auto" || (mode === "auto_restricted" && !cat.restricted_for_auto));
  const status = auto ? "published" : "pending_review";

  const author = await db.prepare("SELECT id FROM authors WHERE slug='newsroom-desk'").first<{ id: number }>();
  const slug = `${slugify(title)}-${crypto.randomUUID().slice(0, 6)}`;
  const tags = Array.isArray(b.tags) ? b.tags.slice(0, 10).map((t: unknown) => s(t, 30)).filter(Boolean).join(",") : "";
  const r = await db.prepare(
    `INSERT INTO articles (slug,title,subtitle,body,category_id,author_id,status,is_ai_generated,
      image_url,image_credit,seo_title,seo_description,tags,published_at)
     VALUES (?,?,?,?,?,?,?,1,?,?,?,?,?, CASE WHEN ?='published' THEN datetime('now') END)`
  ).bind(slug, title, s(b.subtitle, 300), body, cat.id, author?.id ?? null, status,
    httpsOnly(s(b.image_url, 500) ) , s(b.image_credit, 200), s(b.seo_title, 70),
    s(b.seo_description, 160), tags, status).run();
  const id = r.meta.last_row_id as number;
  await db.batch(sources.map((x: any) =>
    db.prepare("INSERT INTO article_sources (article_id,url,publisher,title,accessed_at,note) VALUES (?,?,?,?,datetime('now'),?)")
      .bind(id, x.url.slice(0, 500), s(x.publisher, 100), s(x.title, 200), s(x.note, 300))));
  // Note: is_breaking can never be set through the API; only a human admin can mark breaking news.
  return c.json({ id, slug, status, url: `${new URL(c.req.url).origin}/article/${slug}` }, 201);
});

export default api;
