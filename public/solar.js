/* 好马 · 真太阳时与八字四柱
 * 出生时间按出生地换算成真太阳时：钟表时间 → 世界时（含各地时区和历史夏令时，如 1986–1991 年中国夏令时）
 * → 加经度差（每度 4 分钟）和均时差。年柱、月柱按太阳视黄经精确到分钟的节气交接时刻；
 * 日柱、时柱按真太阳时，23 点起算子时并换日（子平通行做法）。
 * 页面和 shadow root 里的小工具共用 window.TST。
 */
(function (g) {
  "use strict";
  // 省份:城市经度，海外和港澳台带 @时区；大陆一律按北京时间（Asia/Shanghai，含历史夏令时）
  const RAW = [
    "北京:北京116.4", "天津:天津117.2", "上海:上海121.5",
    "重庆:重庆主城106.5,万州108.4,涪陵107.4,黔江108.8,永川105.9",
    "河北:石家庄114.5,唐山118.2,秦皇岛119.6,邯郸114.5,邢台114.5,保定115.5,张家口114.9,承德117.9,沧州116.8,廊坊116.7,衡水115.7",
    "山西:太原112.5,大同113.3,阳泉113.6,长治113.1,晋城112.9,朔州112.4,晋中112.8,运城111.0,忻州112.7,临汾111.5,吕梁111.1",
    "内蒙古:呼和浩特111.7,包头110.0,乌海106.8,赤峰118.9,通辽122.3,鄂尔多斯110.0,呼伦贝尔119.8,巴彦淖尔107.4,乌兰察布113.1,兴安盟122.1,锡林郭勒盟116.1,阿拉善盟105.7",
    "辽宁:沈阳123.4,大连121.6,鞍山123.0,抚顺123.9,本溪123.8,丹东124.4,锦州121.1,营口122.2,阜新121.7,辽阳123.2,盘锦122.1,铁岭123.8,朝阳120.5,葫芦岛120.8",
    "吉林:长春125.3,吉林126.6,四平124.4,辽源125.1,通化125.9,白山126.4,松原124.8,白城122.8,延边129.5",
    "黑龙江:哈尔滨126.6,齐齐哈尔124.0,鸡西131.0,鹤岗130.3,双鸭山131.2,大庆125.1,伊春128.9,佳木斯130.4,七台河131.0,牡丹江129.6,黑河127.5,绥化127.0,大兴安岭124.1",
    "江苏:南京118.8,无锡120.3,徐州117.2,常州120.0,苏州120.6,南通120.9,连云港119.2,淮安119.0,盐城120.2,扬州119.4,镇江119.4,泰州119.9,宿迁118.3",
    "浙江:杭州120.2,宁波121.6,温州120.7,嘉兴120.8,湖州120.1,绍兴120.6,金华119.6,衢州118.9,舟山122.2,台州121.4,丽水119.9",
    "安徽:合肥117.2,芜湖118.4,蚌埠117.4,淮南117.0,马鞍山118.5,淮北116.8,铜陵117.8,安庆117.1,黄山118.3,滁州118.3,阜阳115.8,宿州117.0,六安116.5,亳州115.8,池州117.5,宣城118.8",
    "福建:福州119.3,厦门118.1,莆田119.0,三明117.6,泉州118.6,漳州117.6,南平118.2,龙岩117.0,宁德119.5",
    "江西:南昌115.9,景德镇117.2,萍乡113.9,九江116.0,新余114.9,鹰潭117.1,赣州114.9,吉安115.0,宜春114.4,抚州116.4,上饶117.9",
    "山东:济南117.0,青岛120.4,淄博118.1,枣庄117.3,东营118.7,烟台121.4,潍坊119.1,济宁116.6,泰安117.1,威海122.1,日照119.5,临沂118.4,德州116.4,聊城116.0,滨州118.0,菏泽115.5",
    "河南:郑州113.6,开封114.3,洛阳112.5,平顶山113.2,安阳114.4,鹤壁114.3,新乡113.9,焦作113.2,濮阳115.0,许昌113.8,漯河114.0,三门峡111.2,南阳112.5,商丘115.7,信阳114.1,周口114.7,驻马店114.0,济源112.6",
    "湖北:武汉114.3,黄石115.0,十堰110.8,宜昌111.3,襄阳112.1,鄂州114.9,荆门112.2,孝感113.9,荆州112.2,黄冈114.9,咸宁114.3,随州113.4,恩施109.5,仙桃113.5,潜江112.9,天门113.2,神农架110.7",
    "湖南:长沙113.0,株洲113.1,湘潭112.9,衡阳112.6,邵阳111.5,岳阳113.1,常德111.7,张家界110.5,益阳112.4,郴州113.0,永州111.6,怀化110.0,娄底112.0,湘西109.7",
    "广东:广州113.3,深圳114.1,珠海113.6,汕头116.7,佛山113.1,韶关113.6,江门113.1,湛江110.4,茂名110.9,肇庆112.5,惠州114.4,梅州116.1,汕尾115.4,河源114.7,阳江112.0,清远113.1,东莞113.8,中山113.4,潮州116.6,揭阳116.4,云浮112.0",
    "广西:南宁108.4,柳州109.4,桂林110.3,梧州111.3,北海109.1,防城港108.4,钦州108.6,贵港109.6,玉林110.2,百色106.6,贺州111.6,河池108.1,来宾109.2,崇左107.4",
    "海南:海口110.3,三亚109.5,儋州109.6,琼海110.5,文昌110.8,万宁110.4,五指山109.5,东方108.6,三沙112.3",
    "四川:成都104.1,自贡104.8,攀枝花101.7,泸州105.4,德阳104.4,绵阳104.7,广元105.8,遂宁105.6,内江105.1,乐山103.8,南充106.1,眉山103.8,宜宾104.6,广安106.6,达州107.5,雅安103.0,巴中106.8,资阳104.6,阿坝102.2,甘孜102.0,凉山102.3",
    "贵州:贵阳106.6,六盘水104.8,遵义106.9,安顺105.9,毕节105.3,铜仁109.2,黔西南104.9,黔东南108.0,黔南107.5",
    "云南:昆明102.7,曲靖103.8,玉溪102.5,保山99.2,昭通103.7,丽江100.2,普洱101.0,临沧100.1,楚雄101.5,红河103.4,文山104.2,西双版纳100.8,大理100.2,德宏98.6,怒江98.9,迪庆99.7",
    "西藏:拉萨91.1,日喀则88.9,昌都97.2,林芝94.4,山南91.8,那曲92.1,阿里80.1",
    "陕西:西安108.9,铜川109.0,宝鸡107.2,咸阳108.7,渭南109.5,延安109.5,汉中107.0,榆林109.7,安康109.0,商洛109.9",
    "甘肃:兰州103.8,嘉峪关98.3,金昌102.2,白银104.1,天水105.7,武威102.6,张掖100.5,平凉106.7,酒泉98.5,庆阳107.6,定西104.6,陇南104.9,临夏103.2,甘南102.9",
    "青海:西宁101.8,海东102.1,海北100.9,黄南102.0,海南州100.6,果洛100.2,玉树97.0,德令哈97.4,格尔木94.9",
    "宁夏:银川106.2,石嘴山106.4,吴忠106.2,固原106.2,中卫105.2",
    "新疆:乌鲁木齐87.6,克拉玛依84.9,吐鲁番89.2,哈密93.5,昌吉87.3,石河子86.0,博乐82.1,库尔勒86.1,阿克苏80.3,阿图什76.2,喀什76.0,和田79.9,伊宁81.3,塔城83.0,阿勒泰88.1",
    "港澳台:香港114.2@Asia/Hong_Kong,澳门113.5@Asia/Macau,台北121.5@Asia/Taipei,新北121.5@Asia/Taipei,基隆121.7@Asia/Taipei,桃园121.3@Asia/Taipei,新竹121.0@Asia/Taipei,台中120.7@Asia/Taipei,嘉义120.4@Asia/Taipei,台南120.2@Asia/Taipei,高雄120.3@Asia/Taipei,花莲121.6@Asia/Taipei,台东121.1@Asia/Taipei",
    "海外:新加坡103.8@Asia/Singapore,吉隆坡101.7@Asia/Kuala_Lumpur,曼谷100.5@Asia/Bangkok,东京139.7@Asia/Tokyo,大阪135.5@Asia/Tokyo,首尔127.0@Asia/Seoul,悉尼151.2@Australia/Sydney,墨尔本145.0@Australia/Melbourne,奥克兰174.8@Pacific/Auckland,迪拜55.3@Asia/Dubai,莫斯科37.6@Europe/Moscow,伦敦-0.1@Europe/London,巴黎2.4@Europe/Paris,柏林13.4@Europe/Berlin,纽约-74.0@America/New_York,波士顿-71.1@America/New_York,多伦多-79.4@America/Toronto,渥太华-75.7@America/Toronto,蒙特利尔-73.6@America/Toronto,芝加哥-87.6@America/Chicago,休斯顿-95.4@America/Chicago,卡尔加里-114.1@America/Edmonton,温哥华-123.1@America/Vancouver,西雅图-122.3@America/Los_Angeles,旧金山-122.4@America/Los_Angeles,洛杉矶-118.2@America/Los_Angeles"
  ];
  const PROV = [], CITY = {};
  RAW.forEach(s => {
    const i = s.indexOf(":"), p = s.slice(0, i), L = [];
    s.slice(i + 1).split(",").forEach(x => {
      const m = /^(.+?)(-?\d+(?:\.\d+)?)(?:@(.+))?$/.exec(x);
      const k = p + "/" + m[1];
      CITY[k] = { p, n: m[1], lon: +m[2], tz: m[3] || "Asia/Shanghai" };
      L.push(k);
    });
    PROV.push([p, L]);
  });
  const DEF = { p: "", n: "", lon: 120, tz: "Asia/Shanghai" }; // 没填出生地：按东经 120°（北京时间的标准经线）
  const place = k => CITY[k] || DEF;

  // ---------- 时区：钟表时间 → 世界时（浏览器自带的时区库，含历史夏令时） ----------
  const FMT = {};
  function tzOff(tz, ms) { // 该时区在 ms 时刻比世界时快多少毫秒
    let f = FMT[tz];
    if (!f) {
      try { f = FMT[tz] = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }); }
      catch (e) { return 8 * 36e5; }
    }
    const o = {};
    f.formatToParts(new Date(ms)).forEach(x => { o[x.type] = +x.value; });
    return Date.UTC(o.year, o.month - 1, o.day, o.hour % 24, o.minute, o.second) - Math.floor(ms / 1000) * 1000;
  }
  function toUTC(y, mo, d, h, mi, tz) {
    const w = Date.UTC(y, mo - 1, d, h, mi);
    let u = w - tzOff(tz, w);
    u = w - tzOff(tz, u);
    return u;
  }

  // ---------- 天文：均时差、太阳视黄经 ----------
  const RAD = Math.PI / 180;
  function eot(ms) { // 均时差（分钟），NOAA 公式，误差约半分钟
    const d = new Date(ms), y = d.getUTCFullYear(), doy = (ms - Date.UTC(y, 0, 1)) / 864e5;
    const n = ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0) ? 366 : 365, q = 2 * Math.PI / n * doy;
    return 229.18 * (0.000075 + 0.001868 * Math.cos(q) - 0.032077 * Math.sin(q) - 0.014615 * Math.cos(2 * q) - 0.040849 * Math.sin(2 * q));
  }
  function sunLon(ms) { // 太阳视黄经（度），Meeus 简化公式，误差约 0.01°（节气时刻约差十几分钟内）
    const T = (ms + 69e3 - Date.UTC(2000, 0, 1, 12)) / 864e5 / 36525;
    const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
    const M = (357.52911 + 35999.05029 * T - 0.0001537 * T * T) * RAD;
    const C = (1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(M) + (0.019993 - 0.000101 * T) * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M);
    const om = (125.04 - 1934.136 * T) * RAD;
    return (((L0 + C - 0.00569 - 0.00478 * Math.sin(om)) % 360) + 360) % 360;
  }

  // ---------- 出生时刻 ----------
  // ds "YYYY-MM-DD"，ts "HH:MM" 或空，pl 出生地键（如 "广东/广州"）
  function solar(ds, ts, pl) {
    const [y, m, d] = ds.split("-").map(Number);
    if (!ts) { const u = toUTC(y, m, d, 12, 0, "Asia/Shanghai"); return { u, y, m, d, h: null, mi: null, known: false }; }
    const [h, mi] = ts.split(":").map(Number), P = place(pl), u = toUTC(y, m, d, h, mi, P.tz);
    const std = Math.min(tzOff(P.tz, Date.UTC(y, 0, 15)), tzOff(P.tz, Date.UTC(y, 6, 15))), dst = Math.round((tzOff(P.tz, u) - std) / 6e4);
    const lonMin = P.lon * 4 - Math.round(std / 6e4), eq = eot(u); // 经度差相对于当地标准时的经线
    const t = new Date(u + P.lon * 24e4 + eq * 6e4);
    return { u, known: true, y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes(), lonMin, eq, dst, place: P };
  }

  const dayIdx = ms => Math.round((ms - Date.UTC(1949, 9, 1)) / 864e5); // 1949-10-01 为甲子日
  function pillars(ds, ts, pl) {
    const s = solar(ds, ts, pl);
    // 年、月：按实际时刻的太阳视黄经（立春 315°，每 30° 一个节）
    const L = sunLon(s.u), b = new Date(s.u + 8 * 36e5), by = b.getUTCFullYear(), bm = b.getUTCMonth() + 1;
    const ay = (bm <= 2 && L >= 270 && L < 315) ? by - 1 : by;
    const ys = ((ay - 4) % 10 + 10) % 10, yb = ((ay - 4) % 12 + 12) % 12;
    const mb = (Math.floor(((L - 315 + 360) % 360) / 30) + 2) % 12, ms = ((ys % 5) * 2 + 2 + (mb - 2 + 12) % 12) % 10;
    // 日、时：按真太阳时；23 点起为次日子时
    const n = dayIdx(Date.UTC(s.y, s.m - 1, s.d)) + (s.known && s.h >= 23 ? 1 : 0), dS = ((n % 10) + 10) % 10, dB = ((n % 12) + 12) % 12;
    const P = [[ys, yb], [ms, mb], [dS, dB]];
    if (s.known) { const hb = Math.floor(((s.h + 1) % 24) / 2); P.push([((dS % 5) * 2 + hb) % 10, hb]); }
    return P;
  }

  // ---------- 文字说明 ----------
  const SC = "子丑寅卯辰巳午未申酉戌亥", p2 = x => String(x).padStart(2, "0");
  const sgn = x => (x >= 0 ? "+" : "−") + Math.abs(Math.round(x));
  function note(ds, ts, pl) {
    if (!ds || !/^\d{4}-\d{2}-\d{2}$/.test(ds) || !ts) return "";
    const s = solar(ds, ts, pl), P = s.place, [y, m, d] = ds.split("-").map(Number);
    const shift = Math.round(s.lonMin + s.eq - s.dst * 1), hb = Math.floor(((s.h + 1) % 24) / 2);
    let t = "真太阳时 " + (s.y !== y || s.m !== m || s.d !== d ? s.m + "月" + s.d + "日 " : "") + p2(s.h) + ":" + p2(s.mi) + "，" + SC[hb] + "时";
    const parts = [P.n ? P.n + " 经度 " + sgn(s.lonMin) + " 分" : "未选出生地，按东经120°算", "均时差 " + sgn(s.eq) + " 分"];
    if (s.dst) parts.push("扣除夏令时 " + s.dst + " 分");
    t += "（" + parts.join("，") + "，合计 " + sgn(shift) + " 分）";
    if (s.h >= 23) t += "；23 点后算次日子时，日柱按次日";
    return t;
  }

  // ---------- 出生地选择器 ----------
  const esc = x => String(x).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const opts = p => { const r = PROV.find(x => x[0] === p); return '<option value="">' + (p ? "选择城市" : "先选省份") + "</option>" + (r ? r[1].map(k => '<option value="' + esc(k) + '">' + esc(CITY[k].n) + "</option>").join("") : ""); };
  // id：城市下拉框的 id（值是出生地键）；d、t：同一表单里日期、时间输入框的 id，用来显示真太阳时
  function html(id, d, t, compact) {
    return '<div class="plw"' + (compact ? ' data-k="1"' : "") + ' data-d="' + esc(d || "") + '" data-t="' + esc(t || "") + '" data-c="' + esc(id) + '">' + (compact ? "" : "<label>出生地（选填，用于真太阳时）</label>") +
      '<div class="row"><select class="plp" id="' + esc(id) + 'P"><option value="">' + (compact ? "出生省份" : "省份 / 地区") + "</option>" + PROV.map(x => '<option value="' + esc(x[0]) + '">' + esc(x[0]) + "</option>").join("") +
      '</select><select class="plc" id="' + esc(id) + '">' + opts("") + "</select></div>" + '<div class="mute tsn" style="font-size:12px;margin-top:4px"></div></div>';
  }
  function set(rootNode, id, key) {
    const c = rootNode.getElementById(id), p = rootNode.getElementById(id + "P");
    if (!c || !p) return;
    const k = key && CITY[key] ? key : "", pv = k ? CITY[k].p : "";
    p.value = pv; c.innerHTML = opts(pv); c.value = k;
    refresh(rootNode);
  }
  function refresh(rootNode) {
    rootNode.querySelectorAll(".plw").forEach(w => {
      const n = w.querySelector(".tsn"), dv = (rootNode.getElementById(w.dataset.d) || {}).value || "", tv = (rootNode.getElementById(w.dataset.t) || {}).value || "", pv = (rootNode.getElementById(w.dataset.c) || {}).value || "";
      let s = "";
      try { s = note(dv, tv, pv); } catch (e) { s = ""; }
      n.textContent = s || (tv || w.dataset.k ? "" : "填了出生时间才会用到：时柱按出生地的真太阳时推算。");
    });
  }
  function bind(rootNode) {
    rootNode.addEventListener("change", e => {
      const t = e.target;
      if (t.classList && t.classList.contains("plp")) { const c = rootNode.getElementById(t.id.slice(0, -1)); if (c) { c.innerHTML = opts(t.value); c.value = ""; } }
      if (t.closest && (t.closest(".plw") || t.type === "time" || (t.classList && t.classList.contains("dt")))) refresh(rootNode);
    });
    rootNode.addEventListener("input", e => { const t = e.target; if (t.type === "time" || (t.classList && t.classList.contains("dt"))) refresh(rootNode); });
  }
  const val = (rootNode, id) => { const c = rootNode.getElementById(id); return c && CITY[c.value] ? c.value : ""; };
  const label = k => (CITY[k] ? CITY[k].p + (CITY[k].p === CITY[k].n ? "" : " " + CITY[k].n) : "");

  g.TST = { pillars, solar, note, sunLon, eot, toUTC, CITY, PROV, html, set, refresh, bind, val, label };
})(typeof window !== "undefined" ? window : globalThis);
