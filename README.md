# 招聘助手 × boss-cli（macOS Safari 能力包 + 纯静态展示工作台）

专配 **WorkBuddy / 千问办公 / 豆包工作 / Claude Code / Codex** 等带浏览器分屏模式的桌面 Agent 设计：
- **左边 Agent 对话框**：由你熟悉的 AI 工具调用内置 Skill 与本地 `boss` CLI 操控本机 Safari（读未读、拉取推荐/精选牛人、转存 Boss 在线简历、归档本地 PDF 简历、经确认后发消息/打招呼）。
- **右边浏览器**：打开**纯静态只读工作台**（`desk/dist/index.html`，无守护进程、无端口、无后端）。数据在构建时打包成 `data.js`，双击 HTML 即可离线查看，专注宽屏展示 **多来源统计、岗位+来源双标签、差异化筛选、只读阶段看板、内嵌 PDF 跳页查看、Boss 在线简历本地存档**。

---

## 新电脑一键安装（macOS，零 DSH、零编译、约 3 秒）

打开新 Mac 的「终端」，粘贴执行这一条命令即可（自动准备 Node 22、安装 `boss` 与 `boss-desk`、同步 `boss-safari-recruiter` Skill、并在桌面生成「启动招聘助手.command」双击图标；新电脑初始化数据为空）：

```bash
curl -fsSL https://raw.githubusercontent.com/sudo-zz/bosss/main/install.sh | bash
```

### 首次使用（3 步）
1. **开启 Safari 自动化权限（仅需一次）**：
   - Safari → **设置（⌘,）→ 高级** → 勾选「显示网页开发者功能」
   - 顶部菜单 **开发** → 勾选「允许来自 Apple 事件的 JavaScript」
2. **在 Safari 登录 Boss 直聘招聘端**：https://www.zhipin.com/web/chat/index
3. **生成并打开静态工作台**：在仓库根目录执行 `npm run static:build && npm run static:open`，浏览器会直接打开 `desk/dist/index.html`。之后每次数据更新只需 `npm run rebuild`（重新打包 `data.js`）再刷新页面。

---

## 核心能力

- **纯 Safari 驱动（`boss` CLI）**：使用 macOS AppleScript 驱动本机日常 `Safari.app`，复用真实登录态，无 Chrome/Puppeteer 依赖；所有对外写操作默认 dry-run，必须明确确认并加 `--confirm` 才执行，且内置每日配额与最小写间隔。
- **多来源筛选与双标签**：支持 `消息列表`（`message`）、`推荐牛人`（`recommend`）、`精选牛人`（`featured`）三类来源（不含「最新」），按岗位 × 来源实时统计与差异化筛选，每位候选人同时展示 **岗位标签 + 来源标签**。
- **内嵌 PDF 查看器（本地存储 + 跳页）**：将候选人 PDF 简历放入 `~/.boss-cli/resumes/pdf/<姓名>.pdf`，工作台自动识别并支持内嵌预览、页码输入/`P1..PN` 快捷跳转（`#page=N`）与评估页点击跳页。
- **Boss 在线简历本地存档**：Agent 调用 `boss action resume` 或 `boss preview --tab recommend|featured` 自动将在线简历转存为 `~/.boss-cli/resumes/online/<姓名>.json` 与 `.md`，后续离线零额度查看。
- **零依赖静态交付**：`npm run rebuild` 把台账、评分、在线简历、PDF 索引导出成 `data.js`，前端 JS/CSS 内联进单个 `index.html`，资源走相对路径，`file://` 双击即可用；PDF/头像通过 `desk/dist/media` 软链读取 `~/.boss-cli/`，不复制、不污染仓库。

---

## 面试工作台（综合评分 / 面试出题 / 腾讯会议面试分析）

三个能力共用一份「人才档案」，落在 `~/.boss-cli/talent/<姓名>.json`，页面在顶部第三个标签「面试工作台」。

| 能力 | 你要做的 | 我会做的 |
| --- | --- | --- |
| **综合多角度评分** | 「给杜鹏做综合评估」 | 读简历 + 岗位 JD，按岗位维度逐项打分并写明依据，汇总总分与评级，给出优势、风险与约面建议 |
| **根据面试人出题** | 「根据杜鹏出面试题」 | 按维度生成题目、考察意图、好的回答应覆盖的要点、追问与难度，附出题依据 |
| **腾讯会议面试分析** | 「分析一下杜鹏的面试」 | 用 tmeet 按姓名定位录制，读取逐字稿/纪要，按面试维度打分并给出结论、疑点与后续动作 |

对应命令：

```bash
# 导出分析上下文（简历 + JD + 维度预设 + 现有档案）
node scripts/talent.mjs context --name 杜鹏

# 提交分析结果（内部会做 schema 校验，非法数据不会写盘）
node scripts/talent.mjs save-assessment --name 杜鹏 --file /tmp/a.json
node scripts/talent.mjs save-questions  --name 杜鹏 --file /tmp/q.json
node scripts/talent.mjs save-meeting    --name 杜鹏 --file /tmp/m.json --transcript /tmp/raw.md

# 腾讯会议：先找录制，再取逐字稿
node scripts/talent.mjs meeting-search --query 杜鹏
node scripts/talent.mjs meeting-fetch  --name 杜鹏 --record-file-id <文件ID> --action transcript

node scripts/talent.mjs list          # 档案概览
```

评分维度按岗位走预设（讲解员 / 新媒体运营 / AI 应用开发 / 通用），满分合计 100，
与看板规则初筛分共用同一套维度 key，方便横向对照。

---

## 简历入库工作流（静态架构）

新增候选人不需要打开 BOSS，直接把材料发到对话里即可：

| 你发来的内容 | 处理方式 |
| --- | --- |
| PDF 简历 | PDFKit 抽文本 → 版式解析 → 归档 `~/.boss-cli/resumes/pdf/<姓名>.pdf` |
| 简历截图（PNG/JPG/WEBP） | macOS Vision 本地 OCR → 结构化解析 → 原图存 `~/.boss-cli/.cache/resume-screenshots/` |
| 文字描述（身高 / 专业 / 城市 / 薪资…） | 写入台账 `facts.manualNote`，同时作为一句话摘要与筛选依据 |

一条命令完成入库 + 页面数据刷新：

```bash
# 入库（可一次传多个文件，PDF 与截图可混着来）
node scripts/import-resume.mjs <文件...> --job 讲解员 --desc "165cm / 播音主持 / 上海 / 可现场面试"

# 只重新打包前端数据包（秒级，不动 JS/CSS）
node scripts/build-static.mjs --data-only

# 或者一步到位：台账 → 流水线 → 数据包
npm run rebuild
```

「简单数据库」就是本机 JSON，前端永远只读，因此不需要并发控制：

| 层 | 文件 | 作用 |
| --- | --- | --- |
| 主台账 | `~/.boss-cli/tracker.json` | 唯一事实来源，Agent 写入 |
| 看板流水线 | `web/pipeline.json` | 由 `web/build.mjs` 从台账 + 评分生成 |
| 静态数据包 | `desk/dist/data.js` | 前端只读快照，`index.html` 同目录加载 |

---

## 测试

```bash
npm test              # 全量（110 个用例）
npm run test:talent   # 只跑人才档案核心库
```

覆盖：人才档案核心逻辑（评分汇总 / 评级 / 校验 / 合并）、简历解析器健壮性与本机存档基线、
岗位规则打分自洽性、静态数据包字段完整性、前端筛选与排序回归。

---

## 本地数据目录规范（`~/.boss-cli/`）

本仓库不包含任何候选人隐私数据，所有招聘数据仅保存在使用者本机（详见 [`skills/boss-safari-recruiter/references/data-spec.md`](skills/boss-safari-recruiter/references/data-spec.md)）：

| 路径 | 说明 |
| --- | --- |
| `~/.boss-cli/tracker.json` | 候选人台账（推荐用 `boss tracker upsert` 维护） |
| `~/.boss-cli/resumes/pdf/` | 候选人附件 PDF 简历（内嵌 PDF 查看器直接读取） |
| `~/.boss-cli/resumes/online/` | Boss 在线简历本地 JSON/MD 存档（离线零额度查看） |
| `~/.boss-cli/sourcing/` | 推荐牛人 / 精选牛人拉取快照 |
| `~/.boss-cli/eval/data.json` | 「面试评估」模块深度评估数据（可选） |
| `~/.boss-cli/avatars/` | 候选人头像缓存 |
| `~/.boss-cli/jd/` | 岗位 JD 缓存 |

---

## 常用 `boss` CLI 命令（供 Agent 调用）

```bash
boss doctor --json                                                              # 体检 Safari 权限与登录态
boss positions --json                                                           # 查看在招岗位
boss jd "<岗位名称>" --refresh --json                                            # 拉取岗位 JD
boss inspect-unread --max 60 --pause-every 25 --json                            # 拟人化巡检未读消息
boss recommend "<岗位>" --tab recommend --limit 20 --sync-tracker --json        # 拉取推荐牛人并入库
boss recommend "<岗位>" --tab featured --limit 20 --sync-tracker --json         # 拉取精选牛人并入库
boss preview "<姓名>" --tab featured --job "<岗位>" --json                       # 读取并转存推荐/精选在线简历
boss chat "<姓名>" --strict --json && boss action resume --json                 # 读取并转存聊天页在线简历
boss tracker upsert --name "<姓名>" --job "<岗位>" --source message --stage shortlisted --score 85 --summary "..." --reason "..." --json
boss send --to "<姓名>" --strict -t "<文案>" --confirm --json                    # 经人工确认后发消息
boss greet "<姓名>" --tab featured --job "<岗位>" --confirm --json               # 经人工确认后打招呼
```

## 本地开发与发版

```bash
npm install && npm --prefix desk install
npm run desk              # 编译并启动 http://127.0.0.1:7788
npm run desk:dev          # 前端开发热更新（Vite 5173）
npm run release:pack      # 打包零隐私 macOS 发行包到 ./release/
```
