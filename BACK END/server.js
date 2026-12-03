/* Studex backend — zero npm dependencies. Needs Node.js 22.13 or newer.
   Run:  node server.js        (or: npm start)                                   */
"use strict";
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");

/* ---------- config (.env file or real environment variables) ---------- */
try {
  for (const line of fs.readFileSync(path.join(__dirname, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
} catch (_) { /* no .env file is fine */ }
const E = process.env;
const PORT = +E.PORT || 3000;
let DB_FILE = E.DB_FILE || path.join(__dirname, "studex.db");
try {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  const writeProbe = path.join(path.dirname(DB_FILE), ".studex-write-test-" + process.pid);
  fs.writeFileSync(writeProbe, "ok");
  fs.unlinkSync(writeProbe);
} catch (e) {
  console.error("Database mount unavailable:", e.code || e.message);
  DB_FILE = path.join(__dirname, "studex.db");
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
}
const PUBLIC = path.join(__dirname, "..", "FRONT END");
const SESSION_DAYS = 30;
const MAX_BODY = 1024 * 1024; // 1 MB
const PROD = E.NODE_ENV === "production";
const TEXTBEE = {
 apiKey: E.TEXTBEE_API_KEY || "",
 deviceId: E.TEXTBEE_DEVICE_ID || "",
 simSlotIndex: Number.isInteger(+E.TEXTBEE_SIM_SLOT_INDEX) && +E.TEXTBEE_SIM_SLOT_INDEX >= 0 && +E.TEXTBEE_SIM_SLOT_INDEX <= 7 ? +E.TEXTBEE_SIM_SLOT_INDEX : null,
};
const SMS_ON = !!TEXTBEE.apiKey;
const SMS_DAILY_CAP = +E.SMS_DAILY_CAP || 10;

/* ---------- database ---------- */
const SUPABASE_URL = E.SUPABASE_URL || "";
const SUPABASE_KEY = E.SUPABASE_SERVICE_ROLE_KEY || "";
const SUPABASE_ON = !!(SUPABASE_URL && SUPABASE_KEY);
let db = null;

async function sb(table, method = "GET", query = "", body) {
  if (!SUPABASE_ON) throw new Error("Supabase is not configured.");
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}${query}`, {
    method,
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json", Accept: "application/json", Prefer: method === "POST" ? "return=representation" : "return=minimal" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${await r.text()}`);
  if (r.status === 204 || method === "DELETE") return null;
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}

const local = SUPABASE_ON ? null : (() => {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  db = new DatabaseSync(DB_FILE);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, pw_salt TEXT NOT NULL, pw_hash TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS data(user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, json TEXT NOT NULL, version INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sms_sent(user_id INTEGER NOT NULL, task_id TEXT NOT NULL, slot TEXT NOT NULL, sent_at INTEGER NOT NULL, PRIMARY KEY(user_id,task_id,slot));`);
  return db;
})();

const q = SUPABASE_ON ? {
  userByEmail: { get: async (email) => (await sb("users", "GET", `?select=*&email=eq.${encodeURIComponent(email)}&limit=1`))?.[0] || null },
  userById: { get: async (id) => (await sb("users", "GET", `?select=id,email,name&id=eq.${id}&limit=1`))?.[0] || null },
  addUser: { run: async (email, name, salt, hash, created) => ({ lastInsertRowid: (await sb("users", "POST", "", { email, name, pw_salt: salt, pw_hash: hash, created_at: created }))[0].id }) },
  setPw: { run: (salt, hash, id) => sb("users", "PATCH", `?id=eq.${id}`, { pw_salt: salt, pw_hash: hash }) },
  delUser: { run: (id) => sb("users", "DELETE", `?id=eq.${id}`) },
  addSess: { run: (hash, userId, expires) => sb("sessions", "POST", "", { token_hash: hash, user_id: userId, expires_at: expires }) },
  sess: { get: async (hash, now) => (await sb("sessions", "GET", `?select=user_id&token_hash=eq.${encodeURIComponent(hash)}&expires_at=gt.${now}&limit=1`))?.[0] || null },
  delSess: { run: (hash) => sb("sessions", "DELETE", `?token_hash=eq.${encodeURIComponent(hash)}`) },
  delUserSess: { run: (id, hash) => sb("sessions", "DELETE", `?user_id=eq.${id}&token_hash=neq.${encodeURIComponent(hash)}`) },
  delAllSess: { run: (id) => sb("sessions", "DELETE", `?user_id=eq.${id}`) },
  purgeSess: { run: (now) => sb("sessions", "DELETE", `?expires_at=lte.${now}`) },
  getData: { get: async (id) => (await sb("data", "GET", `?select=json,version&user_id=eq.${id}&limit=1`))?.[0] || null },
  addData: { run: (id, json, version, updated) => sb("data", "POST", "", { user_id: id, json, version, updated_at: updated }) },
  setData: { run: (json, version, updated, id) => sb("data", "PATCH", `?user_id=eq.${id}`, { json, version, updated_at: updated }) },
  allData: { all: () => sb("data", "GET", "?select=user_id,json") },
  smsSent: { get: async (id, taskId, slot) => (await sb("sms_sent", "GET", `?select=task_id&user_id=eq.${id}&task_id=eq.${encodeURIComponent(taskId)}&slot=eq.${encodeURIComponent(slot)}&limit=1`))?.[0] || null },
  smsAdd: { run: async (id, taskId, slot, sent) => {
    const existing = await sb("sms_sent", "GET", `?select=task_id&user_id=eq.${id}&task_id=eq.${encodeURIComponent(taskId)}&slot=eq.${encodeURIComponent(slot)}&limit=1`);
    if (!existing?.length) await sb("sms_sent", "POST", "", { user_id: id, task_id: taskId, slot, sent_at: sent });
  } },
  smsCount: { get: async (id, after) => ({ n: (await sb("sms_sent", "GET", `?select=task_id&user_id=eq.${id}&sent_at=gt.${after}`)).length }) },
  smsPurge: { run: (before) => sb("sms_sent", "DELETE", `?sent_at=lt.${before}`) },
} : {
  userByEmail: { get: (email) => db.prepare("SELECT * FROM users WHERE email=?").get(email) },
  userById: { get: (id) => db.prepare("SELECT id,email,name FROM users WHERE id=?").get(id) },
  addUser: { run: (...a) => db.prepare("INSERT INTO users(email,name,pw_salt,pw_hash,created_at) VALUES(?,?,?,?,?)").run(...a) },
  setPw: { run: (...a) => db.prepare("UPDATE users SET pw_salt=?,pw_hash=? WHERE id=?").run(...a) },
  delUser: { run: (id) => db.prepare("DELETE FROM users WHERE id=?").run(id) },
  addSess: { run: (...a) => db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)").run(...a) },
  sess: { get: (...a) => db.prepare("SELECT user_id FROM sessions WHERE token_hash=? AND expires_at>?").get(...a) },
  delSess: { run: (h) => db.prepare("DELETE FROM sessions WHERE token_hash=?").run(h) },
  delUserSess: { run: (...a) => db.prepare("DELETE FROM sessions WHERE user_id=? AND token_hash!=?").run(...a) },
  delAllSess: { run: (id) => db.prepare("DELETE FROM sessions WHERE user_id=?").run(id) },
  purgeSess: { run: (now) => db.prepare("DELETE FROM sessions WHERE expires_at<=?").run(now) },
  getData: { get: (id) => db.prepare("SELECT json,version FROM data WHERE user_id=?").get(id) },
  addData: { run: (...a) => db.prepare("INSERT INTO data(user_id,json,version,updated_at) VALUES(?,?,?,?)").run(...a) },
  setData: { run: (...a) => db.prepare("UPDATE data SET json=?,version=?,updated_at=? WHERE user_id=?").run(...a) },
  allData: { all: () => db.prepare("SELECT user_id,json FROM data").all() },
  smsSent: { get: (...a) => db.prepare("SELECT 1 FROM sms_sent WHERE user_id=? AND task_id=? AND slot=?").get(...a) },
  smsAdd: { run: (...a) => db.prepare("INSERT OR IGNORE INTO sms_sent(user_id,task_id,slot,sent_at) VALUES(?,?,?,?)").run(...a) },
  smsCount: { get: (...a) => db.prepare("SELECT COUNT(*) AS n FROM sms_sent WHERE user_id=? AND sent_at>?").get(...a) },
  smsPurge: { run: (before) => db.prepare("DELETE FROM sms_sent WHERE sent_at<?").run(before) },
};

/* ---------- passwords & sessions ---------- */
const scrypt = (pw, salt) => new Promise((res, rej) =>
  crypto.scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? rej(e) : res(k))));
async function hashPw(pw) {
  const salt = crypto.randomBytes(16);
  return { salt: salt.toString("hex"), hash: (await scrypt(pw, salt)).toString("hex") };
}
async function checkPw(pw, saltHex, hashHex) {
  const k = await scrypt(pw, Buffer.from(saltHex, "hex"));
  const h = Buffer.from(hashHex, "hex");
  return k.length === h.length && crypto.timingSafeEqual(k, h);
}
const DUMMY = { salt: crypto.randomBytes(16).toString("hex"), hash: crypto.randomBytes(64).toString("hex") };
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
async function newSession(userId) {
  const token = crypto.randomBytes(32).toString("base64url");
  await q.addSess.run(sha(token), userId, Date.now() + SESSION_DAYS * 864e5);
  return token;
}
const parseCookies = (h) => Object.fromEntries((h || "").split(";").map((c) => c.trim().split("=")).filter((p) => p[0]).map(([k, ...v]) => [k, v.join("=")]));
function cookie(req, token, maxAge) {
  const secure = PROD || req.headers["x-forwarded-proto"] === "https";
  return `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}
async function authed(req) {
  const t = parseCookies(req.headers.cookie).sid;
  if (!t) return null;
  const s = await q.sess.get(sha(t), Date.now());
  if (!s) return null;
  const user = await q.userById.get(s.user_id);
  return user ? { user, tokenHash: sha(t) } : null;
}

/* ---------- rate limiting (in memory) ---------- */
const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (arr.length >= max) { hits.set(key, arr); return true; }
  arr.push(now); hits.set(key, arr); return false;
}
setInterval(() => { const now = Date.now(); for (const [k, a] of hits) if (!a.some((t) => now - t < 36e5)) hits.delete(k); }, 6e5).unref();
const clearHits = (key) => hits.delete(key);

/* ---------- http helpers ---------- */
const ip = (req) => (PROD && req.headers["x-forwarded-for"] ? String(req.headers["x-forwarded-for"]).split(",")[0].trim() : req.socket.remoteAddress) || "?";
function send(res, status, obj, headers = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(body);
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > MAX_BODY) { reject({ status: 413, error: "Too much data." }); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks)) : {}); } catch (_) { reject({ status: 400, error: "Invalid JSON." }); } });
    req.on("error", () => reject({ status: 400, error: "Bad request." }));
  });
}
const SEC = {
  "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin",
  "Content-Security-Policy": [
    "default-src 'self'", "script-src 'self' https://accounts.google.com/gsi/client",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com/gsi/style",
    "font-src https://fonts.gstatic.com", "img-src 'self' data:",
    "connect-src 'self' https://www.googleapis.com https://accounts.google.com/gsi/",
    "frame-src https://accounts.google.com/gsi/", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join("; "),
};
const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath);
  if (rel === "/" || rel === "") rel = "/index.html";
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { "Content-Type": "text/plain" }); return res.end("Not found"); }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache", ...SEC });
    res.end(req.method === "HEAD" ? undefined : buf);
  });
}

/* ---------- validation ---------- */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const validData = (d) => d && typeof d === "object" && !Array.isArray(d) && Array.isArray(d.tasks) && Array.isArray(d.entries) && Array.isArray(d.notifs);
const normalizeData = (d) => d && typeof d === "object" ? { ...d, tasks: Array.isArray(d.tasks) ? d.tasks : [], entries: Array.isArray(d.entries) ? d.entries : [], notifs: Array.isArray(d.notifs) ? d.notifs : [] } : null;
const cleanName = (n, email) => String(n || "").trim().slice(0, 60) || email.split("@")[0];

/* ---------- API ---------- */
async function api(req, res, route) {
  const method = req.method;
  const origin = req.headers.origin;
  if (origin) {
    try {
      const originUrl = new URL(origin);
      const localOrigin = originUrl.hostname === "localhost" || originUrl.hostname === "127.0.0.1";
      if (localOrigin) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Access-Control-Allow-Credentials", "true");
        res.setHeader("Vary", "Origin");
      } else if (originUrl.host !== req.headers.host) {
        return send(res, 403, { error: "Cross-site request blocked." });
      }
    } catch (_) { return send(res, 403, { error: "Bad origin." }); }
  }
  if (method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.writeHead(204); return res.end();
  }
  if (method !== "GET" && method !== "HEAD") {
    // CSRF defence: JSON content type forces a CORS preflight (which we never allow); also check Origin.
    if (!(req.headers["content-type"] || "").startsWith("application/json") && method !== "DELETE") return send(res, 415, { error: "Unsupported content type." });
  }

  if (route === "/health" && method === "GET") {
    const persistent = SUPABASE_ON || DB_FILE.startsWith("/var/data/") || DB_FILE.startsWith("/data/");
    return send(res, 200, { ok: true, sms: SMS_ON, database: SUPABASE_ON ? "supabase" : DB_FILE, persistent, supabase: SUPABASE_ON });
  }

  if (route === "/signup" && method === "POST") {
    if (limited("signup:" + ip(req), 10, 36e5)) return send(res, 429, { error: "Too many sign-ups from this network. Try again later." });
    const b = await readJson(req);
    const email = String(b.email || "").trim().toLowerCase(), pw = String(b.password || "");
    if (!EMAIL_RE.test(email) || email.length > 254) return send(res, 400, { error: "Enter a valid email address." });
    if (pw.length < 8 || pw.length > 200) return send(res, 400, { error: "Use at least 8 characters for your password." });
    if (await q.userByEmail.get(email)) return send(res, 409, { error: "An account with this email already exists." });
    const { salt, hash } = await hashPw(pw);
    const name = cleanName(b.name, email);
    const result = await q.addUser.run(email, name, salt, hash, Date.now());
    const id = Number(result.lastInsertRowid);
    const token = await newSession(id);
    return send(res, 201, { user: { email, name }, data: null, version: 0 }, { "Set-Cookie": cookie(req, token, SESSION_DAYS * 86400) });
  }

  if (route === "/login" && method === "POST") {
    const b = await readJson(req);
    const email = String(b.email || "").trim().toLowerCase(), pw = String(b.password || "");
    const key = "login:" + ip(req) + ":" + email;
    if (limited(key + ":lock", 8, 15 * 6e4)) return send(res, 429, { error: "Too many attempts. Wait 15 minutes and try again." });
    const u = await q.userByEmail.get(email);
    const ok = await checkPw(pw.slice(0, 200), u ? u.pw_salt : DUMMY.salt, u ? u.pw_hash : DUMMY.hash);
    if (!u || !ok) return send(res, 401, { error: "Email or password is incorrect." });
    clearHits(key + ":lock");
    await q.purgeSess.run(Date.now());
    const token = await newSession(u.id), d = await q.getData.get(u.id);
    return send(res, 200, { user: { email: u.email, name: u.name }, data: d ? JSON.parse(d.json) : null, version: d ? d.version : 0 }, { "Set-Cookie": cookie(req, token, SESSION_DAYS * 86400) });
  }

  const a = await authed(req);
  if (!a) return send(res, 401, { error: "Not signed in." }, { "Set-Cookie": cookie(req, "", 0) });
  const { user } = a;

  if (route === "/logout" && method === "POST") {
    await q.delSess.run(a.tokenHash);
    return send(res, 200, { ok: true }, { "Set-Cookie": cookie(req, "", 0) });
  }
  if (route === "/me" && method === "GET") {
    const d = await q.getData.get(user.id);
    return send(res, 200, { user: { email: user.email, name: user.name }, data: d ? JSON.parse(d.json) : null, version: d ? d.version : 0 });
  }
  if (route === "/data" && method === "GET") {
    const d = await q.getData.get(user.id);
    return send(res, 200, { data: d ? JSON.parse(d.json) : null, version: d ? d.version : 0 });
  }
  if (route === "/data" && method === "PUT") {
    const b = await readJson(req);
    const data = normalizeData(b.data);
    if (!validData(data)) return send(res, 400, { error: "Invalid data." });
    const cur = await q.getData.get(user.id), curV = cur ? cur.version : 0;
    if (Number.isInteger(b.version) && b.version !== curV && cur) return send(res, 409, { error: "Out of date.", data: normalizeData(JSON.parse(cur.json)), version: curV });
    const json = JSON.stringify(data);
    if (json.length > MAX_BODY) return send(res, 413, { error: "Too much data." });
    if (cur) await q.setData.run(json, curV + 1, Date.now(), user.id); else await q.addData.run(user.id, json, 1, Date.now());
    return send(res, 200, { version: curV + 1 });
  }
  if (route === "/password" && method === "POST") {
    if (limited("pw:" + user.id, 5, 15 * 6e4)) return send(res, 429, { error: "Too many attempts. Try again later." });
    const b = await readJson(req), u = await q.userByEmail.get(user.email), next = String(b.next || "");
    if (!(await checkPw(String(b.current || ""), u.pw_salt, u.pw_hash))) return send(res, 401, { error: "Current password is incorrect." });
    if (next.length < 8 || next.length > 200) return send(res, 400, { error: "Use at least 8 characters for your new password." });
    const { salt, hash } = await hashPw(next);
    await q.setPw.run(salt, hash, user.id); await q.delUserSess.run(user.id, a.tokenHash);
    return send(res, 200, { ok: true });
  }
  if (route === "/account" && method === "DELETE") {
    const b = await readJson(req), u = await q.userByEmail.get(user.email);
    if (!(await checkPw(String(b.password || ""), u.pw_salt, u.pw_hash))) return send(res, 401, { error: "Password is incorrect." });
    await q.delUser.run(user.id);
    return send(res, 200, { ok: true }, { "Set-Cookie": cookie(req, "", 0) });
  }
  if (route === "/sms/test" && method === "POST") {
    if (!SMS_ON) return send(res, 501, { error: "SMS isn’t set up on this server yet." });
    if (limited("smstest:" + user.id, 3, 36e5)) return send(res, 429, { error: "Test limit reached. Try again in an hour." });
    const d = await q.getData.get(user.id), set = d ? JSON.parse(d.json).set || {} : {};
    const to = normPhone(set.phone);
    if (!to) return send(res, 400, { error: "Save a phone number in international format (like +639171234567) first." });
    try {
      await sendSms(to, "Studex: SMS reminders are working.");
      const now = Date.now(); await q.smsAdd.run(user.id, "test", "test:" + now, now);
      const count = await q.smsCount.get(user.id, now - 7 * 864e5);
      return send(res, 200, { ok: true, sentWeek: count.n });
    } catch (e) { return send(res, 502, { error: "The SMS provider rejected the message: " + e.message }); }
  }
  if (route === "/sms/schedule" && method === "POST") {
    if (!SMS_ON) return send(res, 501, { error: "SMS isn’t set up on this server yet." });
    if (limited("smschedule:" + user.id, 5, 36e5)) return send(res, 429, { error: "Too many schedule texts. Try again later." });
    const b = await readJson(req);
    const to = normPhone(b.phone);
    if (!to) return send(res, 400, { error: "Enter a phone number in international format (like +639171234567)." });
    const message = String(b.message || "").trim().slice(0, 600);
    if (!message) return send(res, 400, { error: "There is no schedule message to send." });
    try {
      await sendSms(to, message);
      const now = Date.now(); await q.smsAdd.run(user.id, "schedule", "schedule:" + now, now);
      const count = await q.smsCount.get(user.id, now - 7 * 864e5);
      return send(res, 200, { ok: true, sentWeek: count.n });
    } catch (e) { return send(res, 502, { error: "The SMS provider rejected the message: " + e.message }); }
  }
  if (route === "/sms/status" && method === "GET") {
    const after = Date.now() - 7 * 864e5;
    const count = await q.smsCount.get(user.id, after);
    return send(res, 200, { ok: SMS_ON, connected: SMS_ON, sentWeek: count.n });
  }
  return send(res, 404, { error: "Not found." });
}

/* ---------- SMS reminders (optional; needs TextBee settings in .env) ---------- */
const normPhone = (p) => { const s = String(p || "").replace(/[^\d+]/g, ""); return /^\+\d{8,15}$/.test(s) ? s : null; };
async function sendSms(to, body) {
  const payload = { recipients: [to], message: body.slice(0, 600) };
  if (TEXTBEE.deviceId) payload.deviceId = TEXTBEE.deviceId;
  if (TEXTBEE.simSlotIndex !== null) payload.simSlotIndex = TEXTBEE.simSlotIndex;
  const r = await fetch("https://api.textbee.dev/api/v1/gateway/send-sms", {
    method: "POST",
    body: JSON.stringify(payload),
    headers: { "x-api-key": TEXTBEE.apiKey, "Content-Type": "application/json" },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || j.message || `HTTP ${r.status}`);
  if (j.data?.success === false) throw new Error(j.data.message || "TextBee rejected the message.");
}
/* Convert a wall-clock date+time in an IANA timezone to epoch ms. */
function zonedMs(date, time, tz) {
  const [y, mo, d] = date.split("-").map(Number), [h, mi] = time.split(":").map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
    const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
    return guess - (asUtc - guess);
  } catch (_) { return guess; }
}
const fmtTime = (t) => { const [h, m] = t.split(":").map(Number); return (h % 12 || 12) + ":" + String(m).padStart(2, "0") + (h < 12 ? " AM" : " PM"); };
let smsBusy = false;
async function smsTick() {
  if (!SMS_ON || smsBusy) return;
  smsBusy = true;
  try {
    const now = Date.now();
    q.smsPurge.run(now - 30 * 864e5);
    for (const row of await q.allData.all()) {
      let data; try { data = JSON.parse(row.json); } catch (_) { continue; }
      const S = data.set || {}, to = normPhone(S.phone);
      if (!S.sms || !to) continue;
      const lead = Number.isFinite(S.smsLead) ? S.smsLead : (Number.isFinite(S.lead) ? S.lead : 10), tz = S.tz || E.DEFAULT_TZ || "UTC";
      for (const t of data.tasks) {
        if (!t || t.status === "done" || !/^\d{4}-\d{2}-\d{2}$/.test(t.date) || !/^\d{2}:\d{2}$/.test(t.time || "")) continue;
        const start = zonedMs(t.date, t.time, tz);
        if (now < start - lead * 6e4 || now > start + 10 * 6e4) continue;
        const slot = `${t.date}T${t.time}/${lead}`;
        if (await q.smsSent.get(row.user_id, String(t.id), slot)) continue;
        if ((await q.smsCount.get(row.user_id, now - 864e5)).n >= SMS_DAILY_CAP) break;
        try {
          await sendSms(to, `Studex reminder: ${t.title} ${now < start ? "starts at" : "was scheduled for"} ${fmtTime(t.time)}${t.project ? " (" + t.project + ")" : ""}.`);
          await q.smsAdd.run(row.user_id, String(t.id), slot, now);
        } catch (e) { console.error("SMS failed:", e.message); }
      }
    }
  } finally { smsBusy = false; }
}

/* ---------- server ---------- */
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    if (url.pathname.startsWith("/api/")) {
      Object.entries(SEC).forEach(([k, v]) => k !== "Content-Security-Policy" && res.setHeader(k, v));
      return await api(req, res, url.pathname.slice(4));
    }
    if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); return res.end(); }
    serveStatic(req, res, url.pathname);
  } catch (e) {
    if (e && e.status) return send(res, e.status, { error: e.error });
    console.error(e);
    if (!res.headersSent) send(res, 500, { error: "Server error." });
  }
});

/* ---------- admin command and startup ---------- */
if (process.argv[2] === "reset-password") {
  (async () => {
    const [email, pw] = [String(process.argv[3] || "").toLowerCase(), String(process.argv[4] || "")];
    const u = await q.userByEmail.get(email);
    if (!u) { console.error("No account with that email."); process.exit(1); }
    if (pw.length < 8 || pw.length > 200) { console.error("Password must be 8 to 200 characters."); process.exit(1); }
    const { salt, hash } = await hashPw(pw);
    await q.setPw.run(salt, hash, u.id);
    await q.delAllSess.run(u.id);
    console.log("Password reset. All sessions were signed out.");
    process.exit(0);
  })().catch((e) => { console.error(e); process.exit(1); });
} else if (require.main === module) {
  server.listen(PORT, () => {
    console.log("Studex running at http://localhost:" + PORT + " (SMS reminders: " + (SMS_ON ? "on" : "off") + ")");
    if (SMS_ON) {
      smsTick().catch((e) => console.error(e));
      setInterval(() => smsTick().catch((e) => console.error(e)), 60000).unref();
    }
  });
}
module.exports = { server, zonedMs, normPhone };
