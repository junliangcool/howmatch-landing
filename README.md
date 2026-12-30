# 好马 Howmatch

用八字和星座，帮你把关系变合。网址：https://howmatch.com

这是 claude.ai 上好马应用的独立版，结构照搬宠易（Petvenient）：一个 Cloudflare Worker 同时提供网页和接口，数据存 Cloudflare D1，AI 用 Claude（Worker 固定在美国运行，所以大陆用户也能用），也可以换成通义千问等 OpenAI 兼容接口。大陆可以直接打开，不需要 Claude 账号。

| 路径 | 是什么 |
|---|---|
| `public/index.html` | 应用本身。最初从 claude.ai 版导入；2026-12-04 起在这里直接改（加了属相），它是正式版本 |
| `public/shim.js` | 在浏览器里模拟 claude.ai 的登录、数据库和 AI，背后调用本站接口 |
| `src/worker.js` | 后端：手机号 + 密码登录、文档数据库（权限规则和 claude.ai 版一致）、AI 接口 |
| `public/share.js`、`public/qr.js` | 分享卡片：在浏览器里画竖版分享图，二维码本地生成（qrcode-generator，MIT），不依赖第三方服务 |
| `tools/import-artifact.mjs` | claude.ai 版更新后，用它重新导入成 `public/index.html` |

## 数据和权限

- 访客先合盘：没登录过的新访客打开首页先看到免费合盘（填两个人的生日，出生时间选填），完全在浏览器里计算，不调用接口和 AI；草稿只存在本机 localStorage（`hm_guest`）。点「保存」或「邀请」才注册，注册/登录后自动存进自己的私密空间（已有自己生日的不覆盖），并把 TA 加为家人亲友。登录过的设备（`hm_had`）直接显示登录页，带「先免费测一次」入口。邀请链接进来的仍直接到注册页。
- 邀请合盘：`howmatch.com/?i=<邀请码>`。没登录也能看到预览（谁邀请、合拍度），不含生日和八字；注册或登录后自动接受，双方互相加为关系人（表 `invites`，一个邀请码只能被一个人接受）。

- 资料（profiles）、好感（likes）、公告和今日人物（site）：所有登录用户可读，只能改自己的；site 只有管理员能改。
- 家人亲友、自己的生日等（`data/users/<id>/…`）：只有本人能读写，管理员也看不到。
- 订单、举报、评价、错误报告：本人能看自己的，管理员能看全部。
- 账号：大陆手机号或邮箱 + 密码。
- 管理员 = 第一个注册的账号；想加其他管理员，再设 `ADMIN_EMAILS`（邮箱）或 `ADMIN_PHONES`（手机号）。

## 第一次上线

1. **域名转到 Cloudflare**：Cloudflare 后台 → Add a domain → `howmatch.com`（Free）。Cloudflare 会给两个 nameserver，到 Namecheap → Domain List → Manage → Nameservers 选 Custom DNS 填进去。生效后，在 Cloudflare 的 DNS 里删掉 `howmatch.com` 和 `www` 的旧记录（指向 GitHub 的 4 条 A 记录和 CNAME），否则部署时绑不上域名。
2. **让 GitHub 自动部署**：Cloudflare 后台 → My Profile → API Tokens → Create Token，选 “Edit Cloudflare Workers” 模板，权限里再加 “D1 → Edit”，账号选你的账号。把 Token 和 Account ID（Workers 首页右侧）加到本仓库 Settings → Secrets and variables → Actions：`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`。然后到 Actions → Deploy → Run workflow。第一次部署会自动创建 D1 数据库 `howmatch`。
3. **配置密钥**：Cloudflare 后台 → Workers → howmatch → 设置 → 变量和机密，类型选“密钥”：
   - `LLM_API_KEY`：Anthropic 的 API Key（`sk-ant-` 开头，可以和宠易用同一个）就用 Claude；填阿里云百炼的 Key 就用通义千问
   - 管理员不用设置：第一个在网站上注册的账号自动是管理员。要加其他管理员，可选加 `ADMIN_EMAILS`（多个用逗号分隔，例如 `a@example.com,b@example.com`）或 `ADMIN_PHONES`
   - `INVITE_CODES`：可选，填了以后注册要邀请码
4. **关掉 GitHub Pages**：本仓库 Settings → Pages → 取消发布（以后网站由 Cloudflare 提供）。

## 本地开发

```bash
npm install
printf 'MOCK=1\nADMIN_PHONES=13800000000\n' > .dev.vars
npx wrangler dev        # http://localhost:8787 ，AI 返回测试内容
```

## claude.ai 版更新后同步（注意）

从 2026-12-04 起，`public/index.html` 已经有 claude.ai 版没有的改动（属相）。直接重新导入会把这些改动覆盖掉，所以只在需要时手动合并，不要整页覆盖。

在 claude.ai 打开好马，保存整页 HTML（或让 Claude 读取 artifact 后保存），然后：

```bash
node tools/import-artifact.mjs 保存下来的.html
git commit -am "同步 claude.ai 版" && git push   # 推送后自动部署
```

## 备份

```bash
npx wrangler d1 export howmatch --remote --output backup-$(date +%F).sql
```
