// 好马分享卡片：在浏览器里用 canvas 画一张竖版分享图（1080×1920，适合微信群和朋友圈），底部带二维码。
// 二维码由本站的 /qr.js（qrcode-generator，MIT 许可）在本地生成，不调用任何第三方服务，大陆可以正常使用。
// 用法：
//   const img = await HMShare.card({ kicker, title, sub, score, lab, pills, tags, lines, draw, qr, qrTitle, qrSub });
//   HMShare.show(img, { url, text });   // 弹出预览：长按保存 / 保存图片 / 分享 / 复制链接
(() => {
  const W = 1080, H = 1920;
  const F = '-apple-system,"PingFang SC","Noto Sans SC","Microsoft YaHei",sans-serif';
  const SERIF = '"Noto Serif SC","Songti SC",STSong,"PingFang SC",serif';
  const GOLD = "#ffc53d", SOFT = "#d6ebe7";

  function rr(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h); g.lineTo(x + r, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - r); g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
  }
  // 文字自动换行，返回最后一行的 y；maxLines 超出时末尾加省略号
  function wrap(g, t, x, y, size, color, maxW, opt = {}) {
    g.font = (opt.w || 400) + " " + size + "px " + (opt.f || F); g.fillStyle = color; g.textAlign = opt.align || "center";
    const lh = size * (opt.lh || 1.5), lines = [];
    let line = "";
    for (const ch of String(t || "")) {
      if (ch === "\n") { lines.push(line); line = ""; continue; }
      if (g.measureText(line + ch).width > maxW && line) { lines.push(line); line = ch; } else line += ch;
    }
    if (line) lines.push(line);
    const max = opt.max || 99;
    if (lines.length > max) { lines.length = max; lines[max - 1] = lines[max - 1].slice(0, -1) + "…"; }
    lines.forEach((l, i) => g.fillText(l, x, y + i * lh));
    return y + (lines.length - 1) * lh;
  }
  function qrDraw(g, text, x, y, size) {
    const q = qrcode(0, "M"); q.addData(text); q.make();
    const n = q.getModuleCount(), quiet = 2, cell = size / (n + quiet * 2);
    g.fillStyle = "#fff"; g.fillRect(x, y, size, size);
    g.fillStyle = "#14211f";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++)
      if (q.isDark(r, c)) g.fillRect(Math.floor(x + (c + quiet) * cell), Math.floor(y + (r + quiet) * cell), Math.ceil(cell), Math.ceil(cell));
  }
  // 把一段 SVG 字符串画到画布上（心情小人等）
  function svgImg(svg) {
    if (!/xmlns=/.test(svg)) svg = svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
    return new Promise(res => {
      const im = new Image();
      im.onload = () => res(im); im.onerror = () => res(null);
      im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    });
  }
  function logo(g, x, y) {
    g.save();
    rr(g, x, y, 76, 76, 20); g.fillStyle = "#fff2"; g.fill();
    g.fillStyle = "#fff"; g.font = "700 44px " + SERIF; g.textAlign = "center"; g.fillText("马", x + 38, y + 54);
    g.textAlign = "left"; g.font = "700 40px " + SERIF; g.fillText("好马", x + 96, y + 40);
    g.font = "400 24px " + F; g.fillStyle = SOFT; g.fillText("howmatch.com · 把关系变合", x + 96, y + 72);
    g.restore();
  }

  async function card(o) {
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const g = cv.getContext("2d");
    const bg = g.createLinearGradient(0, 0, W * .4, H);
    const th = o.theme === "mood" ? ["#5b4a8f", "#2c2552"] : o.theme === "news" ? ["#7a2f2f", "#3b1515"] : ["#1f6b63", "#0f3d38"];
    bg.addColorStop(0, th[0]); bg.addColorStop(1, th[1]); g.fillStyle = bg; g.fillRect(0, 0, W, H);
    // 背景装饰：两个淡圆
    g.fillStyle = "rgba(255,255,255,.05)"; g.beginPath(); g.arc(W - 80, 260, 300, 0, 7); g.fill(); g.beginPath(); g.arc(60, H - 620, 220, 0, 7); g.fill();
    logo(g, 72, 72);
    let y = 260;
    if (o.kicker) { g.textAlign = "center"; g.font = "600 38px " + F; g.fillStyle = GOLD; g.fillText(o.kicker, W / 2, y); y += 100; }
    if (o.title) { y = wrap(g, o.title, W / 2, y, 84, "#fff", 940, { w: 700, max: 2, lh: 1.25 }) + 70; }
    if (o.sub) { y = wrap(g, o.sub, W / 2, y, 36, SOFT, 900, { max: 3 }) + 30; }
    if (o.score != null) {
      const cy = y + 230, R = 200, v = Math.max(0, Math.min(100, +o.score || 0));
      g.lineWidth = 22; g.lineCap = "round";
      g.strokeStyle = "rgba(255,255,255,.14)"; g.beginPath(); g.arc(W / 2, cy, R, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = GOLD; g.beginPath(); g.arc(W / 2, cy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * v / 100); g.stroke();
      g.textAlign = "center"; g.fillStyle = "#fff"; g.font = "300 170px " + F; g.fillText(String(o.score), W / 2, cy + 50);
      g.font = "400 32px " + F; g.fillStyle = SOFT; g.fillText(o.scoreCap || "合拍度", W / 2, cy + 110);
      y = cy + R + 100;
      if (o.lab) { g.font = "700 64px " + F; g.fillStyle = GOLD; g.fillText(o.lab, W / 2, y); y += 50; }
    }
    if (o.pills && o.pills.length) {
      g.font = "600 34px " + F;
      const items = o.pills.filter(p => p && p[1] != null).map(p => p[0] + " " + p[1]), pw = items.map(t => g.measureText(t).width + 60), gap = 20;
      let x = W / 2 - (pw.reduce((a, b) => a + b, 0) + gap * (items.length - 1)) / 2;
      y += 30;
      items.forEach((t, i) => { rr(g, x, y, pw[i], 66, 33); g.fillStyle = "rgba(255,255,255,.14)"; g.fill(); g.fillStyle = "#fff"; g.textAlign = "center"; g.fillText(t, x + pw[i] / 2, y + 45); x += pw[i] + gap; });
      y += 66 + 20;
    }
    if (o.tags && o.tags.length) {
      g.font = "400 30px " + F;
      const tg = o.tags.slice(0, 4), tw = tg.map(t => g.measureText(t).width + 44), gap = 14;
      let x = W / 2 - (tw.reduce((a, b) => a + b, 0) + gap * (tg.length - 1)) / 2;
      y += 10;
      tg.forEach((t, i) => { rr(g, x, y, tw[i], 54, 27); g.strokeStyle = "rgba(255,197,61,.7)"; g.lineWidth = 2; g.stroke(); g.fillStyle = GOLD; g.textAlign = "center"; g.fillText(t, x + tw[i] / 2, y + 37); x += tw[i] + gap; });
      y += 54 + 20;
    }
    if (o.draw) y = await o.draw(g, y, { W, H, F, SERIF, GOLD, SOFT, rr, wrap, svgImg });
    const bottom = H - 420;
    (o.lines || []).filter(Boolean).forEach(t => { if (y < bottom - 60) y = wrap(g, t, W / 2, y + 60, 36, SOFT, 900, { max: Math.max(1, Math.floor((bottom - y - 30) / 54)), lh: 1.5 }); });
    // 底部：二维码面板
    const py = H - 380;
    rr(g, 60, py, W - 120, 300, 32); g.fillStyle = "#fff"; g.fill();
    if (o.qr) { try { qrDraw(g, o.qr, 96, py + 34, 232); } catch (e) {} }
    g.textAlign = "left"; g.fillStyle = "#14211f"; g.font = "700 44px " + F;
    wrap(g, o.qrTitle || "扫码测测你和TA合不合", 368, py + 100, 44, "#14211f", 610, { w: 700, align: "left", max: 2, lh: 1.3 });
    g.textAlign = "left"; g.font = "400 30px " + F; g.fillStyle = "#667874";
    g.fillText(o.qrSub || "长按识别二维码 · howmatch.com", 368, py + 236);
    g.textAlign = "center"; g.font = "400 26px " + F; g.fillStyle = "rgba(255,255,255,.55)";
    g.fillText("好马 · 八字星座属相合盘，仅供娱乐", W / 2, H - 34);
    return cv.toDataURL("image/jpeg", 0.9);
  }

  const CSS = `#hm-share{position:fixed;inset:0;z-index:1001;background:rgba(10,16,15,.82);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px 16px calc(16px + env(safe-area-inset-bottom,0px));font:15px/1.5 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;color:#fff;animation:hmsh .2s ease-out}
#hm-share img{max-width:100%;max-height:calc(100vh - 190px);border-radius:16px;box-shadow:0 10px 40px #0007;-webkit-touch-callout:default;user-select:auto}
#hm-share p{margin:10px 0 8px;font-size:14px;color:#d6ebe7;text-align:center}
#hm-share .b{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}
#hm-share button,#hm-share a{border:0;border-radius:999px;padding:10px 18px;font:inherit;font-weight:600;cursor:pointer;text-decoration:none;background:#fff;color:#1f6b63}
#hm-share .x{background:#fff2;color:#fff}
@keyframes hmsh{from{opacity:0}to{opacity:1}}`;
  const isWx = /MicroMessenger/i.test(navigator.userAgent);
  function show(img, o = {}) {
    let st = document.getElementById("hm-share-css");
    if (!st) { st = document.createElement("style"); st.id = "hm-share-css"; st.textContent = CSS; document.head.appendChild(st); }
    const old = document.getElementById("hm-share"); if (old) old.remove();
    const box = document.createElement("div"); box.id = "hm-share"; box.setAttribute("role", "dialog");
    const name = (o.name || "好马分享") + ".jpg";
    box.innerHTML = `<img alt="分享图"><p>${isWx ? "长按图片，发送给朋友或保存后发朋友圈" : "长按或右键图片保存，发到微信群和朋友圈"}</p><div class="b">${isWx ? "" : `<a class="sv" download="${name.replace(/"/g, "")}">保存图片</a>`}<button class="sh" hidden>分享</button><button class="cp" hidden>复制链接</button><button class="x">关闭</button></div>`;
    box.querySelector("img").src = img;
    const sv = box.querySelector(".sv"); if (sv) sv.href = img;
    const msg = box.querySelector("p"), sh = box.querySelector(".sh"), cp = box.querySelector(".cp");
    if (o.url) { cp.hidden = false; cp.onclick = async () => { const t = (o.text ? o.text + " " : "") + o.url; try { await navigator.clipboard.writeText(t); msg.textContent = "已复制，去微信粘贴发给 TA"; } catch { prompt("复制下面的链接", t); } }; }
    if (!isWx && navigator.canShare) {
      fetch(img).then(r => r.blob()).then(b => {
        const file = new File([b], name, { type: "image/jpeg" });
        if (!navigator.canShare({ files: [file] })) return;
        sh.hidden = false;
        sh.onclick = () => navigator.share({ files: [file], text: o.text ? o.text + (o.url ? " " + o.url : "") : undefined }).catch(() => {});
      }).catch(() => {});
    }
    const close = () => box.remove();
    box.querySelector(".x").onclick = close;
    box.onclick = e => { if (e.target === box) close(); };
    document.body.appendChild(box);
  }
  window.HMShare = { card, show, svgImg };
})();
