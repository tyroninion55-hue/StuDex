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
const TWILIO = { sid: E.TWILIO_ACCOUNT_SID, token: E.TWILIO_AUTH_TOKEN, from: E.TWILIO_FROM, svc: E.TWILIO_MESSAGING_SERVICE_SID };
const SMS_ON = !!(TWILIO.sid && TWILIO.token && (TWILIO.from || TWILIO.svc));
const SMS_DAILY_CAP = +E.SMS_DAILY_CAP || 10;

/* ---------- database ---------- */
const db = new DatabaseSync(DB_FILE);
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  pw_salt TEXT NOT NULL, pw_hash TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS data(
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  json TEXT NOT NULL, version INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sms_sent(
  user_id INTEGER NOT NULL, task_id TEXT NOT NULL, slot TEXT NOT NULL, sent_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, task_id, slot));
`);
const q = {
  userByEmail: db.prepare("SELECT * FROM users WHERE email = ?"),
  userById: db.prepare("SELECT id, email, name FROM users WHERE id = ?"),
  addUser: db.prepare("INSERT INTO users(email,name,pw_salt,pw_hash,created_at) VALUES(?,?,?,?,?)"),
  setPw: db.prepare("UPDATE users SET pw_salt = ?, pw_hash = ? WHERE id = ?"),
  delUser: db.prepare("DELETE FROM users WHERE id = ?"),
  addSess: db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)"),
  sess: db.prepare("SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?"),
  delSess: db.prepare("DELETE FROM sessions WHERE token_hash = ?"),
  delUserSess: db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?"),
  delAllSess: db.prepare("DELETE FROM sessions WHERE user_id = ?"),
  purgeSess: db.prepare("DELETE FROM sessions WHERE expires_at <= ?"),
  getData: db.prepare("SELECT json, version FROM data WHERE user_id = ?"),
  addData: db.prepare("INSERT INTO data(user_id,json,version,updated_at) VALUES(?,?,?,?)"),
  setData: db.prepare("UPDATE data SET json = ?, version = ?, updated_at = ? WHERE user_id = ?"),
  allData: db.prepare("SELECT user_id, json FROM data"),
  smsSent: db.prepare("SELECT 1 FROM sms_sent WHERE user_id = ? AND task_id = ? AND slot = ?"),
  smsAdd: db.prepare("INSERT OR IGNORE INTO sms_sent(user_id,task_id,slot,sent_at) VALUES(?,?,?,?)"),
  smsCount: db.prepare("SELECT COUNT(*) AS n FROM sms_sent WHERE user_id = ? AND sent_at > ?"),
  smsPurge: db.prepare("DELETE FROM sms_sent WHERE sent_at < ?"),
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
function newSession(userId) {
  const token = crypto.randomBytes(32).toString("base64url");
  q.addSess.run(sha(token), userId, Date.now() + SESSION_DAYS * 864e5);
  return token;
}
const parseCookies = (h) => Object.fromEntries((h || "").split(";").map((c) => c.trim().split("=")).filter((p) => p[0]).map(([k, ...v]) => [k, v.join("=")]));
function cookie(req, token, maxAge) {
  const secure = PROD || req.headers["x-forwarded-proto"] === "https";
  return `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}
function authed(req) {
  const t = parseCookies(req.headers.cookie).sid;
  if (!t) return null;
  const s = q.sess.get(sha(t), Date.now());
  return s ? { user: q.userById.get(s.user_id), tokenHash: sha(t) } : null;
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
    const persistent = DB_FILE.startsWith("/var/data/") || DB_FILE.startsWith("/data/");
    return send(res, 200, { ok: true, sms: SMS_ON, database: DB_FILE, persistent });
  }

  if (route === "/signup" && method === "POST") {
    if (limited("signup:" + ip(req), 10, 36e5)) return send(res, 429, { error: "Too many sign-ups from this network. Try again later." });
    const b = await readJson(req);
    const email = String(b.email || "").trim().toLowerCase(), pw = String(b.password || "");
    if (!EMAIL_RE.test(email) || email.length > 254) return send(res, 400, { error: "Enter a valid email address." });
    if (pw.length < 8 || pw.length > 200) return send(res, 400, { error: "Use at least 8 characters for your password." });
    if (q.userByEmail.get(email)) return send(res, 409, { error: "An account with this email already exists." });
    const { salt, hash } = await hashPw(pw);
    const name = cleanName(b.name, email);
    const id = Number(q.addUser.run(email, name, salt, hash, Date.now()).lastInsertRowid);
    const token = newSession(id);
    return send(res, 201, { user: { email, name }, data: null, version: 0 }, { "Set-Cookie": cookie(req, token, SESSION_DAYS * 86400) });
  }

  if (route === "/login" && method === "POST") {
    const b = await readJson(req);
    const email = String(b.email || "").trim().toLowerCase(), pw = String(b.password || "");
    const key = "login:" + ip(req) + ":" + email;
    if (limited(key + ":lock", 8, 15 * 6e4)) return send(res, 429, { error: "Too many attempts. Wait 15 minutes and try again." });
    const u = q.userByEmail.get(email);
    const ok = await checkPw(pw.slice(0, 200), u ? u.pw_salt : DUMMY.salt, u ? u.pw_hash : DUMMY.hash);
    if (!u || !ok) return send(res, 401, { error: "Email or password is incorrect." });
    clearHits(key + ":lock");
    q.purgeSess.run(Date.now());
    const token = newSession(u.id), d = q.getData.get(u.id);
    return send(res, 200, { user: { email: u.email, name: u.name }, data: d ? JSON.parse(d.json) : null, version: d ? d.version : 0 }, { "Set-Cookie": cookie(req, token, SESSION_DAYS * 86400) });
  }

  const a = authed(req);
  if (!a) return send(res, 401, { error: "Not signed in." }, { "Set-Cookie": cookie(req, "", 0) });
  const { user } = a;

  if (route === "/logout" && method === "POST") {
    q.delSess.run(a.tokenHash);
    return send(res, 200, { ok: true }, { "Set-Cookie": cookie(req, "", 0) });
  }
  if (route === "/me" && method === "GET") {
    const d = q.getData.get(user.id);
    return send(res, 200, { user: { email: user.email, name: user.name }, data: d ? JSON.parse(d.json) : null, version: d ? d.version : 0 });
  }
  if (route === "/data" && method === "GET") {
    const d = q.getData.get(user.id);
    return send(res, 200, { data: d ? JSON.parse(d.json) : null, version: d ? d.version : 0 });
  }
  if (route === "/data" && method === "PUT") {
    const b = await readJson(req);
    if (!validData(b.data)) return send(res, 400, { error: "Invalid data." });
    const cur = q.getData.get(user.id), curV = cur ? cur.version : 0;
    if (Number.isInteger(b.version) && b.version !== curV && cur) return send(res, 409, { error: "Out of date.", data: JSON.parse(cur.json), version: curV });
    const json = JSON.stringify(b.data);
    if (json.length > MAX_BODY) return send(res, 413, { error: "Too much data." });
    if (cur) q.setData.run(json, curV + 1, Date.now(), user.id); else q.addData.run(user.id, json, 1, Date.now());
    return send(res, 200, { version: curV + 1 });
  }
  if (route === "/password" && method === "POST") {
    if (limited("pw:" + user.id, 5, 15 * 6e4)) return send(res, 429, { error: "Too many attempts. Try again later." });
    const b = await readJson(req), u = q.userByEmail.get(user.email), next = String(b.next || "");
    if (!(await checkPw(String(b.current || ""), u.pw_salt, u.pw_hash))) return send(res, 401, { error: "Current password is incorrect." });
    if (next.length < 8 || next.length > 200) return send(res, 400, { error: "Use at least 8 characters for your new password." });
    const { salt, hash } = await hashPw(next);
    q.setPw.run(salt, hash, user.id); q.delUserSess.run(user.id, a.tokenHash);
    return send(res, 200, { ok: true });
  }
  if (route === "/account" && method === "DELETE") {
    const b = await readJson(req), u = q.userByEmail.get(user.email);
    if (!(await checkPw(String(b.password || ""), u.pw_salt, u.pw_hash))) return send(res, 401, { error: "Password is incorrect." });
    q.delUser.run(user.id);
    return send(res, 200, { ok: true }, { "Set-Cookie": cookie(req, "", 0) });
  }
  if (route === "/sms/test" && method === "POST") {
    if (!SMS_ON) return send(res, 501, { error: "SMS isn’t set up on this server yet." });
    if (limited("smstest:" + user.id, 3, 36e5)) return send(res, 429, { error: "Test limit reached. Try again in an hour." });
    const d = q.getData.get(user.id), set = d ? JSON.parse(d.json).set || {} : {};
    const to = normPhone(set.phone);
    if (!to) return send(res, 400, { error: "Save a phone number in international format (like +639171234567) first." });
    try { await sendSms(to, "Studex: SMS reminders are working."); return send(res, 200, { ok: true }); }
    catch (e) { return send(res, 502, { error: "The SMS provider rejected the message: " + e.message }); }
  }
  return send(res, 404, { error: "Not found." });
}

/* ---------- SMS reminders (optional; needs Twilio settings in .env) ---------- */
const normPhone = (p) => { const s = String(p || "").replace(/[^\d+]/g, ""); return /^\+\d{8,15}$/.test(s) ? s : null; };
async function sendSms(to, body) {
  const form = new URLSearchParams({ To: to, Body: body.slice(0, 600) });
  if (TWILIO.svc) form.set("MessagingServiceSid", TWILIO.svc); else form.set("From", TWILIO.from);
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TWILIO.sid}/Messages.json`, {
    method: "POST", body: form,
    headers: { Authorization: "Basic " + Buffer.from(`${TWILIO.sid}:${TWILIO.token}`).toString("base64") },
  });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.message || "HTTP " + r.status); }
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
    for (const row of q.allData.all()) {
      let data; try { data = JSON.parse(row.json); } catch (_) { continue; }
      const S = data.set || {}, to = normPhone(S.phone);
      if (!S.sms || !to) continue;
      const lead = Number.isFinite(S.lead) ? S.lead : 10, tz = S.tz || E.DEFAULT_TZ || "UTC";
      for (const t of data.tasks) {
        if (!t || t.status === "done" || !/^\d{4}-\d{2}-\d{2}$/.test(t.date) || !/^\d{2}:\d{2}$/.test(t.time || "")) continue;
        const start = zonedMs(t.date, t.time, tz);
        if (now < start - lead * 6e4 || now > start + 10 * 6e4) continue;
        const slot = `${t.date}T${t.time}/${lead}`;
        if (q.smsSent.get(row.user_id, String(t.id), slot)) continue;
        if (q.smsCount.get(row.user_id, now - 864e5).n >= SMS_DAILY_CAP) break;
        try {
          await sendSms(to, `Studex reminder: ${t.title} ${now < start ? "starts at" : "was scheduled for"} ${fmtTime(t.time)}${t.project ? " (" + t.project + ")" : ""}.`);
          q.smsAdd.run(row.user_id, String(t.id), slot, now);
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

/* ---------- admin command: node server.js reset-password you@example.com NewPassword123 ---------- */
if (process.argv[2] === "reset-password") {
  const [email, pw] = [String(process.argv[3] || "").toLowerCase(), String(process.argv[4] || "")];
  const u = q.userByEmail.get(email);
  if (!u) { console.error("No account with that email."); process.exit(1); }
  if (pw.length < 8) { console.error("Password must be at least 8 characters."); process.exit(1); }
  hashPw(pw).then(({ salt, hash }) => {
    q.setPw.run(salt, hash, u.id);
    q.delAllSess.run(u.id);
    console.log("Password reset. All sessions for", email, "were signed out.");
    process.exit(0);
  });
} else if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`Studex running at http://localhost:${PORT}  (SMS reminders: ${SMS_ON ? "on" : "off"})`);
    if (SMS_ON) setInterval(() => smsTick().catch((e) => console.error(e)), 60000).unref();
  });
}
module.exports = { server, zonedMs, normPhone };
