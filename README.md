# html-tools

手机浏览器直接打开的单文件 HTML 工具集。仓库只需启用一次 GitHub Pages，所有页面通过路径区分。

## 目录结构

```
html-tools/
├── .nojekyll                    # 阻止 Jekyll 处理，空文件
├── README.md                    # 本说明
├── drink-log/
│   └── index.html               # 喝酒登记表
└── reno-tracker/
    ├── index.html               # 装修开支记录与统计系统
    ├── manifest.webmanifest     # PWA 配置
    ├── sw.js                    # 离线缓存
    └── icon.svg                 # 应用图标
```

## 访问地址（启用 Pages 后）

- 喝酒登记：`https://a274311525.github.io/html-tools/drink-log/`
- 装修开支：`https://a274311525.github.io/html-tools/reno-tracker/`

## 系统与数据契约

### 喝酒登记表

- 存储键：`drinkLog.records.v1`（记录）、`drinkLog.people.v1`（人物列表）
- 记录结构：`{ "YYYY-MM-DD": { persons: string[], reason: "自己原因"|"其他原因", note: string } }`
- 日期即主键，同一天一条记录，重复登记覆盖
- 必填：`persons`、`reason`

### 装修开支记录与统计系统

- 存储键：`reno_expenses_v1`（记录）、`reno_categories_v1`（分类）、`reno_theme_v1`（主题）
- 记录结构：`{ id, category, name, amount, date, note, createdAt, updatedAt }`
- 分类结构：`{ key: string, raw: string }`（raw 为颜色值）
- 默认分类：建材采购、人工费用、家具家电、软装装饰、设计费、水电改造、其他杂项

## 本次整理的主要变更（装修系统）

1. 合并重复实现：`renameCategoryInItems` 与 `migrateCategory` 函数体完全相同，统一为 `reassignCategory(fromKey, toKey)`，两处调用同步更新。
2. 调色板去重：`COLOR_PALETTE` 前 7 色与默认分类颜色重复，改为由默认分类色 + 扩展色经 `Set` 去重生成，可选颜色总数与顺序不变。
3. 统一记录字段：`add`、导入清洗、示例数据原先只有 `createdAt`，现统一补齐 `updatedAt`；`update` 保持写入 `updatedAt`。所有记录字段集合一致。
4. 提取硬编码常量：新增 `OTHER_KEY`、`OTHER_COLOR`，替换原先散落多处的 `"其他杂项"` 与 `"#8a8f98"`。
5. PWA 描述去设备化：manifest 的 `description` 由「适配一加 Ace 6T」改为通用描述。

**兼容性**：存储键、字段名与分类 key 均未改动，原有浏览器本地数据无需迁移、不会丢失。

## 关键注意事项

1. 两个页面同属 `a274311525.github.io` 这一 origin，localStorage 空间共享；当前前缀 `drinkLog.*` 与 `reno_*` 不冲突，新增工具必须使用独立前缀。
2. 数据只存各设备浏览器本地，不跨设备同步。装修系统有 JSON 导入导出，喝酒登记表暂无。
3. 目录名与文件名保持 ASCII，避免链接编码问题；每个页面以 `index.html` 作为入口，链接无后缀。
4. 更新文件后手机可能缓存旧版，用版本号查询参数或清缓存验证。
