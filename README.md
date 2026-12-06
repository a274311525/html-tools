# html-tools

手机浏览器直接打开的单文件 HTML 工具集。仓库只需启用一次 GitHub Pages，所有页面通过路径区分。

## 目录结构

```
html-tools/
├── .nojekyll                    # 阻止 Jekyll 处理，空文件
├── README.md                    # 本说明
├── account-manager/
│   └── index.html               # 多平台账号管理系统（内嵌 SheetJS，导出 Excel）
├── drink-log/
│   └── index.html               # 喝酒登记表
├── family-finance/
│   └── index.html               # 家庭收支管理工具
├── family-ledger/
│   └── index.html               # 家庭账本（收支与结余）
├── inventory-management/
│   └── index.html               # 小卖家库存管理系统
├── profit-calculator/
│   └── index.html               # 多平台经营利润计算器
└── reno-tracker/
    ├── index.html               # 装修开支记录与统计系统
    ├── manifest.webmanifest     # PWA 配置
    ├── sw.js                    # 离线缓存
    └── icon.svg                 # 应用图标
```

## 访问地址（启用 Pages 后）

- 账号管理：`https://a274311525.github.io/html-tools/account-manager/`
- 喝酒登记：`https://a274311525.github.io/html-tools/drink-log/`
- 家庭收支管理：`https://a274311525.github.io/html-tools/family-finance/`
- 家庭账本：`https://a274311525.github.io/html-tools/family-ledger/`
- 库存管理：`https://a274311525.github.io/html-tools/inventory-management/`
- 利润计算：`https://a274311525.github.io/html-tools/profit-calculator/`
- 装修开支：`https://a274311525.github.io/html-tools/reno-tracker/`

## 系统与数据契约

### 喝酒登记表

- 存储键：`drinkLog.records.v1`（记录）、`drinkLog.people.v1`（人物列表）
- 记录结构：`{ "YYYY-MM-DD": { persons: string[], reason: "自己原因"|"其他原因", note: string } }`
- 日期即主键，同一天一条记录，重复登记覆盖
- 必填：`persons`、`reason`

### 小卖家库存管理系统

- 存储键：`xiaomai_inventory_v1`（库存状态）
- 单文件、无外部网络依赖，数据只存浏览器本地

### 家庭收支管理工具

- 存储键：`family_finance_v1`（记录）、`family_finance_categories_v1`（收支分类）
- 单文件、无外部网络依赖，数据只存浏览器本地

### 家庭账本

- 存储键：`family-ledger-v1`（记录）、`family-ledger-categories-v1`（收支分类）
- 单文件、无外部网络依赖，数据只存浏览器本地

### 多平台账号管理系统

- 存储键：`mpam_data_v1`（数据）、`mpam_columns_v1`（列定义）、`mpam_col_order_v1`（列顺序）、`mpam_col_widths_v1`（列宽）
- 单文件内嵌 SheetJS（约 934 KB），无外部网络依赖，支持导出 Excel；数据只存浏览器本地

### 多平台经营利润计算器

- 存储键：`profit-calc-v2`（当前）、`profit-calc-data-v1`（旧版迁移读取）
- 单文件、无外部资源依赖；数据只存浏览器本地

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

## 新增 HTML 工具（归入本分组，不建新仓库）

所有 HTML 文档统一放进本仓库，通过子目录区分，**不新增独立分组、不改变现有入口**。步骤：

1. 在本地 `html-tools/` 下建一个 ASCII 子目录，把页面命名为 `index.html`：
   ```
   html-tools/<工具名>/index.html          # 单文件 HTML
   html-tools/<工具名>/icon.svg            # 可选：该工具的附属资源
   ```
   若页面引用了图片/JS/CSS，把这些文件放同一目录并用相对路径引用。
2. 在项目根执行（令牌只走环境变量，不写盘）：
   ```
   GH_TOKEN=<classic PAT> python3 upload_html_tools.py
   ```
   脚本以远端当前 tree 为 `base_tree` 做增量合并：只新增/更新本地文件，**不会删除** `drink-log/`、`reno-tracker/` 或任何其他已有文件；Pages 已启用则跳过配置。
3. 新页面地址：`https://a274311525.github.io/html-tools/<工具名>/`（构建约 1 分钟）。
4. 存储键前缀必须唯一（见注意事项 1），避免同源下互相覆盖。

## 关键注意事项

1. 所有页面同属 `a274311525.github.io` 这一 origin，localStorage 空间共享；当前前缀 `mpam_*`、`drinkLog.*`、`family_finance_*`、`family-ledger-*`、`xiaomai_*`、`profit-calc-*`、`reno_*` 互不冲突，新增工具必须使用独立前缀。
2. 数据只存各设备浏览器本地，不跨设备同步。装修系统有 JSON 导入导出，喝酒登记表暂无。
3. 目录名与文件名保持 ASCII，避免链接编码问题；每个页面以 `index.html` 作为入口，链接无后缀。
4. 更新文件后手机可能缓存旧版，用版本号查询参数或清缓存验证。
5. 上传脚本为增量语义：本地删掉的文件不会从远端删除。若确需从仓库移除某个文件，需在 GitHub 网页手动删除，或用带删除语义的独立操作。
