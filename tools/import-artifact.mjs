// 把 claude.ai 上好马应用的 HTML 导入成 public/index.html。
// 用法：node tools/import-artifact.mjs <从 claude.ai 保存下来的 html 文件>
// 做的事：去掉 claude.ai 外面套的一层页面，在第一个 <script> 前插入 /shim.js（模拟 claude.use），
// 再把几句只适用于 claude.ai 的提示换掉。
import { readFileSync, writeFileSync } from "node:fs";

const src = process.argv[2];
if (!src) { console.error("用法：node tools/import-artifact.mjs <artifact.html>"); process.exit(1); }
let html = readFileSync(src, "utf8");
const start = html.search(/<!DOCTYPE html>/i);
// claude.ai 会在真正的页面外面再包一层 <!doctype html>…<body>，取最后一个 doctype 开始的部分
const last = html.toLowerCase().lastIndexOf("<!doctype html>");
if (last > 0) html = html.slice(last); else if (start > 0) html = html.slice(start);
const end = html.toLowerCase().indexOf("</html>");
if (end > 0) html = html.slice(0, end) + "</html>\n";
if (!html.includes("/shim.js")) {
  const i = html.indexOf("<script>");
  if (i < 0) throw new Error("没找到 <script>");
  html = html.slice(0, i) + '<script src="/shim.js"></script>\n' + html.slice(i);
}
const swaps = [
  ["请在 claude.ai 中登录后打开本页。", "页面加载失败，请刷新重试。"],
  ["请先登录 claude.ai，并通过邀请链接打开本页。", "请先登录。"],
];
for (const [a, b] of swaps) html = html.split(a).join(b);
if (!html.includes('<link rel="icon"')) html = html.replace("</title>", `</title>
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="apple-mobile-web-app-title" content="好马">
<meta name="theme-color" content="#1b6a61">
<meta name="description" content="好马：用八字和星座，帮你把关系变合。">`);
writeFileSync(new URL("../public/index.html", import.meta.url), html);
console.log("已写入 public/index.html，" + html.length + " 字节");
