const NS = 'dsh-session-zones'
const ROUTE = '/api/dsh-session-zones/state'
const CACHE_KEY = 'dsh.session-zones.cache.v1'
const VIEW_KEY = 'dsh.session-zones.view.v1'
// Pre-1.0 development builds used these keys; they are read once so an upgrade
// keeps the cached tree and the collapsed layout, then written under the new
// names only.
const LEGACY_CACHE_KEY = 'dsh.session-groups.cache.v1'
const LEGACY_VIEW_KEY = 'dsh.session-groups.view.v1'

const inject = ['slots', 'sessions', 'workspaces', 'locale', 'remote', 'uiWorkspace', 'contextMenus', 'uiSession', 'uiSession.sessionStatus']

const zh = {
  'footer.label': '分区',
  'footer.native': '原生',
  'footer.toNative': '切换到原生侧栏',
  'footer.toGroups': '切换到分区侧栏',
  'browser.title': '工作区',
  'browser.addWorkspace': '添加工作区',
  'browser.collapseAll': '全部折叠',
  'browser.expandAll': '全部展开',
  'browser.showArchived': '显示已归档',
  'browser.hideArchived': '隐藏已归档',
  'browser.newSession': '新建会话',
  'browser.newSessionInGroup': '在此分区新建对话',
  'browser.workspaceMenu': '工作区操作',
  'browser.rail': '展开侧栏',
  'workspace.newGroup': '新建顶层分区',
  'workspace.newSession': '在此工作区新建对话',
  'workspace.add': '新建分区或对话',
  'panel.search': '搜索会话或分区…',
  'panel.import': '导入',
  'panel.export': '导出',
  'panel.saved': '已同步',
  'panel.saving': '保存中…',
  'panel.offline': '未同步（本地缓存）',
  'panel.stale': '请重启 Desktop 并刷新窗口以加载新版插件（当前只读）',
  'panel.loading': '加载中…',
  'panel.empty': '还没有会话',
  'panel.temp': '临时区',
  'panel.tempWorkspace': '临时区 · {name}',
  'panel.archived': '已归档',
  'group.newChild': '新建子分区',
  'group.add': '新建分区或对话',
  'group.pin': '置顶分区',
  'group.unpin': '取消置顶',
  'group.rename': '重命名分区',
  'group.delete': '删除分区',
  'group.hide': '隐藏文件夹',
  'group.unhide': '取消隐藏',
  'group.hidden': '已隐藏',
  'session.move': '移到分区…',
  'session.unassign': '移出分区',
  'session.more': '更多操作',
  'dialog.newGroup': '新建分区',
  'dialog.newSubgroup': '新建子分区',
  'dialog.renameGroup': '重命名分区',
  'dialog.deleteGroup': '删除分区',
  'dialog.move': '移到分区',
  'dialog.deleteGroupText': '将删除“{name}”及其 {subfolders} 个子文件夹，并归档其中的 {sessions} 个对话。\n文件夹结构无法恢复；归档的对话可在“显示已归档”中查看。',
  'dialog.deleteGroupActiveText': '“{name}”及其子文件夹中有 {active} 个对话正在运行。\n继续会先停止这些对话再归档，然后删除文件夹结构（共 {sessions} 个对话）。',
  'dialog.archiving': '正在归档对话…',
  'action.create': '创建',
  'action.rename': '重命名',
  'action.delete': '删除',
  'action.deleteAndArchive': '删除并归档',
  'action.stopAndArchive': '停止并归档',
  'action.cancel': '取消',
  'action.close': '关闭',
  'toast.conflict': '分区数据已在别处更新，已刷新',
  'toast.imported': '已导入分区数据',
  'toast.invalidImport': '导入文件格式不正确',
  'toast.nameEmpty': '名称不能为空',
  'toast.nameConflict': '同级已有同名分区',
  'toast.actionFailed': '操作失败',
  'toast.notReady': '插件尚未与 Host 同步，请刷新或重启 Desktop 后重试',
  'toast.archiveFailed': '归档失败，文件夹未删除',
  'toast.deleteDone': '已删除文件夹并归档 {n} 个对话',
  'toast.openFailed': '无法打开会话',
  'toast.archivedNotOpenable': '已归档会话不能打开，请先在原生菜单中取消归档',
  'hover.running': '运行中',
  'hover.pending': '等待你的操作',
  'hover.unread': '已完成（未读）',
  'hover.idle': '空闲',
  'hover.archived': '已归档',
  'operate.label': '操作',
  'operate.export': '导出分区结构（备份）',
  'operate.import': '导入分区结构（恢复）…',
  'operate.showHidden': '显示隐藏文件夹',
  'operate.attention': '打开/关闭消息（授权）提示',
  'operate.help': '使用指南',
  'attention.stack': '会话提醒',
  'attention.done': '任务已完成',
  'attention.failed': '任务结束（有错误）',
  'attention.repeat': '该会话在未查看期间结束了 {n} 次任务',
  'attention.approval': '需要你的授权',
  'attention.untitled': '未命名会话',
  'attention.tool': '工具：{name}',
  'attention.toolUnknown': '有工具正在等待授权',
  'attention.approvalReasonUnknown': '该请求没有附带说明，请打开会话查看详情。',
  'attention.command': '等待授权的命令',
  'attention.view': '查看',
  'attention.details': '查看详情',
  'attention.allowOnce': '仅本次允许',
  'attention.answering': '正在提交…',
  'attention.reject': '拒绝',
  'attention.later': '稍后处理（不会拒绝请求）',
  'attention.answerFailed': '授权未生效，该请求可能已失效；请在对话中确认。',
  'attention.notifyDone': '任务已完成',
  'attention.notifyFailed': '任务结束（有错误）',
  'attention.notifyApproval': '需要你的授权',
  'toast.notifyDenied': '系统通知不可用，仍会显示 DSH 内提醒并播放提示音',
  'workspace.menu': '工作区菜单',
  'workspace.newSessionIn': '新建会话：{name}',
  'workspace.addLabel': '添加工作区…',
  'workspace.manage': '管理工作区…',
  'dialog.workspaces': '工作区',
  'dialog.workspacesText': '点击 + 在对应工作区新建会话；点击 ⋯ 可重命名或删除工作区。',
  'dialog.addWorkspace': '添加工作区…',
  'dialog.pickWorkspace': '选择工作区',
  'dialog.pickWorkspaceText': '在哪个工作区新建这个对话？',
  'dialog.importTitle': '导入分区结构',
  'dialog.importText': '将导入 {groups} 个分区、{assignments} 条归组（其中 {unknown} 条指向当前不存在的会话）。\n这会覆盖当前 {currentGroups} 个分区与 {currentAssignments} 条归组；上一份状态会自动保存在 state.prev.json。',
  'dialog.importConfirm': '导入',
  'toast.noWorkspace': '没有可用工作区，请先添加一个',
  'toast.exported': '已导出分区结构',
  'search.count': '{n} 个匹配',
  'search.noMatches': '没有匹配的会话',
  'search.loading': '搜索中…',
  'help.title': '使用指南',
  'help.body': '把侧栏从「工作区 → 会话」改成「分区 → 会话」；未归组会话按工作区放在各自的「临时区」。\n\n• 新建分区：点顶部 +，或任意分区行的 +。\n• 归组：把会话拖到分区行，或用会话行上的文件夹按钮 / 右键「移到分区…」。\n• 移出：拖到所属工作区的「临时区」，或右键「移出分区」。\n• 置顶：分区行的图钉；置顶会话会同时置顶它所在的分区链。\n• 排序：拖动分区或会话行到目标行的上 / 下边缘（出现横线时松手）；把分区拖到另一个分区中间可变成它的子分区。\n• 隐藏文件夹：右键文件夹 →「隐藏文件夹」；在「操作」中切换「显示隐藏文件夹」，再右键隐藏的文件夹可「取消隐藏」。\n• 消息与授权提醒：在「操作」里打开「打开/关闭消息（授权）提示」；后台完成、待授权时会响提示音并弹提醒卡，新完成的未读会话会自动展开所在路径。\n• 删除文件夹：删除文件夹结构并归档其中对话（运行中的会先询问是否停止）；归档对话可在「显示已归档」中恢复。\n• 引用：把会话拖到任意对话输入框，即可插入该会话的引用；拖到右侧栏可在侧栏打开该会话。\n• 搜索：用空格分隔多个关键词，关键词需全部命中，会匹配标题、ID、会话内容与分区名。\n• 备份：右侧「操作」里可导出 / 导入分区结构；升级会自动迁移并保留备份。\n• 原生：底部按钮切回官方侧栏，禁用插件也会恢复官方显示。',
}

const en = {
  'footer.label': 'Zones',
  'footer.native': 'Native',
  'footer.toNative': 'Switch to the native sidebar',
  'footer.toGroups': 'Switch to the zones sidebar',
  'browser.title': 'Workspaces',
  'browser.addWorkspace': 'Add workspace',
  'browser.collapseAll': 'Collapse all',
  'browser.expandAll': 'Expand all',
  'browser.showArchived': 'Show archived',
  'browser.hideArchived': 'Hide archived',
  'browser.newSession': 'New session',
  'browser.newSessionInGroup': 'New session in this zone',
  'browser.workspaceMenu': 'Workspace actions',
  'browser.rail': 'Expand sidebar',
  'workspace.newGroup': 'New top-level zone',
  'workspace.newSession': 'New session in this workspace',
  'workspace.add': 'New zone or session',
  'panel.search': 'Search sessions or zones…',
  'panel.import': 'Import',
  'panel.export': 'Export',
  'panel.saved': 'Synced',
  'panel.saving': 'Saving…',
  'panel.offline': 'Not synced (local cache)',
  'panel.stale': 'Restart Desktop and refresh this window to load the updated plugin (read-only)',
  'panel.loading': 'Loading…',
  'panel.empty': 'No sessions yet',
  'panel.temp': 'Loose',
  'panel.tempWorkspace': 'Loose · {name}',
  'panel.archived': 'Archived',
  'group.newChild': 'New nested zone',
  'group.add': 'New zone or session',
  'group.pin': 'Pin zone',
  'group.unpin': 'Unpin zone',
  'group.rename': 'Rename zone',
  'group.delete': 'Delete zone',
  'group.hide': 'Hide folder',
  'group.unhide': 'Unhide folder',
  'group.hidden': 'Hidden',
  'session.move': 'Move to zone…',
  'session.unassign': 'Remove from zone',
  'session.more': 'More actions',
  'dialog.newGroup': 'New zone',
  'dialog.newSubgroup': 'New nested zone',
  'dialog.renameGroup': 'Rename zone',
  'dialog.deleteGroup': 'Delete zone',
  'dialog.move': 'Move to zone',
  'dialog.deleteGroupText': 'This deletes "{name}" and its {subfolders} nested folders and archives the {sessions} conversations inside.\nThe folder structure cannot be restored; archived conversations remain available under "Show archived".',
  'dialog.deleteGroupActiveText': 'There are {active} running conversations under "{name}" and its nested folders.\nContinue stops and archives them, then deletes the folder structure ({sessions} conversations total).',
  'dialog.archiving': 'Archiving conversations…',
  'action.create': 'Create',
  'action.rename': 'Rename',
  'action.delete': 'Delete',
  'action.deleteAndArchive': 'Delete & archive',
  'action.stopAndArchive': 'Stop & archive',
  'action.cancel': 'Cancel',
  'action.close': 'Close',
  'toast.conflict': 'Zones changed elsewhere; refreshed',
  'toast.imported': 'Zone data imported',
  'toast.invalidImport': 'The imported file is not valid zone data',
  'toast.nameEmpty': 'Name must not be empty',
  'toast.nameConflict': 'A sibling zone already uses that name',
  'toast.actionFailed': 'Action failed',
  'toast.notReady': 'The plugin has not loaded the Host yet; refresh or restart Desktop and retry',
  'toast.archiveFailed': 'Archiving failed; the folder was not deleted',
  'toast.deleteDone': 'Folder deleted and {n} conversations archived',
  'toast.openFailed': 'Could not open the session',
  'toast.archivedNotOpenable': 'Archived sessions cannot be opened; unarchive it from the native menu first',
  'hover.running': 'Running',
  'hover.pending': 'Waiting for you',
  'hover.unread': 'Finished (unread)',
  'hover.idle': 'Idle',
  'hover.archived': 'Archived',
  'operate.label': 'Actions',
  'operate.export': 'Export zones (backup)',
  'operate.import': 'Import zones (restore)…',
  'operate.showHidden': 'Show hidden folders',
  'operate.attention': 'Completion and authorization alerts',
  'operate.help': 'Usage guide',
  'attention.stack': 'Session reminders',
  'attention.done': 'Task complete',
  'attention.failed': 'Task ended with an error',
  'attention.repeat': 'This conversation completed {n} tasks while unread',
  'attention.approval': 'Authorization needed',
  'attention.untitled': 'Untitled conversation',
  'attention.tool': 'Tool: {name}',
  'attention.toolUnknown': 'A tool is waiting for authorization',
  'attention.approvalReasonUnknown': 'This request has no description. Open the conversation for details.',
  'attention.command': 'Command waiting for authorization',
  'attention.view': 'View',
  'attention.details': 'Details',
  'attention.allowOnce': 'Allow once',
  'attention.answering': 'Submitting…',
  'attention.reject': 'Reject',
  'attention.later': 'Later (does not reject the request)',
  'attention.answerFailed': 'The authorization did not take effect; it may have expired. Check the conversation.',
  'attention.notifyDone': 'Task complete',
  'attention.notifyFailed': 'Task ended with an error',
  'attention.notifyApproval': 'Authorization needed',
  'toast.notifyDenied': 'System notifications are unavailable; in-app alerts and sound still work',
  'workspace.menu': 'Workspace menu',
  'workspace.newSessionIn': 'New session: {name}',
  'workspace.addLabel': 'Add workspace…',
  'workspace.manage': 'Manage workspaces…',
  'dialog.workspaces': 'Workspaces',
  'dialog.workspacesText': 'Click + to start a session in that workspace; click ⋯ to rename or delete it.',
  'dialog.addWorkspace': 'Add workspace…',
  'dialog.pickWorkspace': 'Choose a workspace',
  'dialog.pickWorkspaceText': 'Which workspace should this session belong to?',
  'dialog.importTitle': 'Import zones',
  'dialog.importText': 'This will import {groups} zones and {assignments} assignments ({unknown} of them reference sessions that do not exist here).\nIt replaces the current {currentGroups} zones and {currentAssignments} assignments; the previous state is saved automatically as state.prev.json.',
  'dialog.importConfirm': 'Import',
  'toast.noWorkspace': 'No workspace available; add one first',
  'toast.exported': 'Zones exported',
  'search.count': '{n} matches',
  'search.noMatches': 'No matching sessions',
  'search.loading': 'Searching…',
  'help.title': 'Usage guide',
  'help.body': 'Turns the sidebar from "workspace → session" into "zone → session"; unassigned sessions sit in one Loose area per workspace.\n\n• New zone: the + at the top, or the + on any zone row.\n• Assign: drag a session onto a zone, or use the folder button / right-click "Move to zone…".\n• Unassign: drag it to the Loose area of its own workspace, or right-click "Remove from zone".\n• Pin: the pin on a zone row; pinning a session pins the whole zone chain that contains it.\n• Order: drag a zone or session to the top / bottom edge of a target row (release on the line); drop a zone in the middle of another zone to nest it.\n• Hide folder: right-click a folder → "Hide folder"; toggle "Show hidden folders" under Actions, then right-click a hidden folder to "Unhide folder".\n• Completion and authorization alerts: turn on the matching toggle under Actions; background completions and pending approvals chime and show a notice, and a new unread completion opens its folder path.\n• Delete folder: deletes the folder structure and archives its conversations (running ones ask to stop first); archived conversations are available under "Show archived".\n• Reference: drag a session onto any chat input to insert a reference; drop it on the right sidebar to open it there.\n• Search: separate keywords with spaces; every keyword must match title, id, content or a zone name.\n• Backup: export / import under Actions; upgrades migrate automatically and keep backups.\n• Native: the footer button restores the official sidebar; disabling the plugin does the same.',
}

const CSS = `
[data-dsz-entry]{display:flex;align-items:center;flex:0 0 auto;min-width:0}
.dsz-entry-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;box-sizing:border-box;height:32px;max-width:100%;padding:0 10px;border:0.5px solid var(--dsw-alias-border-l4);border-radius:10px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font:inherit;font-size:12px;white-space:nowrap}
.dsz-entry-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsz-entry-btn.is-open{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-state-business-primary,#2477b8)}
.dsz-entry-btn svg{flex:none}
[data-dsz-entry].is-rail{justify-content:center}
[data-dsz-entry].is-rail .dsz-entry-btn{width:32px;padding:0}
.dsz-sync{width:7px;height:7px;border-radius:50%;flex:none;background:var(--dsw-alias-state-success-primary,#2e9e5b)}
.dsz-sync.is-saving{background:var(--dsw-alias-state-warning-primary,#d9a441)}
.dsz-sync.is-error{background:var(--dsw-alias-state-error-primary,#d9534f)}
.dsz-search{display:flex;align-items:center;gap:6px;flex:none;height:30px;margin:0 10px 8px;padding:0 8px;border:0.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);color:var(--dsw-alias-label-secondary)}
.dsz-search input{flex:1;min-width:0;border:0;outline:0;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px}
.dsz-group,.dsz-session{display:flex;align-items:center;gap:6px;border-radius:var(--dsw-radius-sm);cursor:pointer;user-select:none;white-space:nowrap}
.dsz-group{height:30px;font-weight:600}
.dsz-session{min-height:30px;padding-top:2px;padding-bottom:2px;box-sizing:border-box}
.dsz-group:hover,.dsz-session:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsz-session.is-current{background:var(--dsw-alias-interactive-bg-selected,var(--dsw-alias-interactive-bg-hover))}
.dsz-name,.dsz-session-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis}
.dsz-session-title{font-weight:400;font-size:12.5px;color:var(--dsw-alias-label-primary)}
.dsz-session-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
.dsz-session-main .dsz-session-title{flex:none;width:100%}
.dsz-session-snippet{font-size:10.5px;line-height:1.35;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:400}
.dsz-hit{color:var(--dsw-alias-state-business-primary,#2477b8);background:transparent;font-weight:600}
.dsz-count{flex:none;min-width:18px;text-align:right;font-size:11px;color:var(--dsw-alias-label-tertiary)}
.dsz-time{flex:none;font-size:10.5px;color:var(--dsw-alias-label-caption)}
.dsz-resting{display:inline-flex;align-items:center;gap:6px;flex:none}
.dsz-session.is-archived{opacity:.72}
@media (hover:hover){
  .dsz-session:hover .dsz-resting{display:none}
}
/* Touch devices have no hover, so the action strip stays visible and the
   resting strip yields to it. */
@media (hover:none){
  .dsz-group .dsz-actions,.dsz-session .dsz-actions{display:flex}
  .dsz-session .dsz-resting{display:none}
}
.dsz-dot{width:6px;height:6px;border-radius:50%;flex:none;background:var(--dsw-alias-label-tertiary)}
.dsz-dot.is-running{background:var(--dsw-alias-state-business-primary,#247bbf)}
.dsz-dot.is-pending{background:var(--dsw-alias-state-warning-primary,#d9a441)}
.dsz-dot.is-done{background:var(--dsw-alias-state-success-primary,#2e9e5b)}
.dsz-actions{display:none;align-items:center;gap:1px;margin-left:auto}
.dsz-group:hover .dsz-actions,.dsz-session:hover .dsz-actions{display:flex}
.dsz-icon-btn{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0;border:0;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.dsz-icon-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsz-icon-btn.is-danger:hover{color:var(--dsw-alias-state-error-primary,#d9534f)}
.dsz-icon-btn.is-active{color:var(--dsw-alias-state-business-primary,#247bbf)}
.dsz-chevron{flex:none;transition:transform .12s ease}
.dsz-chevron.is-open{transform:rotate(90deg)}
.dsz-empty{padding:18px 10px;text-align:center;color:var(--dsw-alias-label-tertiary);font-size:12px}
.dsz-dialog-mask{position:absolute;inset:0;z-index:5;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(0,0,0,.28)}
.dsz-dialog{display:flex;flex-direction:column;gap:10px;width:100%;max-width:330px;padding:14px;border:0.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-lg);background:var(--dsw-specific-sidebar-fill);box-shadow:0 14px 36px rgba(0,0,0,.26)}
.dsz-dialog-title{font-weight:600;font-size:13px}
.dsz-dialog-text{margin:0;color:var(--dsw-alias-label-secondary);font-size:12.5px;line-height:1.55}
.dsz-dialog-text{white-space:pre-line}
.dsz-help-mask{position:fixed;inset:0;z-index:1050;display:flex;align-items:center;justify-content:center;box-sizing:border-box;padding:clamp(20px,4vw,56px);background:rgba(0,0,0,.52);pointer-events:auto}
.dsz-help-dialog{display:flex;flex-direction:column;gap:16px;box-sizing:border-box;width:min(760px,100%);max-height:calc(100vh - 48px);padding:26px 30px 22px;border:0.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-xl,var(--dsw-radius-lg));background:var(--dsw-specific-sidebar-fill);color:var(--dsw-alias-label-primary);box-shadow:0 24px 72px rgba(0,0,0,.42);outline:none}
.dsz-help-title{flex:none;margin:0;font-size:20px;font-weight:600;line-height:1.4}
.dsz-help-body{flex:1 1 auto;min-height:0;overflow:auto;padding-right:10px;overscroll-behavior:contain;color:var(--dsw-alias-label-secondary);font-size:14px;line-height:1.75;scrollbar-width:thin;scrollbar-color:var(--dsw-alias-border-l2,var(--dsw-alias-border-l4)) transparent}
.dsz-help-body::-webkit-scrollbar{width:8px}
.dsz-help-body::-webkit-scrollbar-track{background:transparent}
.dsz-help-body::-webkit-scrollbar-thumb{border-radius:4px;background:var(--dsw-alias-border-l2,var(--dsw-alias-border-l4))}
.dsz-help-body:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#247bbf);outline-offset:-2px}
.dsz-help-intro{margin:0 0 14px}
.dsz-help-list{margin:0;padding:0 0 0 1.3em}
.dsz-help-list>li{margin:0 0 4px;padding-left:2px}
.dsz-help-list>li::marker{color:var(--dsw-alias-label-tertiary)}
.dsz-help-list>li:last-child{margin-bottom:0}
.dsz-help-actions{display:flex;flex:none;justify-content:flex-end}
.dsz-help-dialog .dsz-help-close{height:36px;padding:0 20px;font-size:14px}
@media (max-width:640px){.dsz-help-mask{align-items:flex-end;padding:12px}.dsz-help-dialog{max-height:calc(100vh - 24px);padding:20px 18px 16px;gap:12px}.dsz-help-title{font-size:18px}.dsz-help-body{font-size:14px}}
.dsz-ws-list{max-height:280px;overflow:auto;display:flex;flex-direction:column;gap:2px;padding:2px;border:0.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md)}
.dsz-ws-item{display:flex;align-items:center;gap:6px;height:32px;padding:0 6px;border-radius:var(--dsw-radius-sm)}
.dsz-ws-item:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsz-ws-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis}
.dsz-dialog-actions{display:flex;justify-content:flex-end;gap:8px}
.dsz-text-input{width:100%;box-sizing:border-box;height:32px;padding:0 8px;border:0.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);outline:none;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px}
.dsz-text-input:focus{border-color:var(--dsw-alias-state-business-primary,#247bbf);box-shadow:0 0 0 1px var(--dsw-alias-state-business-primary,#247bbf)}
.dsz-btn{height:30px;padding:0 12px;border:0.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer;font:inherit;font-size:12.5px}
.dsz-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsz-btn:disabled{opacity:.55;cursor:default}
.dsz-btn.is-primary{border-color:transparent;background:var(--dsw-alias-state-business-primary,#247bbf);color:#fff}
.dsz-btn.is-danger{color:var(--dsw-alias-state-error-primary,#d9534f)}
.dsz-field-error{color:var(--dsw-alias-state-error-primary,#d9534f);font-size:11.5px}
.dsz-move-list{max-height:280px;overflow:auto;display:flex;flex-direction:column;gap:1px;padding:2px;border:0.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md)}
.dsz-move-row{display:flex;align-items:center;gap:6px;height:30px;padding:0 8px;border:0;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer;font:inherit;font-size:12.5px;text-align:left}
.dsz-move-row:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsz-move-row.is-current{background:var(--dsw-alias-interactive-bg-selected,var(--dsw-alias-interactive-bg-hover))}
.dsz-menu{position:fixed;z-index:70;min-width:190px;padding:4px;border:0.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);background:var(--dsw-specific-sidebar-fill);box-shadow:0 10px 28px rgba(0,0,0,.24)}
.dsz-menu-item{display:flex;align-items:center;gap:8px;width:100%;height:30px;padding:0 8px;border:0;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer;font:inherit;font-size:12.5px;text-align:left}
.dsz-menu-item:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsz-menu-item.is-danger{color:var(--dsw-alias-state-error-primary,#d9534f)}
.dsz-menu-item-text{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsz-menu-check{margin-left:12px;flex:none;font-size:11px;color:var(--dsw-alias-label-secondary)}
.dsz-menu-sep{height:1px;margin:4px 6px;background:var(--dsw-alias-border-l4)}
.dsz-toast{position:absolute;left:10px;right:10px;bottom:10px;z-index:8;padding:8px 10px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-label-primary,#222);color:var(--dsw-specific-sidebar-fill,#fff);font-size:12px;text-align:center;box-shadow:0 8px 20px rgba(0,0,0,.2)}
.dsz-browser{position:relative;display:flex;flex-direction:column;flex:1;min-height:0;max-height:100cqh;box-sizing:border-box;color:var(--dsw-alias-label-primary);font-size:13px}
.dsz-bhead{display:flex;align-items:center;gap:4px;flex:none;height:36px;padding:0 2px 0 4px}
.dsz-btitle-btn{display:flex;align-items:center;gap:2px;flex:1;min-width:0;height:28px;padding:0 4px;border:0;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer;font:inherit;font-size:13px;font-weight:600;white-space:nowrap}
.dsz-btitle-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsz-btitle-text{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;text-align:left}
.dsz-bscroll{flex:1;min-height:0;overflow:auto;padding:0 2px 8px}
.dsz-search-count{flex:none;font-size:10.5px;color:var(--dsw-alias-label-tertiary);white-space:nowrap}
.dsz-search-clear{flex:none;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;padding:0;border:0;border-radius:50%;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer}
.dsz-search-clear:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsz-drop-line{position:fixed;z-index:80;height:2px;border-radius:1px;background:var(--dsw-alias-state-business-primary,#2477b8);pointer-events:none;box-shadow:0 0 0 1px var(--dsw-specific-sidebar-fill,transparent)}
.dsz-group.is-drop-into,.dsz-session.is-drop-into{background:var(--dsw-alias-interactive-bg-selected,var(--dsw-alias-interactive-bg-hover));outline:1px dashed var(--dsw-alias-state-business-primary,#2477b8);outline-offset:-1px}
.dsz-group.is-dragging,.dsz-session.is-dragging{opacity:.45}
.dsz-group.is-pressed,.dsz-session.is-pressed,.dsz-group.is-dragging,.dsz-session.is-dragging{cursor:grabbing}
.dsz-group.is-hidden-folder{opacity:.62}
.dsz-hidden-mark{flex:none;padding:0 4px;border:0.5px solid var(--dsw-alias-border-l4);border-radius:6px;color:var(--dsw-alias-label-tertiary);font-size:10px;line-height:16px;font-weight:400}
.dsz-drag-preview{position:fixed;top:0;overflow:hidden;border-radius:var(--dsw-radius-sm);background:var(--dsw-specific-sidebar-fill);pointer-events:none}
.dsz-drag-preview>*{box-sizing:border-box;margin:0;width:100%;height:100%}
.dsz-menu-slot{display:inline-flex;align-items:center;justify-content:center;flex:none}
.dsz-pin-mark{flex:none;color:var(--dsw-alias-label-tertiary)}
.dsz-leading-seat{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;flex:none}
.dsz-trailing{display:inline-flex;align-items:center;gap:2px;flex:none}
.dsz-seat-actions{display:inline-flex;align-items:center;gap:2px;flex:none}
.dsz-hovercard{position:fixed;z-index:75;display:flex;flex-direction:column;gap:6px;box-sizing:border-box;padding:10px 12px;border-radius:var(--dsw-radius-lg);background:var(--dsw-specific-hovercard-fill,rgba(32,32,34,.97));border:0.5px solid var(--dsw-alias-border-l4);box-shadow:0 12px 30px rgba(0,0,0,.28);color:var(--dsw-alias-hovercard-label-primary,#f2f2f2);font-size:12px;line-height:1.5;pointer-events:none}
.dsz-hover-title{font-size:13.5px;font-weight:600;overflow-wrap:break-word;color:var(--dsw-alias-hovercard-label-primary,#f2f2f2)}
.dsz-hover-path{font-size:11.5px;word-break:break-all;color:var(--dsw-alias-hovercard-label-secondary,rgba(242,242,242,.72))}
.dsz-hover-time{font-size:11.5px;color:var(--dsw-alias-hovercard-label-secondary,rgba(242,242,242,.72))}
.dsz-hover-seats{display:flex;flex-direction:column;gap:2px;color:var(--dsw-alias-hovercard-label-secondary,rgba(242,242,242,.72))}
.dsz-hover-status{font-size:11.5px;color:var(--dsw-alias-hovercard-label-tertiary,rgba(242,242,242,.6))}
.dsz-rail{display:flex;align-items:center;justify-content:center;height:100%}
.dsz-toast.is-inline{position:absolute;left:8px;right:8px;bottom:8px}
.dsz-attn-stack{position:fixed;top:16px;right:16px;z-index:1150;display:flex;flex-direction:column;gap:8px;width:min(370px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow-y:auto;box-sizing:border-box;pointer-events:none;scrollbar-width:thin}
.dsz-attn-card{flex:none;box-sizing:border-box;width:100%;padding:11px 12px 11px;border:0.5px solid var(--dsw-alias-border-l2,var(--dsw-alias-border-l4,rgba(127,127,127,.35)));border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-alias-bg-overlay,var(--dsw-specific-sidebar-fill,#242426));color:var(--dsw-alias-label-primary,#eeeeee);box-shadow:0 16px 38px rgba(0,0,0,.32);font-size:12.5px;line-height:1.5;pointer-events:auto;animation:dsz-attn-in .16s ease-out}
.dsz-attn-card.is-approval{border-color:var(--dsw-alias-state-warning-primary,#d9a441);box-shadow:0 16px 38px rgba(0,0,0,.32),0 0 0 1px rgba(217,164,65,.18)}
.dsz-attn-card.is-failed{border-color:var(--dsw-alias-state-error-primary,#d9534f)}
.dsz-attn-head{display:flex;align-items:flex-start;gap:7px;min-width:0}
.dsz-attn-lead{display:inline-flex;flex:none;align-items:center;justify-content:center;width:23px;height:23px;margin-top:1px;border-radius:7px;color:var(--dsw-alias-state-success-primary,#2e9e5b);background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.14)))}
.dsz-attn-lead.is-warning{color:var(--dsw-alias-state-warning-primary,#d9a441);background:rgba(217,164,65,.13)}
.dsz-attn-lead.is-failed{color:var(--dsw-alias-state-error-primary,#d9534f)}
.dsz-attn-heading{flex:1;min-width:0}
.dsz-attn-title{font-size:12.5px;font-weight:600;line-height:19px;color:var(--dsw-alias-label-primary,#eeeeee)}
.dsz-attn-session{font-size:12.5px;line-height:18px;color:var(--dsw-alias-label-primary,#eeeeee);overflow-wrap:anywhere}
.dsz-attn-time{flex:none;margin-top:2px;font-size:10.5px;line-height:16px;color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary,#999));white-space:nowrap}
.dsz-attn-close{display:inline-flex;flex:none;align-items:center;justify-content:center;width:22px;height:22px;margin:-2px -3px 0 0;padding:0;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary,#999));cursor:pointer}
.dsz-attn-close:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.16));color:var(--dsw-alias-label-primary,#eee)}
.dsz-attn-meta{margin-top:5px;font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary,#aaa);overflow-wrap:anywhere}
.dsz-attn-reason{margin-top:7px;padding:7px 8px;border:0.5px solid var(--dsw-alias-border-l4,rgba(127,127,127,.24));border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1,rgba(127,127,127,.12)));color:var(--dsw-alias-label-primary,#eee);font-size:12px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere;max-height:120px;overflow-y:auto;scrollbar-width:thin}
.dsz-attn-command{margin:6px 0 0;padding:7px 8px;border:0.5px solid var(--dsw-alias-border-l4,rgba(127,127,127,.24));border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-base,#1c1c1d));color:var(--dsw-alias-label-primary,#eee);font:11.5px/1.5 var(--dsw-font-mono,ui-monospace,SFMono-Regular,Consolas,monospace);white-space:pre-wrap;word-break:break-all;max-height:108px;overflow-y:auto;scrollbar-width:thin}
.dsz-attn-error{margin-top:6px;font-size:11.5px;line-height:17px;color:var(--dsw-alias-state-error-primary,#d9534f)}
.dsz-attn-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px;margin-top:9px}
.dsz-attn-btn{box-sizing:border-box;height:28px;padding:0 10px;border:0.5px solid var(--dsw-alias-border-l2,var(--dsw-alias-border-l4,rgba(127,127,127,.4)));border-radius:var(--dsw-radius-md,8px);background:transparent;color:var(--dsw-alias-label-primary,#eee);cursor:pointer;font:inherit;font-size:12px;line-height:26px;white-space:nowrap}
.dsz-attn-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.16))}
.dsz-attn-btn:disabled{opacity:.55;cursor:default}
.dsz-attn-btn.is-primary,.dsz-attn-btn.is-allow{border-color:transparent;background:var(--dsw-alias-state-business-primary,#247bbf);color:#fff}
.dsz-attn-btn.is-primary:hover,.dsz-attn-btn.is-allow:hover{filter:brightness(1.08);background:var(--dsw-alias-state-business-primary,#247bbf)}
.dsz-attn-btn.is-danger{color:var(--dsw-alias-state-error-primary,#d9534f)}
.dsz-attn-btn:focus-visible,.dsz-attn-close:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#247bbf);outline-offset:1px}
@keyframes dsz-attn-in{from{opacity:0;transform:translateY(-5px)}to{opacity:1;transform:translateY(0)}}
@media (prefers-reduced-motion:reduce){.dsz-attn-card{animation:none}}
.dsz-attn-stack:empty{display:none}
`

function apply(ctx) {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'session-zones: dictionaries')
  installStyles(ctx)
  const t = (() => {
    try { return ctx.locale.bind(NS) } catch { return key => (zh[key] ?? key) }
  })()
  const attention = createAttentionController(ctx, {
    text: t,
    native: createAttentionDesktopBridge(),
  })
  ctx.effect(() => attention.start(), 'session-zones: attention controller')
  const help = createHelpStore()
  const mode = createModeStore()
  const bridge = {
    active: false,
    state: null,
    move: null,
    openMove: null,
    newGroup: null,
    newSession: null,
  }
  const Browser = makeBrowser(ctx, bridge, attention, help)
  let disposeBrowser = null

  const syncBrowser = () => {
    const groupMode = mode.getSnapshot() === 'group'
    if (groupMode && disposeBrowser === null) {
      try {
        disposeBrowser = ctx.slots.inject('sidebar.workspaces', () => ctx.slots.register({
          name: 'sidebar.workspaces',
          id: 'session-zones-browser',
          priority: -100,
          locale: NS,
        }, Browser))
      } catch (error) {
        console.warn('[session-zones] cannot mount inline browser:', error)
      }
    } else if (!groupMode && disposeBrowser !== null) {
      const dispose = disposeBrowser
      disposeBrowser = null
      try { dispose() } catch (error) { console.warn('[session-zones] cannot unmount inline browser:', error) }
    }
  }

  ctx.effect(() => {
    syncBrowser()
    const unsubscribe = mode.subscribe(syncBrowser)
    return () => {
      unsubscribe()
      if (disposeBrowser !== null) {
        const dispose = disposeBrowser
        disposeBrowser = null
        try { dispose() } catch (error) { console.warn('[session-zones] cannot unmount inline browser:', error) }
      }
    }
  }, 'session-zones: inline browser mode')

  try {
    const AttentionOverlay = createAttentionOverlay(ctx, attention)
    ctx.slots.inject('shell.overlay', () => ctx.slots.register({
      name: 'shell.overlay',
      id: 'session-zones.attention',
      order: 900,
      locale: NS,
    }, AttentionOverlay))
  } catch (error) {
    console.warn('[session-zones] cannot mount attention overlay:', error)
  }

  try {
    const HelpOverlay = createHelpOverlay(help)
    ctx.slots.inject('shell.overlay', () => ctx.slots.register({
      name: 'shell.overlay',
      id: 'session-zones.help',
      order: 890,
      locale: NS,
    }, HelpOverlay))
  } catch (error) {
    console.warn('[session-zones] cannot mount usage guide overlay:', error)
  }

  ctx.effect(() => {
    try {
      return ctx.contextMenus.register({
        id: 'session-zones.move-menu',
        target: 'session',
        order: 550,
        resolve: (target) => {
      if (!bridge.active || bridge.state === null) return []
      const actions = []
      const assigned = bridge.state.assignments[target.sessionId]
      if (assigned !== undefined) {
        actions.push({
          id: 'session-zones.unassign',
          label: t('session.unassign'),
          separatorBefore: true,
          run: () => { if (typeof bridge.move === 'function') bridge.move(target.sessionId, null) },
        })
      }
      actions.push({
        id: 'session-zones.move',
        label: t('session.move'),
        separatorBefore: assigned === undefined,
        run: () => {
          if (typeof bridge.openMove === 'function') bridge.openMove(target.sessionId, target.displayTitle)
        },
      })
      return actions
        },
      })
    } catch (error) {
      console.warn('[session-zones] cannot register move menu:', error)
      return () => {}
    }
  }, 'session-zones: move menu contribution')

  ctx.effect(() => {
    try {
      return ctx.contextMenus.register({
        id: 'session-zones.workspace-menu',
        target: 'workspace',
        order: 550,
        resolve: (workspace) => {
          if (!bridge.active || workspace === null || workspace === undefined) return []
          return [
            {
              id: 'session-zones.workspace-new-group',
              label: t('workspace.newGroup'),
              separatorBefore: true,
              run: () => { if (typeof bridge.newGroup === 'function') bridge.newGroup(null) },
            },
            {
              id: 'session-zones.workspace-new-session',
              label: t('workspace.newSession'),
              run: () => { if (typeof bridge.newSession === 'function') bridge.newSession(workspace.workspaceId) },
            },
          ]
        },
      })
    } catch (error) {
      console.warn('[session-zones] cannot register workspace menu:', error)
      return () => {}
    }
  }, 'session-zones: workspace menu contribution')

  ctx.effect(() => {
    try {
      return ctx.contextMenus.register({
        id: 'session-zones.zone-menu',
        target: 'dsh-session-zone',
        order: 550,
        resolve: (zone) => {
          if (!bridge.active || bridge.state === null || zone === null || zone === undefined) return []
          const group = bridge.state.groups.find(candidate => candidate.id === zone.groupId)
          if (!group) return []
          const hiddenRoot = hiddenGroupRoot(
            bridge.state.groups,
            bridge.state.hiddenGroupIds ?? [],
            group.id,
          )
          const pinned = (bridge.state.pinnedGroupIds ?? []).includes(group.id)
          const actions = [
            {
              id: 'session-zones.zone-new-group',
              label: t('group.newChild'),
              separatorBefore: true,
              run: () => { if (typeof bridge.newGroup === 'function') bridge.newGroup(group.id) },
            },
            {
              id: 'session-zones.zone-new-session',
              label: t('browser.newSessionInGroup'),
              run: () => { if (typeof bridge.newSessionInGroup === 'function') bridge.newSessionInGroup(group.id) },
            },
            {
              id: 'session-zones.zone-pin',
              label: t(pinned ? 'group.unpin' : 'group.pin'),
              separatorBefore: true,
              run: () => { if (typeof bridge.toggleGroupPin === 'function') bridge.toggleGroupPin(group.id) },
            },
            {
              id: 'session-zones.zone-rename',
              label: t('group.rename'),
              run: () => { if (typeof bridge.renameGroup === 'function') bridge.renameGroup(group.id) },
            },
          ]
          if (hiddenRoot !== null) {
            actions.push({
              id: 'session-zones.zone-unhide',
              label: t('group.unhide'),
              separatorBefore: true,
              run: () => { if (typeof bridge.unhideGroup === 'function') bridge.unhideGroup(group.id) },
            })
          } else {
            actions.push({
              id: 'session-zones.zone-hide',
              label: t('group.hide'),
              separatorBefore: true,
              run: () => { if (typeof bridge.hideGroup === 'function') bridge.hideGroup(group.id) },
            })
          }
          actions.push({
            id: 'session-zones.zone-delete',
            label: t('group.delete'),
            separatorBefore: true,
            run: () => { if (typeof bridge.deleteGroup === 'function') bridge.deleteGroup(group.id) },
          })
          return actions
        },
      })
    } catch (error) {
      console.warn('[session-zones] cannot register zone menu:', error)
      return () => {}
    }
  }, 'session-zones: zone menu contribution')

  const Entry = makeEntry(ctx, mode)
  ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
    name: 'sidebar.footer.action',
    id: 'session-zones',
    order: 120,
    locale: NS,
  }, Entry))
}

function installStyles(ctx) {
  ctx.effect(() => {
    if (document.querySelector('style[data-dsz-style]')) return () => {}
    const element = document.createElement('style')
    element.setAttribute('data-dsz-style', '')
    element.textContent = CSS
    document.head.appendChild(element)
    return () => { element.remove() }
  }, 'session-zones: styles')
}

function translator(t) {
  return (key, params) => {
    let text = typeof t === 'function' ? t(key, params) : (zh[key] ?? key)
    if (text === undefined || text === null) text = zh[key] ?? key
    if (params && typeof text === 'string') {
      for (const [name, value] of Object.entries(params)) text = text.split('{' + name + '}').join(String(value))
    }
    return text
  }
}

function makeEntry(ctx, mode) {
  return function SessionGroupsEntry({ wide, t }) {
    const current = useSyncExternalStore(mode.subscribe, mode.getSnapshot)
    const groupMode = current === 'group'
    const tt = useMemo(() => translator(t), [t])
    const label = groupMode ? tt('footer.native') : tt('footer.label')
    const title = groupMode ? tt('footer.toNative') : tt('footer.toGroups')

    return h('div', { className: 'dsz-entry' + (wide ? '' : ' is-rail'), 'data-dsz-entry': '' },
      h('button', {
        type: 'button',
        className: 'dsz-entry-btn' + (groupMode ? ' is-open' : ''),
        title,
        'aria-label': title,
        'aria-pressed': groupMode,
        onClick: () => mode.set(groupMode ? 'native' : 'group'),
      }, h(IconTree, { size: 16 }), wide ? h('span', null, label) : null),
    )
  }
}

function createModeStore() {
  // Startup always enters the grouped sidebar. The footer switch only changes
  // the current page session; a reload starts grouped again.
  let mode = 'group'
  const listeners = new Set()
  return {
    getSnapshot: () => mode,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set: (next) => {
      const normalized = next === 'group' ? 'group' : 'native'
      if (normalized === mode) return
      mode = normalized
      const view = loadView()
      saveView({ ...view, mode })
      for (const listener of [...listeners]) {
        try { listener() } catch (error) { console.warn('[session-zones] mode listener failed:', error) }
      }
    },
  }
}

function createHelpStore() {
  let open = false
  const listeners = new Set()
  const set = (next) => {
    const normalized = next === true
    if (normalized === open) return
    open = normalized
    for (const listener of [...listeners]) {
      try { listener() } catch (error) { console.warn('[session-zones] help listener failed:', error) }
    }
  }
  return {
    getSnapshot: () => open,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set,
  }
}

function NameDialog({ tt, title, initial, submitLabel, validate, onSubmit, onCancel }) {
  const [value, setValue] = useState(initial ?? '')
  const [error, setError] = useState('')
  const submit = () => {
    const message = validate(value)
    if (message) { setError(message); return }
    onSubmit(normalizeName(value))
  }
  return h(DialogShell, { title, onCancel },
    h('input', {
      className: 'dsz-text-input',
      autoFocus: true,
      value,
      onChange: event => { setValue(event.target.value); setError('') },
      onKeyDown: event => {
        if (event.key === 'Enter') submit()
        if (event.key === 'Escape') onCancel()
      },
    }),
    error ? h('div', { className: 'dsz-field-error' }, error) : null,
    h('div', { className: 'dsz-dialog-actions' },
      h('button', { type: 'button', className: 'dsz-btn', onClick: onCancel }, tt('action.cancel')),
      h('button', { type: 'button', className: 'dsz-btn is-primary', onClick: submit }, submitLabel),
    ),
  )
}

function ConfirmDialog({ tt, title, message, confirmLabel, danger, onConfirm, onCancel }) {
  return h(DialogShell, { title, onCancel },
    h('p', { className: 'dsz-dialog-text' }, message),
    h('div', { className: 'dsz-dialog-actions' },
      h('button', { type: 'button', className: 'dsz-btn', onClick: onCancel }, tt('action.cancel')),
      h('button', {
        type: 'button',
        className: 'dsz-btn ' + (danger ? 'is-danger' : 'is-primary'),
        onClick: onConfirm,
      }, confirmLabel),
    ),
  )
}

function ActionConfirmDialog({ tt, title, message, busyMessage, confirmLabel, danger, onConfirm, onCancel }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const confirm = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const failure = await onConfirm()
      if (failure) {
        setError(failure)
        setBusy(false)
      }
    } catch {
      setError(tt('toast.actionFailed'))
      setBusy(false)
    }
  }
  const cancel = () => { if (!busy) onCancel() }
  return h(DialogShell, { title, onCancel: cancel },
    h('p', { className: 'dsz-dialog-text' }, message),
    busy ? h('p', { className: 'dsz-dialog-text' }, busyMessage) : null,
    error ? h('div', { className: 'dsz-field-error' }, error) : null,
    h('div', { className: 'dsz-dialog-actions' },
      h('button', { type: 'button', className: 'dsz-btn', disabled: busy, onClick: cancel }, tt('action.cancel')),
      h('button', {
        type: 'button',
        className: 'dsz-btn ' + (danger ? 'is-danger' : 'is-primary'),
        disabled: busy,
        onClick: confirm,
      }, confirmLabel),
    ),
  )
}

function MoveDialog({ tt, forest, currentGroupId, onPick, onCancel }) {
  const flat = useMemo(() => flattenForest(forest), [forest])
  return h(DialogShell, { title: tt('dialog.move'), onCancel },
    h('div', { className: 'dsz-move-list' },
      h('button', {
        type: 'button',
        className: 'dsz-move-row' + (currentGroupId === null ? ' is-current' : ''),
        onClick: () => onPick(null),
      }, tt('panel.temp')),
      flat.map(item => h('button', {
        key: item.id,
        type: 'button',
        className: 'dsz-move-row' + (currentGroupId === item.id ? ' is-current' : ''),
        style: { paddingLeft: (8 + item.depth * 14) + 'px' },
        onClick: () => onPick(item.id),
      }, item.name)),
    ),
    h('div', { className: 'dsz-dialog-actions' },
      h('button', { type: 'button', className: 'dsz-btn', onClick: onCancel }, tt('action.cancel')),
    ),
  )
}

function WorkspacesDialog({ tt, workspaces, onNewSession, onAdd, onMenu, onCancel }) {
  return h(DialogShell, { title: tt('dialog.workspaces'), onCancel },
    h('p', { className: 'dsz-dialog-text' }, tt('dialog.workspacesText')),
    h('div', { className: 'dsz-ws-list' },
      workspaces.map(workspace => h('div', { key: workspace.workspaceId, className: 'dsz-ws-item' },
        h(IconFolder, { size: 15 }),
        h('span', { className: 'dsz-ws-name', title: workspace.path }, workspace.title),
        h(IconButton, {
          label: tt('browser.newSession'),
          icon: h(IconPlus, { size: 14 }),
          onClick: () => onNewSession(workspace.workspaceId),
        }),
        h(IconButton, {
          label: tt('browser.workspaceMenu'),
          icon: h(IconMore, { size: 14 }),
          onClick: (event) => onMenu(workspace, event.currentTarget),
        }),
      )),
    ),
    h('div', { className: 'dsz-dialog-actions' },
      h('button', { type: 'button', className: 'dsz-btn', onClick: onCancel }, tt('action.cancel')),
      h('button', { type: 'button', className: 'dsz-btn is-primary', onClick: onAdd }, tt('dialog.addWorkspace')),
    ),
  )
}

function PickWorkspaceDialog({ tt, workspaces, onPick, onCancel }) {
  return h(DialogShell, { title: tt('dialog.pickWorkspace'), onCancel },
    h('p', { className: 'dsz-dialog-text' }, tt('dialog.pickWorkspaceText')),
    h('div', { className: 'dsz-move-list' },
      workspaces.map(workspace => h('button', {
        key: workspace.workspaceId,
        type: 'button',
        className: 'dsz-move-row',
        title: workspace.path,
        onClick: () => onPick(workspace.workspaceId),
      }, h(IconFolder, { size: 14 }), h('span', { className: 'dsz-ws-name' }, workspace.title))),
    ),
    h('div', { className: 'dsz-dialog-actions' },
      h('button', { type: 'button', className: 'dsz-btn', onClick: onCancel }, tt('action.cancel')),
    ),
  )
}

function HelpDialog({ tt, onClose }) {
  const dialogRef = useRef(null)
  const closeRef = useRef(null)
  const lines = String(tt('help.body') ?? '').split(/\n+/).map(line => line.trim()).filter(Boolean)
  const [lead, ...items] = lines
  useEffect(() => {
    const previous = document.activeElement
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key !== 'Tab') return
      const root = dialogRef.current
      if (!root) return
      const items = root.querySelectorAll('button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')
      if (items.length === 0) {
        event.preventDefault()
        root.focus()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && (document.activeElement === first || document.activeElement === root)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    closeRef.current?.focus()
    return () => {
      window.removeEventListener('keydown', onKey)
      if (previous && typeof previous.focus === 'function') previous.focus()
    }
  }, [onClose])
  return h('div', {
    className: 'dsz-help-mask',
    'data-dsz-help-mask': '',
    onMouseDown: event => { if (event.target === event.currentTarget) onClose() },
  },
    h('div', {
      ref: dialogRef,
      className: 'dsz-help-dialog',
      role: 'dialog',
      'aria-modal': true,
      'aria-labelledby': 'dsz-help-title',
      tabIndex: -1,
    },
      h('h2', { id: 'dsz-help-title', className: 'dsz-help-title' }, tt('help.title')),
      h('div', {
        className: 'dsz-help-body',
        role: 'region',
        'aria-labelledby': 'dsz-help-title',
        tabIndex: 0,
      },
        lead ? h('p', { key: 'lead', className: 'dsz-help-intro' }, lead) : null,
        items.length > 0
          ? h('ul', { key: 'items', className: 'dsz-help-list' },
            items.map((line, index) => h('li', { key: index }, line.replace(/^•\s*/, ''))))
          : null,
      ),
      h('div', { className: 'dsz-help-actions' },
        h('button', {
          ref: closeRef,
          type: 'button',
          className: 'dsz-btn is-primary dsz-help-close',
          onClick: onClose,
        }, tt('action.close')),
      ),
    ),
  )
}

function createHelpOverlay(help) {
  return function SessionZonesHelpOverlay({ t }) {
    const tt = useMemo(() => translator(t), [t])
    const open = useSyncExternalStore(help.subscribe, help.getSnapshot)
    const close = useCallback(() => help.set(false), [help])
    if (!open) return null
    return h(HelpDialog, { tt, onClose: close })
  }
}

function DialogShell({ title, children, onCancel }) {
  return h('div', {
    className: 'dsz-dialog-mask',
    onMouseDown: event => { if (event.target === event.currentTarget) onCancel() },
  },
    h('div', { className: 'dsz-dialog', role: 'dialog', 'aria-modal': true, 'aria-label': title },
      h('div', { className: 'dsz-dialog-title' }, title),
      children,
    ),
  )
}

function RowMenu({ x, y, items, onClose }) {
  useEffect(() => {
    const onDown = (event) => {
      if (event.target.closest?.('[data-dsz-menu]')) return
      onClose()
    }
    const onKey = (event) => { if (event.key === 'Escape') onClose() }
    const timer = setTimeout(() => document.addEventListener('mousedown', onDown), 0)
    window.addEventListener('keydown', onKey)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const left = Math.max(8, Math.min(x, window.innerWidth - 210))
  const top = Math.max(8, Math.min(y, window.innerHeight - items.length * 31 - 16))
  return h('div', {
    className: 'dsz-menu',
    'data-dsz-menu': '',
    style: { left: left + 'px', top: top + 'px' },
  }, items.map((item, index) => item.separator
    ? h('div', { key: 'sep' + index, className: 'dsz-menu-sep' })
    : h('button', {
      key: item.label + index,
      type: 'button',
      className: 'dsz-menu-item',
      onClick: () => { onClose(); item.onSelect() },
    },
      h('span', { className: 'dsz-menu-item-text' }, item.label),
      item.checked ? h('span', { className: 'dsz-menu-check' }, '✓') : null)))
}

function IconButton({ label, icon, onClick, danger, active }) {
  return h('button', {
    type: 'button',
    className: 'dsz-icon-btn' + (danger ? ' is-danger' : '') + (active ? ' is-active' : ''),
    title: label,
    'aria-label': label,
    onClick: (event) => { event.stopPropagation(); onClick(event) },
  }, icon)
}

function buildCatalog(wsSnap, sessSnap) {
  const archived = new Set(wsSnap.archivedSessionIds ?? [])
  const pinned = new Map((wsSnap.pinnedSessionIds ?? []).map((id, index) => [id, index]))
  const ids = new Set()
  const workspaceOf = new Map()
  for (const workspace of wsSnap.items ?? []) {
    for (const sessionId of workspace.sessionIds) {
      ids.add(sessionId)
      workspaceOf.set(sessionId, workspace.workspaceId)
    }
  }
  for (const sessionId of archived) ids.add(sessionId)
  const rows = []
  for (const sessionId of ids) {
    const row = sessSnap.byId[sessionId]
    if (!row || row.origin === 'subagent') continue
    const current = (row.retainedBy?.mainView ?? 0) > 0
    if (row.blank && !current) continue
    rows.push({
      id: sessionId,
      title: row.displayTitle || row.title || sessionId,
      cwd: typeof row.cwd === 'string' ? row.cwd : '',
      updatedAt: row.updatedAt ?? 0,
      running: row.running === true,
      archived: archived.has(sessionId),
      pinned: pinned.has(sessionId),
      pinnedRank: pinned.get(sessionId) ?? Number.POSITIVE_INFINITY,
      current,
      blank: row.blank === true,
      workspaceId: workspaceOf.get(sessionId),
    })
  }
  return rows
}

function sortRows(rows, orderIndex) {
  rows.sort((left, right) => {
    if (left.pinnedRank !== right.pinnedRank) return left.pinnedRank - right.pinnedRank
    if (orderIndex) {
      const leftRank = orderIndex.has(left.id) ? orderIndex.get(left.id) : -1
      const rightRank = orderIndex.has(right.id) ? orderIndex.get(right.id) : -1
      if (leftRank !== rightRank) return leftRank - rightRank
    }
    if (left.updatedAt !== right.updatedAt) return right.updatedAt - left.updatedAt
    return left.title.localeCompare(right.title, 'zh')
  })
  return rows
}

/** Turn a stored container order into a lookup map for sortRows. */
function orderIndex(list) {
  if (!Array.isArray(list) || list.length === 0) return null
  return new Map(list.map((id, position) => [id, position]))
}

function flattenForest(forest) {
  const flat = []
  const walk = (node, depth) => {
    flat.push({ id: node.group.id, name: node.group.name, depth })
    for (const child of node.children) walk(child, depth + 1)
  }
  for (const root of forest) walk(root, 0)
  return flat
}

function relativeTime(timestamp) {
  if (!timestamp) return ''
  const delta = Date.now() - timestamp
  if (delta < 60_000) return 'now'
  if (delta < 3_600_000) return Math.floor(delta / 60_000) + 'm'
  if (delta < 86_400_000) return Math.floor(delta / 3_600_000) + 'h'
  if (delta < 2_592_000_000) return Math.floor(delta / 86_400_000) + 'd'
  return new Date(timestamp).toLocaleDateString()
}

const LEGACY_KEYS = {
  [CACHE_KEY]: LEGACY_CACHE_KEY,
  [VIEW_KEY]: LEGACY_VIEW_KEY,
}

function readStorage(key) {
  const candidates = LEGACY_KEYS[key] === undefined ? [key] : [key, LEGACY_KEYS[key]]
  for (const candidate of candidates) {
    try {
      const raw = localStorage.getItem(candidate)
      if (raw !== null) return JSON.parse(raw)
    } catch {
      // Fall through to the next candidate; unreadable storage means no cache.
    }
  }
  return null
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage may be unavailable or full; the Host file is authoritative.
  }
}

function loadView() {
  const raw = readStorage(VIEW_KEY)
  const view = raw && typeof raw === 'object' ? raw : {}
  return {
    collapsed: view.collapsed && typeof view.collapsed === 'object' ? view.collapsed : {},
    pinned: view.pinned === true,
    mode: view.mode === 'group' ? 'group' : 'native',
    showArchived: view.showArchived === true,
    showHidden: view.showHidden === true,
  }
}

function saveView(view) {
  writeStorage(VIEW_KEY, {
    collapsed: view.collapsed ?? {},
    pinned: view.pinned === true,
    mode: view.mode === 'group' ? 'group' : 'native',
    showArchived: view.showArchived === true,
    showHidden: view.showHidden === true,
  })
}

function loadCache() {
  const raw = readStorage(CACHE_KEY)
  if (!raw) return null
  const checked = validateState(raw)
  return checked.ok ? checked.state : null
}

function saveCache(state) {
  writeStorage(CACHE_KEY, {
    version: state.version ?? STATE_VERSION,
    revision: state.revision ?? 0,
    groups: state.groups,
    assignments: state.assignments,
    pinnedGroupIds: state.pinnedGroupIds ?? [],
    hiddenGroupIds: state.hiddenGroupIds ?? [],
    sessionOrder: state.sessionOrder ?? {},
    updatedAt: state.updatedAt ?? 0,
  })
}

function svg(paths, size, className) {
  return h('svg', {
    viewBox: '0 0 24 24',
    width: size || 16,
    height: size || 16,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    className,
    'aria-hidden': true,
  }, paths.map((path, index) => h('path', { key: index, d: path })))
}

function IconTree(props) {
  return svg(['M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z', 'M9 13h6'], props.size, props.className)
}

function IconFolder(props) {
  return svg(['M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z'], props.size, props.className)
}

function IconFolderPlus(props) {
  return svg(['M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z', 'M12 10v6', 'M9 13h6'], props.size, props.className)
}

function IconChevron(props) {
  return svg(['m9 6 6 6-6 6'], props.size, props.className)
}

function IconChevronDown(props) {
  return svg(['m6 9 6 6 6-6'], props.size, props.className)
}

function IconPlus(props) {
  return svg(['M12 5v14', 'M5 12h14'], props.size, props.className)
}

function IconEdit(props) {
  return svg(['M4 20h4l10-10-4-4L4 16Z', 'm14 6 4 4'], props.size, props.className)
}

function IconTrash(props) {
  return svg(['M4 7h16', 'M10 11v6', 'M14 11v6', 'M6 7l1 13h10l1-13', 'M9 7V4h6v3'], props.size, props.className)
}

function IconMore(props) {
  return svg(['M6 12h.01', 'M12 12h.01', 'M18 12h.01'], props.size, props.className)
}

function IconArchive(props) {
  return svg(['M4 7h16v3H4z', 'M6 10v9h12v-9', 'M10 14h4'], props.size, props.className)
}

function IconPin(props) {
  return svg(['M9 4h6l-1 6 3 2v2H7v-2l3-2z', 'M12 14v6'], props.size, props.className)
}

function IconSearch(props) {
  return svg(['M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14Z', 'm16 16 4 4'], props.size, props.className)
}

function IconClose(props) {
  return svg(['M6 6l12 12', 'M18 6 6 18'], props.size, props.className)
}

function IconDownload(props) {
  return svg(['M12 4v10', 'm8 10 4 4 4-4', 'M5 19h14'], props.size, props.className)
}

function IconUpload(props) {
  return svg(['M12 20V10', 'm8 14 4-4 4 4', 'M5 5h14'], props.size, props.className)
}

function IconSliders(props) {
  return svg(['M4 7h9', 'M17 7h3', 'M15 5v4', 'M4 17h3', 'M11 17h9', 'M11 15v4'], props.size, props.className)
}
