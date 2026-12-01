# AI Cost Radar — 自动化 LLM API 定价目录与成本计算器

> **零外部依赖 · 每日全自动抓数 · 自带「生产—质检」双校验熔断 · Programmatic SEO + GEO (`llms.txt` + JSON-LD) · 免费部署到 Cloudflare Pages / Vercel / GitHub Pages**

本项目将「微工具（互动成本计算器）」与「结构化垂直数据目录（460+ 实时模型定价 + 10 个厂商独立对比页）」二合一，专门设计为 **7×24 自动更新、低维护复利** 的数字资产模板。

---

## 核心架构（生产—质检—发布闭环）

1. **数据采集层 (`scripts/fetch-models.mjs`)**
   - 直接请求 OpenRouter 公开接口（`https://openrouter.ai/api/v1/models`，无需 API Key），标准化 460+ 个模型的输入/输出/3:1 混合每百万 Token 价格、上下文窗口、Vision/Tools/Reasoning 能力，写入暂存文件 `data/models.candidate.json`。
2. **质检与熔断层 (`scripts/qa-gate.mjs`)**
   - 独立校验候选数据：模型总数下限（默认 ≥150）、禁止负数/`NaN` 价格、禁止免费模型比例异常飙升（防上游故障把价格全标为 `$0`）、**单次更新模型数骤降超过 30% 自动触发熔断**（退出码 `2`，保留上一份线上 `data/models.json` 不被覆盖）。
   - 校验通过后自动计算 Diff（新增/下架/降价/涨价），写入 `data/changelog.json` 与 `data/snapshots/YYYY-MM-DD.json`。
3. **静态站 + SEO/GEO 生成层 (`scripts/build-site.mjs`)**
   - `dist/index.html`：交互式月度/年度 API 成本计算器（支持多模型对比、预设方案、Prompt Cache 命中率调节、自动算省钱比例）+ 可搜索/筛选/排序的完整模型目录 + `SoftwareApplication` / `Dataset` / `FAQPage` JSON-LD 结构化数据 + 暗黑/浅色主题切换。
   - `dist/providers/*.html`：为 OpenAI、Anthropic、Google、DeepSeek、Qwen、Meta Llama、xAI、Mistral 等主要厂商批量生成独立静态对比页（服务端直出完整 HTML 表格，爬虫无需执行 JS 即可索引）。
   - `dist/llms.txt`、`dist/sitemap.xml`、`dist/robots.txt`、`dist/data/models.json`：面向搜索引擎与 AI 搜索引用（GEO）的标准化入口。

---

## 本地运行与测试

```bash
# 一键执行：抓取最新价格 -> QA 熔断校验 -> 生成 dist/ 静态站
node scripts/pipeline.mjs

# 运行自动化测试（含熔断保护验证）
node tests/pipeline.test.mjs

# 本地 127.0.0.1 预览生成的静态站
node scripts/serve-dist.mjs
```

---

## 3 分钟免费上线（推荐 Cloudflare Pages）

1. 在 GitHub 新建一个仓库，把本目录（`ai-cost-radar/`）全部代码推上去。
2. 仓库里已内置 [`.github/workflows/daily-update.yml`](.github/workflows/daily-update.yml)：每天 UTC 06:00 自动运行 `pipeline.mjs` + `tests/pipeline.test.mjs`，如果上游数据异常会直接熔断并让 Action 报红，绝不污染线上站点；正常更新则自动 commit 并触发部署。
3. 打开 **Cloudflare Pages**（或 Vercel）→ `Connect to Git` → 选择该仓库：
   - **Build command**: 留空（或填 `node scripts/pipeline.mjs`）
   - **Build output directory**: `dist`
4. 上线拿到域名后，把 `config/site.config.json` 里的 `site.baseUrl` 改成你的正式域名（让 `sitemap.xml`、`canonical` 和 `llms.txt` 全部指向正式地址），并提交到 Google Search Console 与 Bing Webmaster Tools。

---

## 变现配置与季度维护

- **联盟营销（Affiliate CTA）**：直接修改 `config/site.config.json` 里的 `site.affiliateCta.url`（例如替换成你的 OpenRouter / 云厂商 / AI 网关推广链接），下次自动构建即全站生效。
- **季度人工校准（每季度约 1–2 小时）**：
  - 检查 Google Search Console 哪些长尾词（如 `deepseek api cost calculator`、`claude sonnet pricing`）有展示量，据此扩充厂商页或计算器预设；
  - 检查 `data/changelog.json` 与 GitHub Actions 执行记录，确认数据源与熔断阈值依然匹配市场变化。
