// 好马：在浏览器里模拟 claude.ai 提供的 claude.use("db" / "user" / "sample")，
// 背后调用本站自己的 /api/*。这样 claude.ai 版的应用代码（index.html）几乎不用改，
// 以后 claude.ai 版更新了，用 tools/import-artifact.mjs 重新导入即可。
(() => {
  const TK = "hm_token";
  const store = {
    get() { try { return localStorage.getItem(TK) || ""; } catch { return ""; } },
    set(v) { try { v ? localStorage.setItem(TK, v) : localStorage.removeItem(TK); } catch {} },
  };
  let token = store.get(), me = null;

  // 邀请链接 howmatch.com/?i=<code>：先记下邀请码，从地址栏去掉；登录或注册后自动接受
  const IK = "hm_inv";
  try {
    const u = new URL(location.href), c = (u.searchParams.get("i") || "").trim().toLowerCase();
    if (/^[a-z0-9]{6,12}$/.test(c)) localStorage.setItem(IK, c);
    if (u.searchParams.has("i")) { u.searchParams.delete("i"); history.replaceState(null, "", u.pathname + u.search + u.hash); }
  } catch {}
  const invCode = () => { try { return localStorage.getItem(IK) || ""; } catch { return ""; } };

  function fail(code, message) { const e = new Error(message || code); e.code = code; return e; }
  async function call(path, body) {
    const res = await fetch("/api/" + path, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let j = {};
    try { j = await res.json(); } catch {}
    if (res.status === 401 && token) { store.set(""); token = ""; location.reload(); }
    if (!res.ok) throw fail(j.code || "http-" + res.status, j.error || "网络出错了，请稍后再试");
    return j;
  }

  /* ---------- 登录 ---------- */
  const CSS = `#hm-login{position:fixed;inset:0;z-index:999;background:var(--bg,#eef3f1);display:flex;align-items:flex-start;justify-content:center;padding:48px 16px;overflow:auto;font:15px/1.6 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;color:var(--ink,#14211f)}
#hm-login form{width:100%;max-width:380px;background:var(--card,#fff);border-radius:20px;padding:22px 18px}
#hm-login h2{margin:0 0 4px;font-size:22px}#hm-login p{margin:0 0 14px;color:var(--mute,#667874);font-size:13px}
#hm-login .t{display:flex;background:var(--seg,#e1eae7);border-radius:12px;padding:3px;margin-bottom:12px}
#hm-login .t button{flex:1;border:0;background:none;border-radius:10px;padding:8px 0;font:inherit;color:var(--mute,#667874);cursor:pointer}
#hm-login .t button.on{background:var(--card,#fff);color:var(--ink,#14211f);font-weight:600;box-shadow:0 1px 3px #0002}
#hm-login label{display:block;font-size:13px;color:var(--mute,#667874);margin:10px 0 3px}
#hm-login input{width:100%;box-sizing:border-box;padding:12px;border:1.5px solid var(--line,#dbe5e2);border-radius:12px;background:var(--bg,#eef3f1);color:inherit;font:inherit}
#hm-login .go{width:100%;margin-top:16px;padding:13px;border:0;border-radius:14px;background:var(--acc,#1f6b63);color:#fff;font:inherit;font-weight:600;cursor:pointer}
#hm-login .er{color:#d1495b;min-height:22px;font-size:14px;text-align:center;margin-top:8px}
#hm-login .inv{background:linear-gradient(160deg,#1f6b63,#0f3d38);color:#fff;border-radius:16px;padding:16px;margin:0 0 14px;text-align:center}
#hm-login .inv p{color:#d6ebe7;margin:0;font-size:14px}#hm-login .inv b.s{display:block;font-size:56px;font-weight:300;line-height:1.1;margin:6px 0 0}
#hm-login .inv .l{color:#ffc53d;font-weight:700;font-size:17px}#hm-login .inv .tg{display:inline-block;background:#fff2;border-radius:999px;padding:1px 10px;margin:6px 3px 0;font-size:12px;color:#fff}
#hm-login .gx{display:block;width:100%;margin-top:6px;border:0;background:none;color:var(--acc,#1f6b63);font:inherit;font-size:14px;padding:8px;cursor:pointer}
#hm-login .inv .lk{margin-top:10px;font-size:13px;color:#ffe08a}`;
  let loginP = null;
  // 访客页（index.html 里的 window.hmGuest）：没登录过的新访客先免费合盘一次，保存或邀请时才回到这里注册
  const HK = "hm_had", hadLogin = () => { try { return !!localStorage.getItem(HK); } catch { return false; } };
  const markHad = () => { try { localStorage.setItem(HK, "1"); } catch {} };
  const canGuest = () => typeof window.hmGuest === "function" && !invCode();
  function showLogin(o) {
    o = o || {};
    return new Promise(resolve => {
      const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
      const box = document.createElement("div"); box.id = "hm-login";
      box.innerHTML = `<form autocomplete="on"><h2>好马</h2><p>用八字、星座和属相，帮你把关系变合。登录后使用。</p>
<div class="t"><button type="button" data-m="login" class="on">登录</button><button type="button" data-m="register">注册</button></div>
<label>手机号或邮箱</label><input name="phone" autocomplete="username" maxlength="120" required>
<label>密码（至少 6 位）</label><input name="password" type="password" autocomplete="current-password" minlength="6" maxlength="64" required>
<div class="iv" hidden><label>邀请码（没有可留空）</label><input name="invite" maxlength="20" autocomplete="off"></div>
<button class="go" type="submit">登录</button><div class="er"></div>${canGuest() ? `<button type="button" class="gx">${o.mode ? "‹ 返回刚才的合盘" : "不注册，先免费测一次合盘"}</button>` : ""}</form>`;
      document.body.appendChild(box);
      const f = box.querySelector("form"), er = box.querySelector(".er"), go = box.querySelector(".go");
      let mode = "login";
      const tabs = box.querySelectorAll(".t button");
      tabs.forEach(b => b.onclick = () => {
        mode = b.dataset.m;
        box.querySelectorAll(".t button").forEach(x => x.classList.toggle("on", x === b));
        box.querySelector(".iv").hidden = mode !== "register";
        f.password.autocomplete = mode === "register" ? "new-password" : "current-password";
        go.textContent = mode === "register" ? "注册并进入" : "登录";
        er.textContent = "";
      });
      if (o.mode === "register") tabs[1].click();
      if (o.intro) { const ip = f.querySelector("h2 + p"); if (ip) ip.textContent = o.intro; }
      const gx = box.querySelector(".gx");
      if (gx) gx.onclick = async () => { box.remove(); st.remove(); resolve(await showLogin(await window.hmGuest())); };
      if (invCode()) {
        tabs[1].click();
        call("invite/" + invCode()).then(v => {
          const h = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
          const d = document.createElement("div"); d.className = "inv";
          d.innerHTML = `<p><b style="color:#fff">${h(v.nick)}</b> 邀请${h(v.name) ? "「" + h(v.name) + "」" : "你"}来合盘</p><p>你们的合拍度</p><b class="s">${h(v.sc)}</b><div class="l">${h(v.lab)}</div>` +
            (v.tags || []).slice(0, 2).map(t => `<span class="tg">${h(t)}</span>`).join("") +
            `<div class="lk">🔒 注册或登录后看完整解读：五行怎么互补、哪里容易摩擦、怎么相处更合</div>`;
          const intro = f.querySelector("h2 + p");
          f.insertBefore(d, f.firstChild);
          if (intro) intro.textContent = "注册后会自动和 TA 互相加为关系人，以后在“关系”里就能看到彼此。";
        }).catch(() => { try { localStorage.removeItem(IK); } catch {} });
      }
      f.onsubmit = async e => {
        e.preventDefault(); er.textContent = ""; go.disabled = true;
        try {
          const r = await call(mode, { phone: f.phone.value, password: f.password.value, invite: f.invite.value });
          token = r.token; store.set(token); me = r.user; markHad(); box.remove(); st.remove(); resolve(me);
        } catch (x) { er.textContent = x.message; } finally { go.disabled = false; }
      };
    });
  }
  // 登录后接受邀请：结果放在 window.hmInvite，应用据此打开和邀请人的合盘
  async function acceptInvite() {
    const c = invCode();
    if (!c) return;
    try { window.hmInvite = await call("invite/accept", { code: c }); }
    catch (e) { window.hmInvite = { error: e.message }; }
    try { localStorage.removeItem(IK); } catch {}
  }
  function ensureLogin() {
    if (!loginP) loginP = (async () => {
      if (token) { try { me = await call("me"); markHad(); await acceptInvite(); return me; } catch (e) { if (token) throw e; } }
      const u = await showLogin(canGuest() && !hadLogin() ? await window.hmGuest() : null);
      await acceptInvite();
      return u;
    })();
    return loginP;
  }
  window.hmApi = call;
  window.hmRefresh = () => refreshAll();
  window.hmLogout = async () => { try { await call("logout", {}); } catch {} store.set(""); location.reload(); };

  /* ---------- 数据库 ---------- */
  let pending = null;
  function op(o) { // 同一轮里的请求合并成一次
    if (!pending) {
      pending = { ops: [], waits: [] };
      queueMicrotask(async () => {
        const p = pending; pending = null;
        try {
          const r = await call("db", { ops: p.ops });
          if (r.rev != null) lastRev = r.rev;
          r.results.forEach((x, i) => x && x.error ? p.waits[i].rej(fail(x.error.code, x.error.message)) : p.waits[i].res(x));
        } catch (e) { p.waits.forEach(w => w.rej(e)); }
      });
    }
    return new Promise((res, rej) => { pending.ops.push(o); pending.waits.push({ res, rej }); });
  }
  const docSnap = (id, r) => ({ id, exists: !!r.exists, data: () => (r.data == null ? undefined : JSON.parse(JSON.stringify(r.data))) });
  const qSnap = r => { const docs = r.docs.map(d => docSnap(d.id, { exists: true, data: d.data })); return { docs, size: docs.length, empty: !docs.length, forEach: f => docs.forEach(f) }; };
  const subs = new Set();
  let lastRev = null;
  async function refresh(s) {
    try {
      const r = await op(s.kind === "doc" ? { op: "get", path: s.path } : { op: "list", coll: s.path });
      const key = JSON.stringify(r);
      if (key === s.last) return;
      s.last = key;
      s.cb(s.kind === "doc" ? docSnap(s.path.split("/").pop(), r) : qSnap(r));
    } catch (e) { if (s.err) s.err(e); }
  }
  const refreshAll = () => subs.forEach(refresh);
  function watch(kind, path, cb, err) {
    const s = { kind, path, cb, err, last: null };
    subs.add(s); refresh(s);
    return () => subs.delete(s);
  }
  async function write(o) { const r = await op(o); setTimeout(refreshAll, 0); return r; }
  setInterval(async () => {
    if (!me || document.hidden || !subs.size) return;
    try { const r = await call("rev"); if (r.rev !== lastRev) { lastRev = r.rev; refreshAll(); } } catch {}
  }, 8000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && me) refreshAll(); });

  const db = {
    doc(path) {
      return {
        id: String(path).split("/").pop(), path,
        get: async () => docSnap(String(path).split("/").pop(), await op({ op: "get", path })),
        set: data => write({ op: "set", path, data }),
        update: data => write({ op: "update", path, data }),
        delete: () => write({ op: "delete", path }),
        onSnapshot: (cb, err) => watch("doc", path, cb, err),
      };
    },
    collection(path) {
      return {
        get: async () => qSnap(await op({ op: "list", coll: path })),
        onSnapshot: (cb, err) => watch("coll", path, cb, err),
        doc: id => db.doc(path + "/" + id),
      };
    },
  };

  const user = {
    id: async () => me.id,
    can: async () => true,
    isOwner: async () => !!me.admin,
    canEdit: async () => !!me.admin,
  };

  const sample = async (prompt, opts) => {
    const r = await call("ai", { prompt: String(prompt || ""), tier: opts && opts.modelTier === "quick" ? "quick" : "default" });
    return { text: r.text };
  };

  window.claude = {
    async use(name) {
      await ensureLogin();
      if (name === "db") return db;
      if (name === "user") return user;
      if (name === "sample") return sample;
      return null;
    },
  };

  // 有新版本时在顶部显示“刷新”横幅。页面里的 <meta name="hm-ver"> 是加载这页时的版本号（由 Worker 写入），
  // 拿它和 /api/version 对比；每次部署版本号都会变。切回前台、联网、每分钟都会检查一次。
  const pageVer = (document.querySelector('meta[name="hm-ver"]') || {}).content || null;
  let ver = pageVer, shown = false, busy = false;
  function showUpdate() {
    if (shown || !document.body) return;
    shown = true;
    const st = document.createElement("style");
    st.textContent = `#hm-update{position:fixed;left:50%;transform:translateX(-50%);top:calc(10px + env(safe-area-inset-top,0px));z-index:1000;display:flex;align-items:center;gap:10px;width:max-content;max-width:calc(100% - 24px);white-space:nowrap;box-sizing:border-box;padding:8px 8px 8px 16px;border-radius:999px;background:var(--acc,#1f6b63);color:#fff;font:600 14px/1.2 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;box-shadow:0 6px 20px #0004;animation:hmup .35s ease-out}
#hm-update button{border:0;border-radius:999px;font:inherit;cursor:pointer}
#hm-update .go{background:#fff;color:var(--acc,#1f6b63);padding:8px 14px}
#hm-update .x{background:none;color:#fffb;padding:4px 8px;font-size:18px;line-height:1}
@keyframes hmup{from{opacity:0;transform:translate(-50%,-12px)}to{opacity:1;transform:translate(-50%,0)}}`;
    document.head.appendChild(st);
    const bar = document.createElement("div");
    bar.id = "hm-update"; bar.setAttribute("role", "alert");
    bar.innerHTML = '<span>好马有新版本啦</span><button class="go" type="button">刷新</button><button class="x" type="button" aria-label="稍后">×</button>';
    bar.querySelector(".go").onclick = () => location.reload();
    // 点 × 先收起，过 10 分钟再提醒
    bar.querySelector(".x").onclick = () => { bar.remove(); st.remove(); setTimeout(() => { shown = false; showUpdate(); }, 600000); };
    document.body.appendChild(bar);
  }
  async function checkVersion() {
    if (shown || busy || document.hidden) return;
    busy = true;
    try {
      const r = await fetch("/api/version", { cache: "no-store" });
      const v = (await r.json()).v;
      if (!v || v === "dev") return;
      if (ver == null) { ver = v; return; }
      if (v !== ver) showUpdate();
    } catch {} finally { busy = false; }
  }
  if (pageVer) addEventListener("DOMContentLoaded", checkVersion); else checkVersion();
  setInterval(checkVersion, 60000);
  document.addEventListener("visibilitychange", checkVersion);
  addEventListener("pageshow", e => { if (e.persisted) checkVersion(); });
  addEventListener("online", checkVersion);

  // 在“设置”页加一个退出登录按钮
  addEventListener("DOMContentLoaded", () => {
    const sec = document.querySelector('section[data-pg="set"]');
    if (!sec) return;
    const b = document.createElement("button");
    b.className = "ghost"; b.textContent = "退出登录"; b.style.marginTop = "12px"; b.onclick = () => window.hmLogout();
    sec.appendChild(b);
  });
})();
