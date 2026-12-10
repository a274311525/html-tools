# 我的小家 Family OS

- 正式手机端入口：https://a274311525.github.io/html-tools/family-os/
- 后端 API：https://family-os-api.a274311525.cc.cd/api/health
- 备用入口：https://family-os.a498849412.workers.dev

GitHub Pages 托管前端，Cloudflare Workers + D1 处理独立账号、家庭同步、事项及 Web Push 提醒。2026-12-10 改用账户已启用的自定义域名作为后端接口，避免依赖默认 workers.dev 地址；数据库、账号、已有推送密钥及定时任务不变。跨域接口只允许 GitHub Pages 来源；GitHub 页面使用 12 小时会话令牌，不依赖第三方 Cookie。国内网络及微信可用性仍需真实设备验证。

## 源码和发布
- client/：共享前端源码，根目录同名文件为 GitHub Pages 发布副本。
- worker/：业务及身份认证后端。
- drizzle/：数据库迁移。
- tests/integration.mjs：同源与跨域集成测试（内存 SQLite 模拟 D1）。
- scripts/sync-pages.mjs：更新前端后运行，保证静态资源一致。
- wrangler.json：现有 D1、独立域名及定时任务配置；密钥仅存放于 Cloudflare。
- 更新：node tests/integration.mjs、node scripts/sync-pages.mjs 后提交 GitHub；通过 Wrangler 部署后端。不要重建数据库或重新生成现有密钥。

连接失败时可点击页面的检查服务器连接；页面不跳转至后端。提醒任务每五分钟检查一次，后台推送取决于浏览器、系统授权及网络。
