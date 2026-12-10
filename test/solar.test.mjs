import test from "node:test";
import assert from "node:assert/strict";
await import("../public/solar.js");
const T = globalThis.TST;
const S = "甲乙丙丁戊己庚辛壬癸", B = "子丑寅卯辰巳午未申酉戌亥";
const txt = P => P.map(([s, b]) => S[s] + B[b]).join(" ");
const bj = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h - 8, mi);

// 旧算法（固定节气日期、不校正时间），只用来比对日柱
function oldP(ds) {
  const TERMS = [[1,6,1],[2,4,2],[3,6,3],[4,5,4],[5,6,5],[6,6,6],[7,7,7],[8,8,8],[9,8,9],[10,8,10],[11,7,11],[12,7,0]];
  const [y, m, d] = ds.split("-").map(Number), ay = (m < 2 || (m == 2 && d < 4)) ? y - 1 : y;
  const ys = ((ay - 4) % 10 + 10) % 10, yb = ((ay - 4) % 12 + 12) % 12;
  let mb = 0; for (const t of TERMS) if (m > t[0] || (m == t[0] && d >= t[1])) mb = t[2];
  const ms = ((ys % 5) * 2 + 2 + (mb - 2 + 12) % 12) % 10, n = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1949, 9, 1)) / 864e5);
  return [[ys, yb], [ms, mb], [((n % 10) + 10) % 10, ((n % 12) + 12) % 12]];
}

test("已知八字", () => {
  assert.equal(txt(T.pillars("2000-01-01", "")), "己卯 丙子 戊午");
  assert.equal(txt(T.pillars("1949-10-01", "")).split(" ")[2], "甲子");
  assert.equal(txt(T.pillars("1984-02-10", "12:00", "北京/北京")), "甲子 丙寅 甲戌 庚午");
});

test("节气交接时刻（误差 20 分钟内）", () => {
  const cross = (deg, from) => { let t = from; while (true) { const L = T.sunLon(t), L2 = T.sunLon(t + 6e4); if (((L2 - deg + 360) % 360) < ((L - deg + 360) % 360)) return t; t += 6e4; } };
  const cases = [[315, bj(2024, 2, 4, 16, 27)], [315, bj(2025, 2, 3, 22, 10)], [270, bj(2023, 12, 22, 11, 27)], [270, bj(2022, 12, 22, 5, 48)]];
  for (const [deg, want] of cases) { const got = cross(deg, want - 864e5); assert.ok(Math.abs(got - want) < 20 * 6e4, deg + " " + new Date(got).toISOString()); }
  assert.equal(txt(T.pillars("2024-02-04", "16:10", "北京/北京")).slice(0, 5), "癸卯 乙丑");
  assert.equal(txt(T.pillars("2024-02-04", "16:45", "北京/北京")).slice(0, 5), "甲辰 丙寅");
});

test("真太阳时：经度、夏令时、跨日", () => {
  // 1990 年夏令时：钟表 00:30 = 北京标准时 前一天 23:30；乌鲁木齐 87.6°E 再早约 2 小时 → 5 月 31 日亥时
  const s = T.solar("1990-06-01", "00:30", "新疆/乌鲁木齐");
  assert.equal(s.dst, 60); assert.equal(s.m, 5); assert.equal(s.d, 31); assert.equal(s.h, 21);
  assert.equal(B[T.pillars("1990-06-01", "00:30", "新疆/乌鲁木齐")[3][1]], "亥");
  assert.equal(T.pillars("1990-06-01", "00:30", "新疆/乌鲁木齐")[2].join(), oldP("1990-05-31")[2].join());
  // 上海 23:50（11 月均时差约 +16 分）→ 次日子时，日柱换日，时干按次日起
  const P = T.pillars("2020-11-03", "23:50", "上海/上海");
  assert.equal(P[2].join(), oldP("2020-11-04")[2].join());
  assert.equal(B[P[3][1]], "子");
  assert.equal(P[3][0], ((P[2][0] % 5) * 2) % 10);
  // 同一钟表时间，西部地区时柱可能前移：成都 104.1°E 约 −64 分
  assert.equal(B[T.pillars("2000-06-15", "07:30", "四川/成都")[3][1]], "卯");
  assert.equal(B[T.pillars("2000-06-15", "07:30", "上海/上海")[3][1]], "辰");
  // 海外：温哥华夏令时
  const v = T.solar("2001-07-01", "12:00", "海外/温哥华");
  assert.equal(v.dst, 60); assert.equal(v.h, 10);
});

test("不填时间：日柱与旧算法一致，年月只在节气当天附近不同", () => {
  let diff = 0;
  for (let t = Date.UTC(1901, 0, 1); t < Date.UTC(2100, 0, 1); t += 864e5) {
    const ds = new Date(t).toISOString().slice(0, 10), a = T.pillars(ds, ""), b = oldP(ds);
    assert.equal(a[2].join(), b[2].join(), ds);
    if (a[1].join() !== b[1].join() || a[0].join() !== b[0].join()) diff++;
  }
  assert.ok(diff < 199 * 12 * 1.2, "diff " + diff);
});

test("城市数据", () => {
  assert.ok(Object.keys(T.CITY).length > 330);
  for (const [k, c] of Object.entries(T.CITY)) { assert.ok(c.lon > -180 && c.lon < 180, k); if (c.tz === "Asia/Shanghai") assert.ok(c.lon > 73 && c.lon < 135, k); }
  assert.ok(T.note("1990-06-01", "00:30", "新疆/乌鲁木齐").includes("夏令时"));
});
