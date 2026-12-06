export type Env = {
  DB: D1Database; SESSION_SECRET: string; SETUP_TOKEN: string;
  SITE_NAME: string; NEWSROOM_API_KEY: string;
};
export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_-]+/g, "-").slice(0, 80) || "article";
export const iso = (d: string) => d.replace(" ", "T") + "Z";
export const readMins = (t: string) => Math.max(1, Math.round(t.split(/\s+/).length / 200));
export const fmt = (d: string) =>
  new Date(iso(d)).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) + " IST";
export const httpsOnly = (s: string) => (/^https:\/\/\S+$/.test(s) ? s : null);
