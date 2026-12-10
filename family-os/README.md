# 我的小家 Family OS — 独立版

这是从原 Sites 版完整迁移的手机端 PWA 源码。保留原界面、家庭成员、事项、心愿、空闲时间、备份、提醒功能。独立账号及家庭数据使用 D1；不需要 ChatGPT 登录或 Sites 接口。

## 当前验证
`node tests/integration.mjs`（Node 22.13+）：内存 SQLite 模拟 D1，覆盖注册、六位密码、邀请码、加入家庭、双账号共享事项、认领、跨家庭隔离、伪造身份拒绝、登录退出及健康接口。真实 Cloudflare、手机推送、国内微信访问仍需实测。

## 部署
1. 在已授权的 Cloudflare 账号创建独立 D1 数据库，将 ID 写入 wrangler.json。
2. npm ci；应用 drizzle 目录中的两份数据库迁移。
3. 通过运行时密钥设置 AUTH_PEPPER（32位以上随机字符串），VAPID_PUBLIC_KEY、VAPID_PRIVATE_KEY（P-256 私钥 JWK JSON）及 VAPID_SUBJECT。不要提交任何私钥或用户数据。
4. npm run deploy；部署独立 Worker 及静态页面；Cron 每5分钟检查到期提醒。
5. 真实设备验证后再停用原站。原 Sites 的账号和浏览器订阅不可直接复制，家庭成员需重新注册并加入，旧站事项通过 JSON 导出、在新家庭导入。原成员指派需重新设置。

GitHub Pages 仅托管静态内容，不能执行本后端。使用 Cloudflare 免费额度并不保证国内可达，微信及部分浏览器不支持 Web Push；网页内提醒仍保留。

