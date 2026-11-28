# 会话分区（Session Zones）

把 DeepSeek Harness 的左侧栏从「工作区 → 会话」改成「工作区 → 任意层级分区 → 会话」。

分区是**纯显示层的归类**：不改会话日志、`cwd`、工作区注册表、`AGENTS.md`，也不进入模型上下文，不消耗 token。

## 使用

1. 启动后侧栏默认就是分区视图；底部按钮显示「原生」，点一下回到官方列表，再点「分区」切回来。
2. 工作区行（如 `dsh工作区`）右侧 `+` 或右键 → 「新建顶层分区 / 在此工作区新建对话」。
3. 分区行右侧 `+` → 「新建子分区 / 在此分区新建对话」；`+` 左边的图钉按钮置顶该分区。
4. 会话行：点击打开；悬停出现「移到分区 / 更多操作」；「更多操作」与右键都是官方菜单（重命名、置顶、分叉、复制 Session ID、在应用中打开、归档）。
5. 也可以把会话直接拖到分区行上归组，拖到「临时区」移出分区。
6. 搜索框按标题、Session ID 或会话内容匹配（内容匹配 250 ms 防抖）。
7. 「已归档」区块只在存在归档会话且打开筛选时出现；分区行悬停仍可新建、改名、删除。

「临时区」是未归组会话的虚拟位置，不需要创建。删除一个分区会连同其子分区一起删除，**里面的会话统一回到临时区，不会被删除**。

启动布局固定为：工作区行展开、所有分区折叠、临时区展开。手动展开只在当前页面有效，重新启动会回到这个布局。

## 与官方侧栏的融合

分区视图接管侧栏列表区域，但尽量沿用官方实现，避免出现「功能更少的复制品」：

- **行座位**：从 slot ledger 读取并挂载官方 `sidebar.session.row.leading`（空闲时的前置装饰）、`sidebar.session.row.trailing`（时间后的图标）、`sidebar.workspaces.session.row.action`（行尾悬停按钮，含官方置顶/归档与 `dsh-cost-meter` 的费用角标）。每个座位单独隔离，单个占用者出错只丢那个装饰。
- **悬停卡**：停留 800 ms 后显示标题、工作目录、相对时间、`sidebar.session.row.hover` 的占用者（如费用明细）与状态行。
- **状态灯**：待交互、运行中、完成未读使用官方 `useSessionStatus`，与官方行一致（有这些状态时占用前置 16 px 单元格，空闲时才挂座位）。
- **菜单**：右键与「…」调用官方 `ctx.contextMenus`；本插件只追加「移到分区… / 移出分区」与工作区的「新建顶层分区 / 在此工作区新建对话」。

## 数据

- 分区与归组关系：`$DSH_HOME/storages/dsh-session-zones/state.json`，由 Host 半原子写入（临时文件 + rename），带 `revision` 乐观锁，多窗口并发时后写者收到 409 后整体刷新，不会静默覆盖。
- 分区置顶：同一文件内的 `pinnedGroupIds`。置顶一级分区排在第一位；置顶二级及更深分区排在其同级首位；置顶某个会话会自动置顶它所在的整条分区链。
- 折叠状态：浏览器 `localStorage['dsh.session-zones.view.v1']`，只影响当前窗口。
- 顶部按钮可导入 / 导出 JSON；损坏的状态文件会被改名备份成 `state.corrupt-<时间戳>.json` 并以空状态继续，不影响启动。

从 1.0 以前的开发版升级时，会一次性读取旧目录 `storages/dsh-session-groups/` 下的状态文件与旧的 `localStorage` 键，旧文件保持原样，之后只写新位置。

## 冲突与安全

- 只在「分区」模式下注册 `sidebar.workspaces`；切到「原生」或禁用插件会立刻释放，官方浏览器原样回来。
- 不写全局 CSS，样式都限定在 `dsz-` 前缀的类名下，颜色全部走主题变量。
- 单个行座位、整个列表、整个入口都有 ErrorBoundary，异常只显示提示，不会破坏侧栏或阻塞启动。
- Host 路由不可用时自动退回 localStorage 缓存，面板仍可用。
- 已知限制：`sidebar.session.row.hover` 用插件自绘的卡片承载（官方 HoverCard 组件未随包导出），外观接近但不完全相同。

## 兼容

- DSH Desktop `>=0.2.2-rc.5 <0.3.0`（开发与验收版本 `0.2.2-rc.5`）。
- 依赖官方客户端服务 `ctx.slots`、`ctx.sessions`、`ctx.workspaces`、`ctx.locale`、`ctx.uiWorkspace`、`ctx.contextMenus`。
- 行座位桥读取的是 slot ledger 的内部形状；DSH 升级若改变它，表现是行内装饰消失（有兜底，不会崩溃）。
- 与 `dsh-better-workspace` 互斥：两者都占用 `sidebar.workspaces`，不要同时启用。

## 卸载

设置 → 插件 → 停用或卸载 `dsh-session-zones`。分区数据保留在 `$DSH_HOME/storages/dsh-session-zones/`，彻底清除时手动删除该目录即可，不影响任何会话。
