const enc = new TextEncoder();
const toB64 = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b)));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(pw: string, salt: Uint8Array) {
  const key = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
  return crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 100000 }, key, 256);
}

export async function hashPassword(pw: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `${toB64(salt)}$${toB64(await derive(pw, salt))}`;
}

function safeEqual(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [s, h] = stored.split("$");
  if (!s || !h) return false;
  return safeEqual(new Uint8Array(await derive(pw, fromB64(s))), fromB64(h));
}

async function hmac(secret: string, data: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

export async function makeSession(secret: string, uid: number, hours = 12) {
  const payload = btoa(JSON.stringify({ uid, exp: Date.now() + hours * 3600_000 }));
  return `${payload}.${toB64(await hmac(secret, payload))}`;
}

export async function readSession(secret: string, token?: string): Promise<number | null> {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  try {
    if (!safeEqual(await hmac(secret, payload), fromB64(sig))) return null;
    const { uid, exp } = JSON.parse(atob(payload));
    return exp > Date.now() ? uid : null;
  } catch { return null; }
}
