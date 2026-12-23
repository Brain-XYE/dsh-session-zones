<div align="center">

<img src="icon.svg" width="76" height="76" alt="Session Zones">

# dsh-session-zones

**给 DeepSeek Harness 侧栏加上可任意嵌套的会话分区。**

显式分组，不动你的标题 · 保留原生行、菜单与行内座位 · 一键切回官方列表

[![ci](https://github.com/Brain-XYE/dsh-session-zones/actions/workflows/ci.yml/badge.svg)](https://github.com/Brain-XYE/dsh-session-zones/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-2477b8.svg)](LICENSE)
[![DSH](https://img.shields.io/badge/DSH-0.3.0--rc.2-2477b8.svg)](#兼容性)
[![依赖](https://img.shields.io/badge/runtime%20dependencies-0-2e9e5b.svg)](package.json)

[English](README.md) · 简体中文

</div>

![侧栏结构](assets/sidebar-structure.svg)

> 这是结构示意图，不是截图 —— 想看清真实效果，装上一次最快。

## 为什么做这个

DeepSeek Harness 里每个会话属于一个工作区，而工作区只有一层。一个工作区里攒到
四十个会话，侧栏就变成一堵没有结构的墙。常见的两种解法都不太合适：

- **多建工作区**：工作区就是真实目录，`cwd`、文件沙箱和 `AGENTS.md` 指令链都跟着它走，
  而且已有会话**无法迁移**到新工作区。适合互相独立的代码仓库，不适合在同一个项目里分
  「CSAPP / 数据结构 / 数电」。
- **把会话改名成 `文件夹/主题`**：便宜，但标题本身变成了结构；谁改一次标题，归类就散了；
  而且没法留一个空文件夹等下周再用。

这个插件给出第三种答案：**分区（zone）**。分区是纯粹的界面元数据 —— 名字、父级、顺序、
是否置顶 —— 再配一张 `sessionId → zoneId` 的映射。会话保持原标题，工作区保持原目录，
分区可以嵌套、可以置顶、可以留空、可以改名删掉、可以整份导出，全程不碰任何会话日志。

## 与 `dsh-better-workspace` 的关系（重要）

这个项目是直接受
[`KannaKuron/dsh-better-workspace`](https://github.com/KannaKuron/dsh-better-workspace)
启发做出来的。它率先证明了一件事：第三方插件可以占用侧栏唯一的
`sidebar.workspaces` 槽位，同时仍然让官方行继续可用。**这个可发现的模式归功于它的作者**；
本项目没有复制它的源码，它的许可与功能范围属于它自己。

我们明确借鉴了两个接缝，并且都用上了：

1. **从 slot ledger 复挂官方行座位。** 替换 `sidebar.workspaces` 的浏览器无法渲染官方
   子槽位（那些槽位由声明者独占）。从 `ctx.slots.entries(name)` 读出占用者、连同它们
   自己的 `inject` 面一起挂载，就能恢复官方装饰，也包括**别的插件**贡献的装饰。
   实现见 [`src/seats.mjs`](src/seats.mjs)。
2. **用官方 `ctx.contextMenus` 追加菜单项，而不是自己画一套。** 原生动作保持原生实现，
   官方以后新增的菜单项也会自动出现。

其余设计我们**故意没有照搬**：

| | dsh-session-zones | dsh-better-workspace |
| --- | --- | --- |
| 分组来源 | 一个状态文件里的显式 `groups` + `assignments` | 会话/工作区标题里的 `/` 分段 |
| 标题 | 从不修改 | 会被改写成分组结构 |
| 层级 | 一棵显式树，任意深度 | 磁盘嵌套 × 标题分段，两层正交 |
| 空分区 | 天然支持，不需要标记 | 需要「声明分组」机制 |
| 身份 | 稳定的 zone id，改名不影响归属 | 分组身份就是标题字符串 |
| 同步 | Host JSON + revision 乐观锁，可导出导入 | 由标题推导，没有第二份数据 |
| 范围 | 树、置顶、搜索、归档筛选、导入导出 | 另含外观主题、批量选择、21 种语言 |

如果你想要标题即分组、可换主题配色、批量移动和更庞大的功能面，请用
`dsh-better-workspace`；如果你想要一个小而可预测、分组时不动你数据的插件，用这个。
**两者都占用 `sidebar.workspaces`，只能同时启用一个。**

## 功能

| | |
| --- | --- |
| **可嵌套分区** | 最深 32 层；从分区行的 `+`、标题栏 `+` 或工作区菜单创建。空分区也是一等公民。 |
| **级联置顶** | 一级分区置顶后排在顶层首位；嵌套分区置顶后排在同级首位；置顶某个会话会自动置顶它所在的整条分区链。置顶行始终排在同级未置顶行之前。 |
| **全局单树 + 按工作区的临时区** | 有多个工作区时，分区仍然只有一棵树。未归组会话按工作区恢复为各自的临时区，并标出工作区名；用户自己新建、名字也叫「临时区」的文件夹仍是普通分区。点击工作区标题可打开菜单：新建会话、添加 / 管理工作区。 |
| **拖动排序** | 把会话拖到另一会话行的上 / 下半部即插到该位置（可跨分区）；把分区拖到另一分区行的上 / 下边缘可同级排序并移动父级，拖到中间则成为它的子分区。插入线、虚线落点提示清晰可见。 |
| **拖去引用或打开** | 会话行携带官方 `application/x-dsh-session` 拖拽数据：把会话拖到对话输入框即插入会话引用，拖到右侧栏则在侧栏打开。拖拽预览与官方一致，为不透明圆角行。 |
| **原生行** | 从 slot ledger 复挂 `sidebar.session.row.leading` / `trailing` 与 `sidebar.workspaces.session.row.action` 的占用者，官方置顶/归档按钮、定时任务角标、`dsh-cost-meter` 的费用角标都能继续显示。 |
| **原生菜单** | 会话与文件夹的右键、会话 `…` 和工作区管理里的 `⋯` 都打开真正的 `ctx.contextMenus`；文件夹目标提供新建子分区、新建会话、置顶、重命名、隐藏和删除。 |
| **隐藏文件夹** | 右键文件夹 →「隐藏文件夹」隐藏整个分支（包括其中会话），不迁移也不归档。在「操作」→「显示隐藏文件夹」打开后，隐藏分支会在侧栏原位显示，右键它可「取消隐藏」。 |
| **删除即归档** | 删除文件夹会删掉文件夹结构，并通过 DSH 官方归档接口归档其中的对话。有运行中的对话会先询问是否停止；只有全部归档成功后才删除文件夹。 |
| **悬停卡** | 停留 800 ms 后显示标题、工作目录、相对时间、`sidebar.session.row.hover` 的占用者（费用明细）与状态行。 |
| **关键词搜索** | 空格分隔多个关键词（全部命中）同时匹配标题、Session ID、会话内容与分区名；标题/ID 即时，内容约 250 ms 后出现并在标题下显示摘要。 |
| **归档筛选与备份** | 不离开树就能处理归档会话；「操作」菜单导入 / 导出分区结构，导入前有预览，Host 自动保留上一份 `state.prev.json`。 |
| **内置帮助** | 「操作」菜单里附带一份精简使用指南，不必另翻文档。 |
| **一键切回** | 底部按钮释放槽位注册，官方浏览器原样回来；禁用插件效果相同。 |
| **安全的状态** | 原子写入、`revision` 乐观锁（落后方收到 409 后刷新）、坏文件隔离、Host 路由不可用时只读缓存。 |
| **升级安全** | Host 状态带版本号并自动迁移（v1 → v2）；自动保留多份带时间戳备份和 `state.prev.json`，坏文件自动从最近有效备份恢复，旧客户端不能写入新状态，Host 未加载时面板保持只读。不需要用户提前导出。 |

## 安装

要求：DeepSeek Harness Desktop `0.2.2-rc.5` 或更新版本（已在 `0.3.0-rc.2` 实测）；运行它的机器上 Node 22+。

### 用发布包（推荐）

1. 从 [Releases](https://github.com/Brain-XYE/dsh-session-zones/releases) 下载
   `dsh-session-zones-1.2.0.tgz`。
2. 解压到一个长期保留的目录，例如 `%USERPROFILE%\dsh-plugins\dsh-session-zones`。
   压缩包解开是 `package/` 目录，**那个含 `package.json` 的目录**才是插件目录。
3. 在 DSH 里打开 **设置 → 插件**，添加本地插件/包，选中该目录。
4. 按 `Ctrl+Shift+R` 重载窗口。Host 半要等下次 Desktop 启动才加载，若树没出现就重启一次。
5. 侧栏会自动切到分区视图；底部按钮此时显示「原生」，随时可以切回去。

### 从源码

```bash
git clone https://github.com/Brain-XYE/dsh-session-zones.git
```

然后同样通过 **设置 → 插件** 添加这个目录。插件管理器是**链接**目录而不是复制，
所以改完 `npm run build`、刷新窗口即可生效。

### 从 1.0 以前的开发版升级

如果你装过 `@local/dsh-session-groups`，请先卸载那个 bundle：两个 bundle 不能同时占用
`sidebar.workspaces`。分区数据不会丢 —— 插件会自动读取旧的
`storages/dsh-session-groups/state.json`，迁移并写入新位置。详见
[CHANGELOG.md](CHANGELOG.md)。

## 使用

- **工作区**：点标题栏里的「工作区」按钮：可在任意工作区新建会话、添加工作区，
  或打开工作区管理（新建会话、添加、官方的重命名/删除菜单）。
- **新建**：标题栏 `+` 新建顶层分区；分区行的 `+` 提供「新建子分区 / 在此分区新建对话」。
  在分区里新建会话会使用当前会话所在的工作区；有多个工作区时会让你选择。
- **归组**：把会话拖到分区行，或用行内文件夹按钮 / 右键「移到分区…」。拖到所属工作区的「临时区」即移出。
- **置顶**：分区行上的图钉按钮；置顶是分层的，一级排工作区首位，嵌套排同级首位。
- **改名 / 删除**：悬停或右键分区行。删除分区会删掉该分区及所有子分区的结构，并把里面的会话通过
  DSH 官方归档接口归档，**不会删除任何会话**。若有运行中的对话，会先询问是否停止并归档。
- **隐藏 / 取消隐藏**：右键分区行 →「隐藏文件夹」；在「操作」→「显示隐藏文件夹」打开后，隐藏分支会在原位显示，右键它可「取消隐藏」。
- **排序**：把会话拖到另一会话行的上/下半部即插到该位置（跨分区时同时改归属）；
  把分区拖到另一分区行的上/下边缘可同级排序并移动父级，拖到中间则成为它的子分区。
  虚线框表示「放到里面」，2px 横线表示插入位置。
- **引用**：把会话拖到任意对话输入框即可插入该会话的引用；拖到右侧栏可在侧栏打开该会话。
- **查找**：用空格分隔多个关键词，全部命中才显示；同时匹配标题、Session ID、内容和
  分区名。标题/ID 即时，内容约 250 ms 后出现并在标题下显示摘要。
- **归档**：标题栏「显示已归档」会加一个扁平归档区；归档动作仍由官方菜单执行。
- **备份 / 帮助**：标题栏最右的「操作」菜单可导出 / 导入与 Host 相同的 JSON
  （导入前有预览），以及打开内置使用指南。

启动布局是确定的：每个工作区的临时区展开，所有分区与归档区折叠。手动展开只在当前窗口有效。

## 明确不做

- 不改会话/工作区标题，也没有「标题语法」。
- 不跨工作区搬会话，不改 `cwd`。
- 不带主题系统、Emoji 图标、批量选择。
- 不做跨设备同步；状态文件是本地的。

## 数据与隐私

分区只存一个文件：

```
$DSH_HOME/storages/dsh-session-zones/state.json     # 默认 ~/.dsh/…
```

内容只有分区名、父子关系、顺序、置顶顺序、隐藏分区 id、`sessionId → zoneId` 映射以及可选的
`sessionOrder` 手动排序表。没有对话正文、没有文件路径、没有凭据。

- 写入是原子的（`tmp` + `rename`）且串行；落后的写入者收到 `409` 后刷新，而不是覆盖。
- 坏文件会被改名成 `state.corrupt-<时间戳>.json`；Host 会从最近的有效时间戳备份（或 `state.prev.json`）自动恢复，没有备份时才以空状态启动，不会卡住 DSH。
- Host 在替换状态文件前会把它复制成 `state.prev.json`，并在 `backups/` 保留带时间戳的副本（保留最近 12 份），不需要手动操作。
- Host 读取到旧版（1.0–1.1.1）的 v1 状态时自动迁移为 v2，原有分组、归组、置顶和顺序都会保留。
- 窗口里有 `localStorage` 缓存（`dsh.session-zones.cache.v1` 与 `.view.v1`），
  Host 路由抖动时树还在。
- 卸载不会删状态文件；想彻底清空就删掉那个目录。

## 兼容性

| 面 | 状态 |
| --- | --- |
| DSH Desktop `0.3.0-rc.2` | 已测（当前基线） |
| DSH Desktop `0.2.2-rc.5` | 已测（上一基线） |
| DSH Desktop `0.2.2-rc.5` – `0.3.x` | 范围内；中间版本未逐个实测 |
| DSH `0.4.x` | 超出范围 —— 需重新核对槽位契约 |
| 拖到输入框引用 / 拖到右侧栏打开 | 遵循官方 `application/x-dsh-session` 契约；输入框引用目标需要 DSH 0.3.0-alpha.1+ |
| Node | ≥ 22（客户端是普通 ES2020 级 JavaScript） |
| `dsh-cost-meter` | 可共存：行内费用角标（`row.action`）+ 悬停卡费用明细 |
| `dsh-all-usage`、`dshmarket` | 无槽位重叠，可共存 |
| `dsh-better-workspace` | **冲突** —— 两者都占 `sidebar.workspaces` |

插件是「降级而不是崩溃」：某个槽位或服务消失时，相关装饰或功能安静地消失，
而「原生」按钮永远能把官方侧栏找回来。

## 故障排查

| 现象 | 原因 / 处理 |
| --- | --- |
| 底部没有「分区」按钮 | bundle 没启用，或窗口用了缓存：先 `Ctrl+Shift+R`，再重启 Desktop。 |
| 有按钮，但侧栏没变 | 另一个 bundle 正占着 `sidebar.workspaces`（例如 `dsh-better-workspace`）。禁用它再刷新。 |
| 安装后侧栏是空的 | Host 半还没加载，重启 Desktop。 |
| 显示「未同步」 | Host 路由不可达，或 Host 半比客户端旧。重启 Desktop 加载新版 Host 后再刷新窗口；在此之前面板是只读的。 |
| 改动后置顶丢了 | 1.0.0 已修；从任意 0.1.x 升级。 |
| 每个工作区各有一个临时区 | 1.2.0 起恢复为按工作区显示；用户自己新建的同名文件夹仍是普通分区。 |
| 树里少了会话 | 子智能体会话按要求隐藏；归档会话需要打开「显示已归档」；隐藏文件夹需要打开「显示隐藏文件夹」；未注册工作区的会话在兜底临时区。 |
| 想重来 | 关闭 DSH 后删除 `$DSH_HOME/storages/dsh-session-zones/`。 |

## 开发

零依赖、无打包器、无需安装：

```bash
npm run verify    # build + 语法检查 + 单元测试 + smoke 测试
```

| 命令 | 作用 |
| --- | --- |
| `npm run build` | 把 `src/*` 拼成 `lib/client.js` |
| `npm run check` | 对两个产物跑 `node --check` |
| `npm test` | 纯模型 27 例 + Host 路由 8 例 |
| `npm run smoke` | Module Loader 注册检查 + 用 hook 垫片真渲染，并检查会话拖拽、按工作区的临时区、文件夹右键菜单与隐藏文件夹默认状态 |

客户端是手写的 classic script，通过 `window.__ModuleLoader__` 注册，只 `require('react')`。
CI 会重新构建，并检查提交的 `lib/client.js` 与 `src/` 是否一致。

动 slot 桥或状态协议之前请先读 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)；
提交 PR 前请读 [`CONTRIBUTING.md`](CONTRIBUTING.md)。

## 路线图

- 批量选择与移动。
- 快捷键（`Mod+K` 搜索、`Mod+O` 添加工作区）。
- 添加工作区走官方目录选择流。
- 一个小设置卡（行内座位兼容、密度、归档可见性）。
- 更多语言（目前 `en` 与 `zh`）。

## 参与

欢迎 issue 与 PR。请阅读 [`CONTRIBUTING.md`](CONTRIBUTING.md) 与
[`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md)。安全问题请走
[`SECURITY.md`](SECURITY.md)，不要开公开 issue。

## 许可

[MIT](LICENSE) © 2026 Brain-XYE

## 致谢

- [`KannaKuron/dsh-better-workspace`](https://github.com/KannaKuron/dsh-better-workspace)
  —— 证明了侧栏可以不 fork DSH 就能扩展，并给出了本项目赖以成立的 slot-ledger
  与 context-menu 两个接缝。
- DeepSeek Harness 团队：`@deepseek-ai/dsh-client-ui-workspace` 把槽位契约写得很清楚，
  兼容浏览器才有可能。
