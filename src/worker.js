// 好马 Howmatch 后端 · Cloudflare Workers + D1
// 网页（public/index.html）原本是 claude.ai 上的应用，靠 Claude 提供登录、数据库和 AI。
// 这里用自己的接口把这三样换掉：public/shim.js 在浏览器里模拟 claude.use("db"/"user"/"sample")，
// 背后调用本文件的 /api/*，所以应用代码基本不用改。
// 登录和密码加密照搬宠易（Petvenient）的做法。

import Anthropic from "@anthropic-ai/sdk";
import { SEED } from "./seed.js";

let E; // 当前请求的环境（绑定和变量）

/* ---------- 数据库 ---------- */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, phone TEXT UNIQUE NOT NULL, pass TEXT NOT NULL, created_at TEXT NOT NULL, last_seen TEXT)`,
  `CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS docs (path TEXT PRIMARY KEY, coll TEXT NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS docs_coll ON docs(coll)`,
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ai_usage (user_id TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (user_id, day))`,
  `CREATE TABLE IF NOT EXISTS login_fails (ip TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS invites (code TEXT PRIMARY KEY, from_id TEXT NOT NULL, ct TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL, used_by TEXT, used_at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS invites_from ON invites(from_id, ct)`,
];
let schemaReady = null;
function ensureSchema() {
  if (!schemaReady) schemaReady = (async () => {
    await E.DB.batch(SCHEMA.map(s => E.DB.prepare(s)));
    for (const [path, data] of Object.entries(SEED))
      await run("INSERT OR IGNORE INTO docs (path, coll, data, updated_at) VALUES (?, ?, ?, ?)", path, path.split("/")[0], JSON.stringify(data), Date.now());
  })().catch(e => { schemaReady = null; throw e; });
  return schemaReady;
}
const stmt = (sql, a) => E.DB.prepare(sql).bind(...a);
const one = (sql, ...a) => stmt(sql, a).first();
const all = async (sql, ...a) => (await stmt(sql, a).all()).results;
const run = async (sql, ...a) => (await stmt(sql, a).run()).meta;
const now = () => new Date().toISOString();
const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10); // 北京时间

/* ---------- 通用 ---------- */
function httpErr(status, message, code) { const e = new Error(message); e.status = status; e.code = code || ""; return e; }
function send(status, obj) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}
const clientIp = req => req.headers.get("cf-connecting-ip") || "unknown";
const randHex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, "0")).join("");
const hexBytes = h => new Uint8Array(h.match(/../g).map(x => parseInt(x, 16)));
async function readBody(req, limit) {
  const buf = await req.arrayBuffer();
  if (buf.byteLength > limit) throw httpErr(413, "内容太大");
  try { return JSON.parse(new TextDecoder().decode(buf) || "{}"); } catch { throw httpErr(400, "请求格式错误"); }
}
const list = v => String(v || "").split(",").map(s => s.trim()).filter(Boolean);

/* ---------- 账号（照搬宠易：手机号 + 密码，PBKDF2） ---------- */
const PBKDF2_ITER = 20000;
async function pbkdf2(pw, salt, iter) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, key, 256));
}
async function hashPass(pw) {
  const salt = randHex(16);
  const h = await pbkdf2(pw, hexBytes(salt), PBKDF2_ITER);
  return `pbkdf2$${PBKDF2_ITER}$${salt}$${[...h].map(b => b.toString(16).padStart(2, "0")).join("")}`;
}
async function checkPass(pw, stored) {
  const p = String(stored).split("$");
  if (p[0] !== "pbkdf2" || p.length !== 4) return false;
  const h = await pbkdf2(pw, hexBytes(p[2]), +p[1]), want = hexBytes(p[3]);
  if (h.length !== want.length) return false;
  let d = 0; for (let i = 0; i < h.length; i++) d |= h[i] ^ want[i];
  return d === 0;
}
function normPhone(v) {
  const phone = String(v || "").replace(/[\s-]+/g, "").replace(/^(\+?86)(?=1\d{10}$)/, "");
  if (!/^1[3-9]\d{9}$/.test(phone)) throw httpErr(400, "请输入正确的 11 位手机号");
  return phone;
}
// 账号可以是大陆手机号，也可以是邮箱（海外用户和管理员常用邮箱）
function normEmail(v) {
  const e = String(v || "").trim().toLowerCase();
  if (e.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw httpErr(400, "请输入正确的邮箱");
  return e;
}
const normId = v => String(v || "").includes("@") ? normEmail(v) : normPhone(v);
function validCreds(b) {
  const phone = normId(b.phone), password = String(b.password || "");
  if (password.length < 6 || password.length > 64) throw httpErr(400, "密码至少 6 位");
  return { phone, password };
}
// 其他管理员（可选）：ADMIN_EMAILS（邮箱）和 / 或 ADMIN_PHONES（手机号），多个用逗号（中英文都行）或分号分隔
const adminPhones = () => String((E.ADMIN_EMAILS || "") + "," + (E.ADMIN_PHONES || "")).split(/[,，;；、\n]+/).map(p => p.trim()).filter(Boolean)
  .map(p => p.includes("@") ? p.toLowerCase() : p.replace(/[^\d]/g, "").replace(/^86(?=1\d{10}$)/, ""));
// 第一个注册的账号自动是管理员（和 claude.ai 版里“页面所有者就是管理员”一样），不用额外设置
let ownerId = null;
const loadOwner = async () => { if (!ownerId) ownerId = ((await one("SELECT id FROM users ORDER BY created_at, rowid LIMIT 1")) || {}).id || null; return ownerId; };
const isAdmin = u => !!u && (u.id === ownerId || adminPhones().includes(u.phone));
async function newSession(user) {
  await loadOwner();
  const token = randHex(24);
  await run("INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)", token, user.id, now());
  return { token, user: { id: user.id, admin: isAdmin(user) } };
}
async function guardLogin(req) {
  const f = await one("SELECT n, until FROM login_fails WHERE ip = ?", clientIp(req));
  if (f && f.until > Date.now() && f.n >= 10) throw httpErr(429, "尝试次数太多，请 15 分钟后再试");
}
async function loginFailed(req) {
  const t = Date.now();
  await run(`INSERT INTO login_fails (ip, n, until) VALUES (?, 1, ?)
    ON CONFLICT(ip) DO UPDATE SET n = CASE WHEN until < ? THEN 1 ELSE n + 1 END, until = CASE WHEN until < ? THEN excluded.until ELSE until END`,
    clientIp(req), t + 15 * 60e3, t, t);
}
async function register(req, b) {
  await guardLogin(req);
  const { phone, password } = validCreds(b);
  const codes = list(E.INVITE_CODES).map(s => s.toUpperCase());
  if (codes.length && !codes.includes(String(b.invite || "").trim().toUpperCase()) && !adminPhones().includes(phone)) {
    await loginFailed(req);
    throw httpErr(403, "邀请码不对");
  }
  if (await one("SELECT 1 x FROM users WHERE phone = ?", phone)) throw httpErr(409, "这个账号已经注册过，请直接登录");
  const user = { id: "u" + randHex(8), phone };
  await run("INSERT INTO users (id, phone, pass, created_at, last_seen) VALUES (?, ?, ?, ?, ?)", user.id, phone, await hashPass(password), now(), now());
  return newSession(user);
}
async function login(req, b) {
  await guardLogin(req);
  const { phone, password } = validCreds(b);
  const user = await one("SELECT * FROM users WHERE phone = ?", phone);
  if (!user || !(await checkPass(password, user.pass))) { await loginFailed(req); throw httpErr(401, "账号或密码不对"); }
  await run("UPDATE users SET last_seen = ? WHERE id = ?", now(), user.id);
  return newSession(user);
}
async function optAuth(req) {
  const m = String(req.headers.get("authorization") || "").match(/^Bearer\s+(\S+)$/);
  if (!m) return null;
  const user = await one("SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?", m[1]);
  if (!user) throw httpErr(401, "登录已过期，请重新登录", "unauthenticated");
  user.token = m[1];
  return user;
}
async function auth(req) {
  const u = await optAuth(req);
  if (!u) throw httpErr(401, "请先登录", "unauthenticated");
  if (!u.last_seen || u.last_seen < new Date(Date.now() - 3600e3).toISOString()) await run("UPDATE users SET last_seen = ? WHERE id = ?", now(), u.id);
  return u;
}

/* ---------- 文档数据库：和 claude.ai 版的规则一一对应 ----------
   view = 所有登录用户可读；owner/admin = 只有管理员；interact = 登录用户可写（{self} 表示文档名等于自己的 id）。
   data/users/<自己的 id>/... 是每个人的私密空间，只有本人能读写，管理员也看不到。 */
const RULES = {
  profiles: { read: "view", write: "owner", self: { write: "interact" } },
  likes: { read: "view", write: "owner", self: { write: "interact" } },
  errors: { read: "admin", write: "owner", self: { read: "interact", write: "interact" } },
  site: { read: "view", write: "owner" },
  ratings: { read: "admin", write: "owner", self: { read: "interact", write: "interact" } },
  orders: { read: "admin", write: "admin", self: { read: "interact", write: "interact" } },
  paid: { read: "admin", write: "admin", self: { read: "interact" } },
  replies: { read: "admin", write: "admin", self: { read: "interact" } },
  reports: { read: "admin", write: "admin", self: { read: "interact", write: "interact" } },
};
const SEG = /^[A-Za-z0-9_.\-]{1,80}$/;
function parsePath(path) {
  const s = String(path || "").split("/");
  if (!s.every(x => SEG.test(x))) throw httpErr(400, "路径不合法", "invalid-argument");
  if (s[0] === "data") {
    if (s.length < 4 || s[1] !== "users") throw httpErr(400, "路径不合法", "invalid-argument");
    return { priv: s[2], coll: s.slice(0, -1).join("/"), id: s[s.length - 1] };
  }
  if (s.length !== 2) throw httpErr(400, "路径不合法", "invalid-argument");
  return { coll: s[0], id: s[1] };
}
function allowed(user, p, op) {
  if (p.priv) return p.priv === user.id;
  const R = RULES[p.coll], adm = isAdmin(user);
  if (!R) return adm;
  const lvl = R[op], self = R.self && R.self[op] && p.id === user.id;
  if (self && R.self[op] === "interact") return true;
  if (lvl === "view") return true;
  if (lvl === "interact") return true;
  return adm;
}
async function bumpRev() {
  await run("INSERT INTO meta (k, v) VALUES ('rev', 1) ON CONFLICT(k) DO UPDATE SET v = v + 1");
}
const getRev = async () => ((await one("SELECT v FROM meta WHERE k = 'rev'")) || { v: 0 }).v;
const deny = () => httpErr(403, "没有权限", "permission-denied");

async function dbOp(user, o) {
  if (o.op === "list") {
    const coll = String(o.coll || "");
    if (!RULES[coll] && !isAdmin(user)) throw deny();
    const R = RULES[coll] || {};
    if (allowed(user, { coll, id: "" }, "read")) {
      const rows = await all("SELECT path, data FROM docs WHERE coll = ?", coll);
      return { docs: rows.map(r => ({ id: r.path.slice(coll.length + 1), data: JSON.parse(r.data) })) };
    }
    if (R.self && R.self.read === "interact") {
      const r = await one("SELECT data FROM docs WHERE path = ?", coll + "/" + user.id);
      return { docs: r ? [{ id: user.id, data: JSON.parse(r.data) }] : [] };
    }
    throw deny();
  }
  const p = parsePath(o.path), path = String(o.path);
  if (o.op === "get") {
    if (!allowed(user, p, "read")) throw deny();
    const r = await one("SELECT data FROM docs WHERE path = ?", path);
    return { exists: !!r, data: r ? JSON.parse(r.data) : null };
  }
  if (!allowed(user, p, "write")) throw deny();
  if (o.op === "delete") {
    await run("DELETE FROM docs WHERE path = ?", path);
  } else if (o.op === "set" || o.op === "update") {
    if (!o.data || typeof o.data !== "object" || Array.isArray(o.data)) throw httpErr(400, "数据格式不对", "invalid-argument");
    let data = o.data;
    if (o.op === "update") {
      const r = await one("SELECT data FROM docs WHERE path = ?", path);
      if (!r) throw httpErr(404, "文档不存在", "not-found");
      data = { ...JSON.parse(r.data), ...o.data };
    }
    const txt = JSON.stringify(data);
    if (txt.length > 500e3) throw httpErr(413, "数据太大", "resource-exhausted");
    await run(`INSERT INTO docs (path, coll, data, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(path) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`, path, p.coll, txt, Date.now());
  } else throw httpErr(400, "未知操作", "invalid-argument");
  await bumpRev();
  return { ok: true };
}
async function dbBatch(user, b) {
  const ops = Array.isArray(b.ops) ? b.ops.slice(0, 60) : [];
  const out = [];
  for (const o of ops) {
    try { out.push(await dbOp(user, o)); } catch (e) { out.push({ error: { code: e.code || "internal", message: e.message } }); }
  }
  return { results: out, rev: await getRev() };
}

/* ---------- AI：Claude（Key 以 sk-ant- 开头），或 OpenAI 兼容接口（通义千问 / DeepSeek 等） ---------- */
const SYSTEM = "你是“好马”应用里的命理与星座娱乐解读助手。用简体中文回答，语气温和、具体，不做医疗、法律、投资建议，不说绝对化的预言。";
async function callAI(user, b) {
  const prompt = String(b.prompt || "").slice(0, 8000);
  if (!prompt) throw httpErr(400, "内容为空");
  const limit = +E.AI_DAILY_LIMIT || 20;
  if (!isAdmin(user)) {
    const used = ((await one("SELECT n FROM ai_usage WHERE user_id = ? AND day = ?", user.id, today())) || { n: 0 }).n;
    if (used >= limit) throw httpErr(429, `今天的 AI 次数（${limit} 次）用完了，明天再来`, "resource-exhausted");
  }
  await run(`INSERT INTO ai_usage (user_id, day, n) VALUES (?, ?, 1) ON CONFLICT(user_id, day) DO UPDATE SET n = n + 1`, user.id, today());
  if (String(E.MOCK) === "1") return { text: "（测试模式）这是一段示例解读：你们一个偏木一个偏火，木生火，相处时一方容易照顾另一方。本周可以约一次轻松的散步，说一句：“最近辛苦了，谢谢你。”" };
  const key = String(E.LLM_API_KEY || E.ANTHROPIC_API_KEY || "").trim().replace(/^["']|["']$/g, "").trim();
  if (!key) throw httpErr(500, "服务器还没有配置 LLM_API_KEY", "failed-precondition");
  if (key.startsWith("sk-ant-")) return callClaude(key, prompt, b.tier === "quick");
  const model = b.tier === "quick" ? (E.LLM_QUICK_MODEL || E.LLM_MODEL || "qwen-turbo") : (E.LLM_MODEL || "qwen-plus");
  const res = await fetch(String(E.LLM_BASE_URL || "https://dashscope.aliyuncs.com/compatible-mode/v1").replace(/\/+$/, "") + "/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({ model, messages: [{ role: "system", content: SYSTEM }, { role: "user", content: prompt }], temperature: 0.7 }),
    signal: AbortSignal.timeout(90e3),
  });
  const txt = await res.text();
  if (!res.ok) { console.error("llm_error", res.status, txt.slice(0, 500)); throw httpErr(502, "AI 服务暂时不可用，请稍后再试", "unavailable"); }
  try { return { text: String(JSON.parse(txt).choices[0].message.content || "") }; } catch { throw httpErr(502, "AI 返回格式异常", "unavailable"); }
}

let claudeClient = null, claudeKey = "";
async function callClaude(key, prompt, quick) {
  if (!claudeClient || claudeKey !== key) { claudeClient = new Anthropic({ apiKey: key, timeout: 90e3, maxRetries: 1 }); claudeKey = key; }
  let msg;
  try {
    msg = await claudeClient.beta.messages.create({
      model: E.CLAUDE_MODEL || "claude-opus-5-5",
      max_tokens: 16000,
      system: SYSTEM,
      messages: [{ role: "user", content: prompt }],
      output_config: { effort: quick ? "low" : (E.CLAUDE_EFFORT || "medium") },
      // 安全分类器拒答时，由服务端自动换一个模型重试
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) { console.error("claude_auth", e.status, e.message); throw httpErr(502, "AI 服务配置有误，请联系管理员", "unavailable"); }
    if (e instanceof Anthropic.RateLimitError) { console.error("claude_rate", e.message); throw httpErr(503, "现在用的人有点多，请稍后再试", "unavailable"); }
    if (e instanceof Anthropic.APIError) { console.error("claude_error", e.status, e.message); throw httpErr(502, "AI 服务暂时不可用，请稍后再试", "unavailable"); }
    throw e;
  }
  if (msg.stop_reason === "refusal") throw httpErr(422, "这个内容 AI 暂时无法解读，换个说法试试", "failed-precondition");
  return { text: msg.content.filter(x => x.type === "text").map(x => x.text).join("") };
}


/* ---------- 今日人物：每天北京时间早上 7 点用 Claude + 网络搜索自动更新 ---------- */
const aiKey = () => String(E.LLM_API_KEY || E.ANTHROPIC_API_KEY || "").trim().replace(/^["']|["']$/g, "").trim();
const okDate = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ""); if (!m) return false; const t = new Date(d + "T00:00:00Z"); return !isNaN(t) && t.toISOString().slice(0, 10) === d && +m[1] >= 1900 && t < new Date(); };
const clip = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
async function refreshNews(force) {
  const day = today();
  const r = await one("SELECT data FROM docs WHERE path = 'site/news'");
  const doc = r ? JSON.parse(r.data) : { items: [] }, items = Array.isArray(doc.items) ? doc.items : [];
  if (!force && items.some(x => x.auto && x.day === day)) return { skipped: "今天已经更新过了", added: 0 };
  let list;
  if (String(E.MOCK) === "1") list = [{ n: "测试人物", e: "", k: "演员", d: "1990-03-15", why: "测试模式生成的示例人物", ev: "这是测试模式下的事件介绍：某某在某活动上的表现引发网友热议，相关话题登上热搜。", src: "微博热搜" }];
  else {
    const key = aiKey();
    if (!key.startsWith("sk-ant-")) throw httpErr(400, "自动更新需要 Anthropic 的 Key（网络搜索功能）", "failed-precondition");
    if (!claudeClient || claudeKey !== key) { claudeClient = new Anthropic({ apiKey: key, timeout: 90e3, maxRetries: 1 }); claudeKey = key; }
    const recent = [...new Set(items.slice(0, 40).map(x => x.n))].join("、");
    const prompt = `今天是 ${day}（北京时间）。请用网络搜索查看最近三天中国大陆的网络热搜榜（微博热搜、百度热搜、抖音热榜、头条热榜等），从榜上找出热度最高、因为具体事件上榜的 5 位真实公众人物，比如演员、歌手、运动员、企业家、科学家、作家。
要求：
- 人物必须真的出现在最近三天的热搜榜上，并且能说清是什么事件让 TA 上了热搜。
- 不要选政治人物、灾难或刑事案件当事人、未成年人、普通素人，也不要以负面丑闻为主的人。
- 尽量换新面孔，不要重复这些最近已经上过的人：${recent || "（无）"}。
- 每个人必须查到准确的公历出生日期（年-月-日），查不到或有争议就换一个人。
- why：热搜标题式的一句话，25 字以内。
- ev：把这个热搜事件简单介绍一下，发生了什么、为什么引起讨论，客观中性，60 到 120 字。
- src：上的是哪个榜，例如“微博热搜”。
只输出一个 JSON 数组，不要任何其他文字或 Markdown：
[{"n":"中文常用名","e":"英文名或原名，没有就空","k":"身份，10 字以内","d":"YYYY-MM-DD","why":"热搜一句话","ev":"事件介绍","src":"微博热搜"}]`;
    const messages = [{ role: "user", content: prompt }];
    let msg;
    for (let i = 0; i < 5; i++) {
      msg = await claudeClient.beta.messages.create({
        model: E.CLAUDE_MODEL || "claude-opus-5-5", max_tokens: 16000, system: SYSTEM, messages,
        tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 8 }],
        output_config: { effort: "medium" },
        betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      }, { timeout: 300e3 });
      if (msg.stop_reason !== "pause_turn") break;
      messages.push({ role: "assistant", content: msg.content });
    }
    if (msg.stop_reason === "refusal") throw httpErr(422, "AI 这次没有给出结果，稍后再试", "failed-precondition");
    const text = msg.content.filter(x => x.type === "text").map(x => x.text).join("");
    const a = text.indexOf("["), b = text.lastIndexOf("]");
    try { list = JSON.parse(text.slice(a, b + 1)); } catch { console.error("news_parse", text.slice(0, 500)); throw httpErr(502, "AI 返回格式异常，稍后再试", "unavailable"); }
  }
  const seen = new Set(items.filter(x => x.day === day).map(x => x.n)), now = Date.now(), add = [];
  for (const o of Array.isArray(list) ? list : []) {
    const n = clip(o && o.n, 30), d = clip(o && o.d, 10);
    if (!n || !okDate(d) || seen.has(n)) continue;
    seen.add(n);
    add.push({ id: "a" + day.replace(/-/g, "") + Math.random().toString(36).slice(2, 7), n, e: clip(o.e, 40), k: clip(o.k, 20), d, why: clip(o.why, 80), ev: clip(o.ev, 200), src: clip(o.src, 12), look: "", day, st: "on", auto: 1, t: now - add.length });
    if (add.length >= 6) break;
  }
  if (!add.length) return { skipped: "这次没找到合适的人物", added: 0 };
  const data = { ...doc, items: [...add, ...items].slice(0, 80), t: now };
  await run(`INSERT INTO docs (path, coll, data, updated_at) VALUES ('site/news', 'site', ?, ?)
    ON CONFLICT(path) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`, JSON.stringify(data), now);
  await bumpRev();
  return { added: add.length, names: add.map(x => x.n) };
}


/* ---------- 邀请对方来合盘 ----------
   用户在“家人亲友”里记了某人，可以生成一个专属链接 howmatch.com/?i=<code>。
   没登录的人打开链接能看到预览（谁邀请、合拍度几分）；注册或登录后自动接受：
   - 邀请人那边：这位家人亲友标记为“已加入好马”（u = 对方账号）；
   - 被邀请人那边：在 TA 的家人亲友里自动加上邀请人（只带八字和星座，不带生日），点开就是完整合盘。
   预览接口不返回任何生日或八字。 */
const getDoc = async path => { const r = await one("SELECT data FROM docs WHERE path = ?", path); return r ? JSON.parse(r.data) : null; };
const putDoc = (path, data) => run(`INSERT INTO docs (path, coll, data, updated_at) VALUES (?, ?, ?, ?)
  ON CONFLICT(path) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`, path, path.split("/").slice(0, -1).join("/"), JSON.stringify(data), Date.now());
const relOfUser = id => `data/users/${id}/rel`;
const INV_ABC = "23456789abcdefghjkmnpqrstuvwxyz";
const invCode = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => INV_ABC[b % INV_ABC.length]).join("");
const okCode = c => /^[a-z0-9]{6,12}$/.test(String(c || ""));
// 对方眼里，邀请人是 TA 的什么人（反过来的称呼）
const REV_RL = { "母亲": "子女", "父亲": "子女", "配偶（已婚）": "配偶（已婚）", "兄弟姐妹": "兄弟姐妹", "祖父母/外祖父母": "其他亲属", "其他亲属": "其他亲属", "恋人（恋爱中）": "恋人（恋爱中）", "相亲/暧昧对象": "相亲/暧昧对象", "朋友": "朋友", "同事": "同事", "上司": "下属", "下属": "上司", "合作伙伴": "合作伙伴", "导师": "学员", "学员": "导师", "其他": "其他" };
async function myChart(id) {
  const self = await getDoc(`data/users/${id}/self`), prof = await getDoc(`profiles/${id}`);
  const src = self && Array.isArray(self.P) ? self : prof && Array.isArray(prof.P) ? prof : null;
  return { P: src ? src.P : null, z: src && src.z != null ? src.z : null, nick: prof && prof.nick ? String(prof.nick) : "", g: prof ? prof.g : "" };
}
async function createInvite(user, b, origin) {
  const ct = String(b.ct || "");
  if (!SEG.test(ct)) throw httpErr(400, "参数不对", "invalid-argument");
  const rel = (await getDoc(relOfUser(user.id))) || {}, c = rel.ct && rel.ct[ct];
  if (!c) throw httpErr(404, "找不到这位家人亲友", "not-found");
  if (c.u) return { joined: true };
  const mine = await myChart(user.id);
  if (!mine.P) throw httpErr(400, "先输入你自己的出生日期，才能邀请对方来合盘", "failed-precondition");
  const nick = clip(b.nick, 20) || mine.nick;
  if (!nick) throw httpErr(400, "请填写对方怎么称呼你", "invalid-argument");
  const sc = Math.max(0, Math.min(100, Math.round(+b.sc || 0)));
  const data = { nick, name: clip(c.n, 20), rl: clip(c.rl, 20), cat: clip(c.cat || "其他", 10), sc, lab: clip(b.lab, 8), tags: (Array.isArray(b.tags) ? b.tags : []).slice(0, 4).map(t => clip(t, 8)).filter(Boolean) };
  const old = await one("SELECT code FROM invites WHERE from_id = ? AND ct = ? AND used_by IS NULL ORDER BY created_at DESC LIMIT 1", user.id, ct);
  let code = old && old.code;
  if (code) await run("UPDATE invites SET data = ? WHERE code = ?", JSON.stringify(data), code);
  else {
    const n = (await one("SELECT COUNT(*) n FROM invites WHERE from_id = ? AND created_at > ?", user.id, Date.now() - 864e5)).n;
    if (n >= 60) throw httpErr(429, "今天生成的邀请太多了，明天再来", "resource-exhausted");
    code = invCode();
    await run("INSERT INTO invites (code, from_id, ct, data, created_at) VALUES (?, ?, ?, ?, ?)", code, user.id, ct, JSON.stringify(data), Date.now());
  }
  return { code, url: origin + "/?i=" + code };
}
async function peekInvite(code) {
  if (!okCode(code)) throw httpErr(404, "邀请链接无效", "not-found");
  const r = await one("SELECT data, used_by FROM invites WHERE code = ?", code);
  if (!r) throw httpErr(404, "邀请链接无效或已失效", "not-found");
  const d = JSON.parse(r.data);
  return { nick: d.nick, name: d.name, sc: d.sc, lab: d.lab, tags: d.tags || [], used: !!r.used_by };
}
async function acceptInvite(user, code) {
  if (!okCode(code)) throw httpErr(404, "邀请链接无效", "not-found");
  const r = await one("SELECT * FROM invites WHERE code = ?", code);
  if (!r) throw httpErr(404, "邀请链接无效或已失效", "not-found");
  if (r.from_id === user.id) return { self: true };
  if (r.used_by && r.used_by !== user.id) throw httpErr(409, "这个邀请已经被别人接受了，请让对方重新发一个", "already-exists");
  const d = JSON.parse(r.data), cid = "i" + code;
  // 邀请人这边：标记这位家人亲友已加入
  const rA = (await getDoc(relOfUser(r.from_id))) || {};
  if (rA.ct && rA.ct[r.ct]) { rA.ct = { ...rA.ct, [r.ct]: { ...rA.ct[r.ct], u: user.id, ju: Date.now() } }; await putDoc(relOfUser(r.from_id), rA); }
  // 被邀请人这边：把邀请人加进家人亲友（只有八字、星座，没有生日）
  const inv = await myChart(r.from_id), rB = (await getDoc(relOfUser(user.id))) || {}, ctB = { ...(rB.ct || {}) };
  let id = Object.keys(ctB).find(k => ctB[k] && ctB[k].u === r.from_id);
  if (inv.P && (id || Object.keys(ctB).length < 60)) {
    id = id || cid;
    const rl = d.rl === "子女" ? (inv.g === "f" ? "母亲" : inv.g === "m" ? "父亲" : "其他亲属") : (REV_RL[d.rl] || "其他");
    ctB[id] = { ...(ctB[id] || {}), n: d.nick, rl: ctB[id] ? ctB[id].rl : rl, cat: ctB[id] ? ctB[id].cat : d.cat || "其他", nt: ctB[id] ? ctB[id].nt || "" : "通过邀请加入", P: inv.P, z: inv.z, u: r.from_id, t: ctB[id] ? ctB[id].t : Date.now() };
    await putDoc(relOfUser(user.id), { ...rB, ct: ctB });
  } else id = "";
  if (!r.used_by) await run("UPDATE invites SET used_by = ?, used_at = ? WHERE code = ?", user.id, Date.now(), code);
  await bumpRev();
  return { ok: true, cid: id, nick: d.nick, name: d.name };
}

/* ---------- 路由 ---------- */
async function api(req, url) {
  await ensureSchema();
  const p = url.pathname, m = req.method;
  if (p === "/api/health") return { ok: true, ai: !!E.LLM_API_KEY || String(E.MOCK) === "1" };
  if (p === "/api/version") return { v: verId(E) };
  if (p === "/api/register" && m === "POST") return register(req, await readBody(req, 4e3));
  if (p === "/api/login" && m === "POST") return login(req, await readBody(req, 4e3));
  if (p.startsWith("/api/invite/") && m === "GET") return peekInvite(p.slice(12));
  const user = await auth(req);
  await loadOwner();
  if (p === "/api/me") return { id: user.id, admin: isAdmin(user) };
  if (p === "/api/logout" && m === "POST") { await run("DELETE FROM sessions WHERE token = ?", user.token); return { ok: true }; }
  if (p === "/api/rev") return { rev: await getRev() };
  if (p === "/api/db" && m === "POST") return dbBatch(user, await readBody(req, 1e6));
  if (p === "/api/ai" && m === "POST") return callAI(user, await readBody(req, 20e3));
  if (p === "/api/invite" && m === "POST") return createInvite(user, await readBody(req, 4e3), url.origin);
  if (p === "/api/invite/accept" && m === "POST") return acceptInvite(user, String((await readBody(req, 1e3)).code || ""));
  if (p === "/api/news/refresh" && m === "POST") { if (!isAdmin(user)) throw deny(); return refreshNews(true); }
  throw httpErr(404, "接口不存在");
}

/* 首页：把本次部署的版本号写进 <meta name="hm-ver">，并且不让浏览器缓存旧页面。
   前端拿它和 /api/version 对比，不一样就显示“有新版本，点此刷新”。 */
function verId(env) { return (env.CF_VERSION_METADATA && env.CF_VERSION_METADATA.id) || "dev"; }
async function servePage(req, env) {
  const h = new Headers(req.headers);
  h.delete("If-None-Match"); h.delete("If-Modified-Since");
  const res = await env.ASSETS.fetch(new Request(req.url, { method: req.method, headers: h, redirect: "manual" }));
  if (!res.ok || !(res.headers.get("Content-Type") || "").includes("text/html")) return res;
  const out = new HTMLRewriter()
    .on("head", { element(e) { e.append(`<meta name="hm-ver" content="${verId(env).replace(/[^\w.-]/g, "")}">`, { html: true }); } })
    .transform(res);
  const r = new Response(out.body, out);
  r.headers.delete("ETag"); r.headers.delete("Last-Modified");
  r.headers.set("Cache-Control", "no-cache");
  return r;
}

export default {
  async fetch(req, env) {
    E = env;
    const url = new URL(req.url);
    if (url.hostname.startsWith("www.")) { url.hostname = url.hostname.slice(4); return Response.redirect(url.toString(), 301); }
    if (url.pathname.startsWith("/api/")) {
      try { return send(200, await api(req, url)); }
      catch (e) {
        if (!e.status) console.error(e);
        return send(e.status || 500, { error: e.status ? e.message : "服务器出错了，请稍后再试", code: e.code || "internal" });
      }
    }
    if (url.pathname === "/" || url.pathname === "/index.html") return servePage(req, env);
    return env.ASSETS.fetch(req);
  },
  async scheduled(event, env, ctx) {
    E = env;
    ctx.waitUntil(ensureSchema().then(() => refreshNews(false)).then(r => console.log("news", JSON.stringify(r)), e => console.error("news_cron", e.message)));
  },
};
