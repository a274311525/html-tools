# 我的小家 Family OS

- 手机端正式入口：https://a274311525.github.io/html-tools/family-os/
- Cloudflare 后端及备用入口：https://family-os.a498849412.workers.dev

GitHub Pages 托管前端，Cloudflare Workers + D1 处理独立账号、家庭同步、事项及 Web Push 提醒。原有账号和数据库保持不变。浏览器跨域接口只允许 GitHub Pages 来源，GitHub 页面使用 12 小时会话令牌而不依赖第三方 Cookie；Cloudflare 备用站继续使用原有同源 Cookie。不同来源的推送授权相互独立，须在新入口重新授权。

## 源码和发布
- client/：共享前端源文件，根目录同名文件是 GitHub Pages 发布副本。
- worker/：业务及身份认证后端。
- drizzle/：数据库迁移。
- tests/integration.mjs：同源与跨域集成测试（内存 SQLite 模拟 D1）。
- scripts/sync-pages.mjs：更新前端后运行，保证两份静态资源一致。
- wrangler.json：Cloudflare 现有 D1 和定时任务配置。密钥仅存放在 Cloudflare，不提交到 GitHub。
- 更新：运行 node tests/integration.mjs、node scripts/sync-pages.mjs 后提交 GitHub；通过 Wrangler 部署后端。不要重建数据库或重新生成现有密钥。

当前提醒任务每五分钟检查一次。手机后台推送取决于浏览器、系统授权和网络；微信及国内网络须实际验证。
