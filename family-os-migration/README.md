# Family OS 独立部署迁移包（开发分支）
本目录是针对已检查的原始 Family OS 源码所写的迁移适配器，**不是已上线产品**。尚未取得 Mac 原始文件本轮读取结果，不能宣称完整源码已上传或端到端测试通过。

## 设计
- 保留原 client、worker、drizzle，不重写原业务逻辑；在 Worker 外层增加独立账号、密码散列、服务端会话、登录限流。
- 外层始终清除外部伪造的身份请求头，仅注入经过独立会话验证的用户 ID，原家庭权限判断继续生效。
- 使用 Cloudflare D1、静态资源绑定和每五分钟 Cron，不需要 Sites 接口或 ChatGPT 登录。
- 原始 Sites 账号不能自动沿用。用户数据由原站数据导出 JSON 后在新站重新加入家庭并导入；原密码、会话、推送订阅不会迁移。
- 不提交家庭数据、令牌、密码或私钥。

## 执行步骤（供自动化执行）
1. 在原始源码可读后，运行 `node prepare.mjs <原始源码目录> <全新目录>`。脚本复制源码并生成独立部署配置，不修改原版。
2. 通过已授权 Cloudflare 账号创建 D1 数据库，将真实数据库 ID 填入生成的 wrangler.json。安装依赖，先执行本地迁移、独立登录和家庭权限测试。
3. 配置 AUTH_PEPPER（至少32字符的随机密钥）及 VAPID_PUBLIC_KEY、VAPID_PRIVATE_KEY（P-256 JWK JSON）、VAPID_SUBJECT；仅配置为运行时密钥，禁止提交源码。原调度 API 若要使用须单独配置 DISPATCH_SECRET；Cron 不依赖它。
4. 通过 Wrangler 将 drizzle 迁移应用到新 D1 后发布 Worker。进行双账号创建/加入家庭、事项同步、越权访问、退出会话、提醒和国内微信实机验收。未验收前不合并 main、不停用原站或原提醒任务。
5. Cloudflare 免费额度及域名国内可达性需要真实验证；微信内置浏览器及部分移动端不支持标准 Web Push，不能承诺所有浏览器均能后台弹通知。

官方文档：https://developers.cloudflare.com/workers/static-assets/binding/ 及 https://developers.cloudflare.com/workers/configuration/cron-triggers/
