// ui.js — 全部中文文案（T）+ 无框架 DOM 小工具 + 共享小部件。
// 切换语言/替换文案只改这里的 T；其它模块不得硬编码中文界面文字。
import { icons } from './icons.js';

/* ------------------------------------------------------------------ */
/* 文案                                                                */
/* ------------------------------------------------------------------ */
export const T = {
  brand: 'Originluna PM',
  brandSub: '项目看板',
  // 全局
  appTitle: 'Originluna PM · 项目看板',
  navDashboard: '仪表盘',
  navProjects: '项目',
  navSearch: '搜索',
  navReport: '周报',
  navAdmin: '系统设置',
  navSettings: '系统设置',
  viewBoard: '看板',
  viewList: '列表',
  viewTimeline: '甘特',
  viewCalendar: '日历',
  viewMilestones: '里程碑',
  viewSettings: '设置',
  keyboardHint: '快捷键',
  keyboardTitle: '键盘快捷键',
  search: '搜索',
  searchPlaceholder: '搜索任务…',
  searchGlobal: '全局搜索',
  searchInProject: '在本项目筛选…',
  account: '账户',
  logout: '退出登录',
  profile: '个人资料',
  roleAdmin: '管理员',
  roleManager: '项目经理',
  roleMember: '成员',
  roleViewer: '只读',
  projectRoleManager: '项目管理者',
  projectRoleMember: '项目成员',
  projectRoleViewer: '项目只读',
  statusActive: '进行中',
  statusPaused: '暂停',
  statusDone: '已完成',
  priority: '优先级',
  prioLow: '低', prioMid: '中', prioHigh: '高', prioUrgent: '紧急',
  prioShort: '低|中|高|急',
  msPlanned: '计划', msHit: '达成', msMissed: '延期',
  hardMilestone: '刚性节点',
  progress: '进度',
  noAssignee: '未分配',
  unassigned: '未分配',
  none: '无',
  ok: '好',
  save: '保存',
  saving: '保存中…',
  cancel: '取消',
  create: '创建',
  add: '添加',
  close: '关闭',
  delete: '删除',
  edit: '编辑',
  remove: '移除',
  confirm: '确定',
  retry: '重试',
  refresh: '刷新',
  back: '返回',
  backToBoard: '返回看板',
  more: '更多',
  loading: '加载中',
  viewAll: '查看全部',
  download: '下载',
  copy: '复制',
  copied: '已复制',
  adminOnly: '仅管理员可见',
  readonly: '只读模式',
  archived: '已归档',
  overdue: '逾期',
  dueToday: '今天到期',
  blocked: '被阻塞',
  from: '起', to: '止',
  open: '打开',
  today: '今天',
  week: '本周',
  defaultLane: '默认泳道',
  taskUnit: '项',
  daysUnit: '天',
  // 加载 / 错误
  loadingData: '正在加载…',
  loadFailed: '加载失败',
  errorNetwork: '网络异常，请检查服务是否在运行',
  errorReload: '页面加载出错，请重试',
  toastSaved: '已保存',
  toastCreated: '已创建',
  toastDeleted: '已删除',
  toastCopied: '已复制到剪贴板',
  toastCopyFailed: '复制失败，请手动选择文本',
  toastMoveFailed: '移动失败，已恢复原状',
  toastWip: 'WIP 超限提醒',
  toastDownloadStarted: '开始下载',
  // 登录 / 初始化
  loginTitle: '登录',
  loginSub: '使用工作账号继续',
  username: '用户名',
  password: '密码',
  passwordConfirm: '确认密码',
  displayName: '显示名称',
  email: '邮箱',
  loginBtn: '登录',
  loginError: '用户名或密码错误',
  setupTitle: '初始化管理员',
  setupSub: '首次启动，请创建第一个管理员账号',
  setupBtn: '创建管理员并登录',
  setupDone: '系统已初始化',
  goLogin: '去登录',
  fieldUsername: '请输入用户名',
  fieldPassword: '请输入密码',
  fieldPwdMin: '密码至少 6 位',
  fieldPwdMismatch: '两次输入的密码不一致',
  firstLoginHint: '首次使用？执行 python3 -m app.seed 生成演示数据，或在此创建管理员。',
  // 仪表盘
  dashTitle: '仪表盘',
  dashSub: '逾期、到期、我负责与临近里程碑一览',
  dashOverdue: '逾期任务',
  dashOverdueHint: '按项目分组，最需要处理',
  dashToday: '今日 / 本周到期',
  dashTodayHint: '本周内需交付',
  dashMine: '我负责的进行中任务',
  dashMineHint: '按截止日排序',
  dashMilestones: '临近 30 天里程碑',
  dashMilestonesHint: '刚性节点优先',
  dashActivity: '最近活动',
  dashActivityHint: '最近 20 条',
  dashEmptyOverdue: '没有逾期任务，节奏很好。',
  dashEmptyToday: '今天和本周没有到期任务。',
  dashEmptyMine: '当前没有分配给你的进行中任务。',
  dashEmptyMs: '未来 30 天没有里程碑。',
  dashEmptyAct: '还没有活动记录。',
  dashGoBoard: '打开看板',
  dashGoMine: '只看我负责',
  dashCreateTask: '新建任务',
  dashMineView: '我负责',
  dashIn7: '7 天内',
  dashDaysLeft: '天后',
  dashDueTodayShort: '今天',
  dashOverdueDays: '天逾期',
  // 项目列表
  projectsTitle: '项目',
  projectsSub: '你参与的全部项目',
  projectsEmpty: '还没有可访问的项目。',
  projectsEmptyAction: '新建项目',
  newProject: '新建项目',
  projectKey: '项目 Key',
  projectName: '项目名称',
  projectDesc: '描述',
  projectOwner: '负责人',
  projectStart: '开始日期',
  projectEnd: '结束日期',
  projectColor: '颜色',
  projectStatus: '状态',
  archivedToggle: '显示已归档',
  countOpen: '进行中',
  countOverdue: '逾期',
  countMine: '我负责',
  countTotal: '全部',
  createProjectTitle: '新建项目',
  createProjectHint: 'Key 用于任务编号，例如 FAB-42，创建后管理员可修改。',
  projectCreated: '项目已创建',
  // 看板
  boardFilterSaved: '快捷视图',
  savedMine: '我负责',
  savedOverdue: '逾期',
  savedWeek: '本周',
  savedAll: '全部',
  filterPlaceholder: '过滤器：assignee:me due:overdue tag:设备 …',
  filterHelp: '支持 assignee:me|@用户|none · due:today|week|overdue|日期 · status:open|closed|all · priority:0-3 · tag: · milestone: · swimlane: · column: · q:文本',
  filterHint: '选择上面的快捷视图，或直接输入过滤器',
  filterClear: '清除筛选',
  filterInvalid: '过滤器无效',
  newTask: '新建任务',
  titleLabel: '标题',
  titlePlaceholder: '例如：洁净室粒子检测基线',
  newTaskTitle: '新建任务',
  newTaskHint: '创建到指定泳道与列；更多字段可在详情抽屉中编辑。',
  columnLabel: '列',
  swimlaneLabel: '泳道',
  createTask: '创建任务',
  collapseColumn: '折叠',
  expandColumn: '展开',
  quickAdd: '快速添加任务',
  quickAddPlaceholder: '输入标题，回车创建',
  wipExceeded: 'WIP 超限',
  laneWip: '泳道 WIP',
  members: '成员',
  noTasksInColumn: '拖动任务到这里',
  filterNoResult: '没有匹配的任务',
  filterNoResultAction: '清除筛选',
  boardEmpty: '这个看板还没有任务。',
  boardEmptyAction: '新建第一个任务',
  noColumns: '项目还没有列。',
  noColumnsAction: '去设置中创建列',
  laneNoTasks: '该泳道暂无任务',
  wipConfirmTitle: 'WIP 超限确认',
  wipConfirmBody: '目标列「{column}」当前 {count}/{limit}，已达到或超过 WIP 上限。仍要移入吗？',
  wipConfirmOk: '仍然移入',
  moveToColumn: '移动到列',
  moveToLane: '移动到泳道',
  taskMoved: '已移动',
  // 卡片
  subtasks: '子任务',
  comments: '评论',
  attachments: '附件',
  // 列表
  listTitle: '任务列表',
  colKey: '编号',
  colTitle: '标题',
  colStatus: '状态',
  colColumn: '列',
  colSwimlane: '泳道',
  colAssignee: '负责人',
  colPriority: '优先级',
  colStart: '开始',
  colDue: '截止',
  colMilestone: '里程碑',
  colProgress: '进度',
  colUpdated: '更新时间',
  statusOpen: '进行中',
  statusClosed: '已完成',
  sortBy: '排序',
  sortPosition: '手动排序',
  sortDue: '截止日',
  sortPriority: '优先级',
  sortUpdated: '最近更新',
  sortTitle: '标题',
  selectAll: '全选',
  selectedN: '已选 {n} 项',
  batchStatus: '批量改状态',
  batchAssignee: '批量改负责人',
  batchClose: '标记完成',
  batchOpen: '重新打开',
  batchClear: '取消选择',
  exportCsv: '导出 CSV',
  listEmpty: '没有符合条件的任务。',
  listEmptyAction: '清除筛选',
  listClearFilter: '清除筛选',
  pagePrev: '上一页',
  pageNext: '下一页',
  pageInfo: '第 {page} / {pages} 页 · 共 {total} 项',
  setStatus: '改状态',
  setAssignee: '改负责人',
  setDue: '改截止日',
  batchConfirmClose: '确定把 {n} 个任务标记为完成？',
  batchDone: '已更新 {n} 个任务',
  csvDone: 'CSV 已导出',
  unassignedOpt: '未分配',
  // 甘特
  ganttTitle: '甘特图',
  ganttSub: '按泳道或负责人分组，检查排期冲突与等待',
  zoomWeek: '周',
  zoomMonth: '月',
  groupByLane: '按泳道',
  groupByAssignee: '按负责人',
  ganttEmpty: '没有可显示的任务。',
  ganttEmptyAction: '新建任务',
  ganttToday: '今天',
  ganttEstimated: '估算区间（缺开始或截止日期，虚线）',
  ganttOverdueLegend: '逾期',
  ganttMilestoneLegend: '里程碑（⭐ 刚性）',
  ganttLegend: '图例',
  ganttBlockedHint: '阻塞',
  noGroup: '未分组',
  // 日历
  calTitle: '日历',
  calSub: '按截止日期落卡，点击空白日期新建任务',
  calToday: '回到今天',
  calPrev: '上个月',
  calNext: '下个月',
  calWeek: '一|二|三|四|五|六|日',
  calNewOn: '在 {date} 新建任务',
  calMore: '另有 {n} 项',
  calEmpty: '本月没有到期任务。',
  calEmptyAction: '在本月新建任务',
  // 里程碑
  msTitle: '里程碑',
  msNextHard: '下一个刚性节点',
  msNoHard: '暂无未达成的刚性节点',
  msCountdown: '距 {date} 还有',
  msOverdueBy: '已逾期',
  msToday: '就是今天',
  msDays: '天',
  msEmpty: '还没有里程碑。',
  msEmptyAction: '新建里程碑',
  msName: '名称',
  msGate: '门禁',
  msDate: '日期',
  msHard: '刚性',
  msOwner: '负责人',
  msStatus: '状态',
  msTasks: '关联任务',
  msNotes: '备注',
  msCreate: '新建里程碑',
  msDayLeft: '剩 {n} 天',
  msPast: '已过 {n} 天',
  msGoBoard: '查看关联任务',
  // 设置
  settingsTitle: '项目设置',
  settingsSub: '项目信息、工作流与协作成员',
  secProject: '项目信息',
  secColumns: '列管理',
  secSwimlanes: '泳道管理',
  secMilestones: '里程碑',
  secTags: '标签',
  secMembers: '成员',
  secDanger: '归档项目',
  secBackup: '数据备份',
  colsHint: '列的先后顺序即工作流；完成任务自动写入完成列的关闭时间。删除列前需指定任务迁移目标。',
  colWip: 'WIP 上限',
  colDone: '完成列',
  colMoveUp: '左移',
  colMoveDown: '右移',
  addColumn: '添加列',
  deleteColumn: '删除列',
  deleteColumnTitle: '删除列',
  deleteColumnBody: '列「{title}」还有 {n} 个任务，请选择迁移到的目标列。',
  deleteColumnEmptyBody: '确定删除列「{title}」？',
  targetColumn: '目标列',
  lanesHint: '默认泳道不建行头，任务直接铺在列里；其余泳道为独立工作流分组。',
  addSwimlane: '添加泳道',
  laneWipLimit: '泳道 WIP',
  deleteLaneTitle: '删除泳道',
  deleteLaneBody: '泳道内任务将迁移到默认泳道，确定删除「{name}」？',
  msCrudHint: '过期未达成的里程碑会自动标记为延期；刚性节点在界面以 ⭐ 标出。',
  addMilestone: '添加里程碑',
  tagsHint: '标签用于卡片筛选（tag:xxx），删除后从所有任务上移除。',
  addTag: '添加标签',
  tagName: '标签名',
  membersHint: '项目成员可编辑任务；只读成员仅能查看。',
  addMember: '添加成员',
  memberUser: '用户',
  memberRole: '项目角色',
  archiveHint: '归档后项目只读（管理员仍可修改），数据不删除。',
  archiveBtn: '归档项目',
  unarchiveBtn: '取消归档',
  archivedBanner: '该项目已归档，内容只读。',
  exportJson: '导出项目 JSON',
  savedMsg: '已保存',
  yes: '是',
  colGrow: '列变宽',
  colShrink: '列变窄',
  colMoveLeft: '列左移',
  colMoveRight: '列右移',
  laneUp: '泳道上移',
  laneDown: '泳道下移',
  keyHint: '仅管理员可修改项目 Key',
  ownerHint: '项目负责人会自动成为项目管理者',
  laneActive: '显示',
  laneInactive: '隐藏',
  projectDangerHint: '删除项目不在 v1 范围内；归档后项目只读并可随时取消归档。',
  msSaved: '里程碑已保存',
  tagSaved: '标签已更新',
  memberSaved: '成员已更新',
  projectSaved: '项目信息已保存',
  revertKeyTitle: '修改项目 Key',
  revertKeyBody: '修改 Key 会影响所有任务编号显示（如 FAB-42）。确定修改？',
  membersOnlyAdminCreate: '新建用户请前往系统设置',
  cannotRemoveOwner: '不能移除项目负责人',
  removeMemberTitle: '移除成员',
  removeMemberBody: '确定将「{name}」移出本项目？',
  confirmDelete: '删除「{name}」？此操作不可撤销。',
  keyOrNamePlaceholder: '名称，如 G2 洁净室交付',
  notFoundProject: '项目不存在或你没有访问权限',
  backToProjects: '返回项目列表',
  // 周报
  reportTitle: '周报',
  reportSub: '选择项目与周次，生成可直接复制的 Markdown',
  week: '周次',
  reportWeekNow: '本周',
  reportWeekPrev: '上一周',
  reportWeekNext: '下一周',
  reportGenerate: '生成周报',
  reportPreview: '预览',
  reportPreviewMd: 'Markdown',
  reportPreviewRendered: '渲染',
  reportCopy: '复制 Markdown',
  reportDownloadMd: '下载 .md',
  reportDownloadHtml: '下载 .html',
  reportStats: '统计',
  statCompleted: '本周完成',
  statInProgress: '进行中',
  statNextWeek: '下周计划',
  statOverdue: '逾期',
  statBlocked: '被阻塞',
  statMsNear: '临近里程碑',
  statMsMissed: '延期里程碑',
  reportEmpty: '选择项目后生成周报。',
  reportEmptyAction: '生成周报',
  reportProject: '项目',
  reportNoProjects: '还没有可访问的项目。',
  reportGenerated: '周报已生成',
  reportFileBase: '周报',
  // 搜索
  searchTitle: '搜索',
  searchResultFor: '“{q}” 的搜索结果',
  searchEmpty: '输入关键词搜索任务标题、描述与项目。',
  searchNoResult: '没有找到与“{q}”相关的内容。',
  searchNoResultAction: '试试搜索任务编号，如 FAB-1',
  searchTasks: '任务',
  searchProjects: '项目',
  searchCount: '共 {n} 条结果',
  // 管理
  adminTitle: '系统设置',
  adminSub: '用户、API Token、备份与系统信息',
  secUsers: '用户管理',
  secTokens: 'API Token',
  secBackupAdmin: '数据备份',
  secInfo: '系统信息',
  usersHint: '管理员可改角色、停用账号、重置密码与生成 API Token。',
  addUser: '新建用户',
  userActive: '启用',
  userInactive: '已停用',
  userRole: '角色',
  userNameShort: '用户名',
  userDisplay: '显示名',
  tokenHas: '已生成',
  tokenNone: '无',
  tokenGenerate: '生成 Token',
  tokenRevoke: '吊销 Token',
  tokenRegen: '重新生成',
  tokenGenerated: '新 Token 只显示一次，请立即复制保存：',
  tokenUsage: '用法：请求头 Authorization: Bearer <token>，可调用全部 /api/* 接口（写请求无需 CSRF 头）。',
  tokenConfirmRevoke: '吊销后使用旧 Token 的脚本将立即失效，确定？',
  resetPassword: '重置密码',
  resetPasswordTitle: '重置密码',
  resetPasswordDone: '新密码只显示一次：',
  newPassword: '新密码',
  generatedPassword: '系统生成的密码',
  toggleActive: '停用',
  toggleActivate: '启用',
  cannotSelfDeactivate: '不能停用当前登录账号',
  backupHint: '整库 JSON（含用户，但不含密码与 Token）。附件文件请单独打包 data/uploads。',
  backupDownload: '下载整库 JSON',
  infoAppVersion: '应用版本',
  infoSchemaVersion: '数据库版本',
  infoDbPath: '数据库路径',
  infoUploads: '附件目录',
  infoAuthMethod: '当前认证方式',
  infoCounts: '数据统计',
  authSession: '会话 Cookie',
  generatedNow: '服务器当前时间',
  authToken: 'API Token',
  userCreateHint: '留空密码将自动生成。',
  roleAdminOption: '管理员', roleManagerOption: '项目经理', roleMemberOption: '成员', roleViewerOption: '只读',
  secSettingsTitle: '设置',
  // 键盘
  kbdHelpTitle: '键盘快捷键',
  kbdSearch: '聚焦搜索',
  kbdNewTask: '新建任务',
  kbdEsc: '关闭抽屉 / 弹窗',
  kbdDash: '回到仪表盘',
  kbdHelp: '显示本帮助',
  kbdNav: '依次按下（不是同时按）',
  // 响应式
  smallScreen: '小屏幕：请使用桌面浏览器（≥1024px）获得完整拖拽体验。',
  notFoundTitle: '页面不存在',
  notFoundBody: '你访问的页面不存在。',
  backToDashboard: '回到仪表盘',
  // 抽屉
  drawerTitle: '任务详情',
  drawerLoading: '正在加载任务…',
  drawerNotFound: '任务不存在或无权访问',
  descLabel: '描述',
  descPlaceholder: '支持 Markdown：标题、粗体、列表、链接、代码',
  descPreviewEmpty: '暂无描述，点击编辑添加',
  descEdit: '编辑描述',
  fieldStatus: '状态',
  fieldAssignee: '负责人',
  fieldPriority: '优先级',
  fieldStart: '开始日期',
  fieldDue: '截止日期',
  fieldEstimate: '预估工时',
  fieldSpent: '已用工时',
  fieldMilestone: '里程碑',
  fieldColumn: '列',
  fieldSwimlane: '泳道',
  fieldTags: '标签',
  fieldDocs: '文档链接',
  fieldReference: '参考编号',
  hoursUnit: '小时',
  addTagPlaceholder: '输入标签名回车',
  addTagBtn: '加标签',
  addDocLink: '添加链接',
  docLabel: '说明',
  docUrl: '链接（vault://… 或 https://…）',
  fieldDocsHint: '仅保存你自行填写的链接；点击即在新标签页打开。',
  subtasksAdd: '添加子任务…',
  subtaskProgress: '{done}/{total} 完成',
  noSubtasks: '还没有子任务。',
  noComments: '还没有评论。',
  commentPlaceholder: '写评论，Ctrl/⌘+Enter 发送',
  commentSend: '发表',
  activityTitle: '动态',
  transitionTitle: '流转记录',
  noTransitions: '暂无流转记录。',
  stayIn: '停留 {d}',
  stayTitle: '各列停留时长',
  stayNow: '当前在「{column}」已停留 {d}',
  attUpload: '上传附件',
  attUploading: '上传中…',
  attEmpty: '暂无附件（单文件 ≤ 20MB）',
  attTooLarge: '文件不能超过 20MB',
  attDone: '附件已上传',
  depsTitle: '依赖关系',
  depsBlockedBy: '被阻塞（上游未完成）',
  depsBlocks: '阻塞了',
  depsRelates: '相关',
  depsAdd: '添加依赖',
  depsType: '关系',
  depsBlockedByOpt: '本任务被…阻塞',
  depsBlocksOpt: '本任务阻塞…',
  depsRelatesOpt: '相关任务',
  depsOther: '关联任务（编号如 FAB-12 或 ID）',
  depsEmpty: '没有依赖关系',
  depsCycle: '依赖成环，已拒绝：A 阻塞 B 而 B 又阻塞 A',
  depsSelf: '任务不能依赖自身',
  depsAdded: '依赖已添加',
  depsRemoveConfirm: '删除该依赖关系？',
  blockBanner: '该任务被其他任务阻塞',
  closedBanner: '该任务已完成',
  reopen: '重新打开',
  markDone: '标记完成',
  deleteTask: '删除任务',
  deleteTaskConfirm: '确定删除任务「{title}」？此操作不可撤销。',
  creator: '创建者',
  createdAt: '创建时间',
  closedAt: '完成时间',
  movedAt: '最近移动',
  unknownUser: '未知用户',
  sidebarCollapse: '收起侧栏',
  sidebarExpand: '展开侧栏',
};

/** 取文案并替换 {name} 占位符。 */
export function t(key, vars) {
  let s = T[key] != null ? String(T[key]) : key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}
/** 表格/卡片里的“空值”占位符号。 */
export const DASH = '—';
const ROLE_KEY = { admin: 'roleAdmin', manager: 'roleManager', member: 'roleMember', viewer: 'roleViewer' };
export function roleLabel(role) { return t(ROLE_KEY[role] || 'roleMember'); }
export function projectRoleLabel(role) {
  return t(role === 'admin' ? 'roleAdmin' : role === 'manager' ? 'projectRoleManager' : role === 'viewer' ? 'projectRoleViewer' : 'projectRoleMember');
}
const MS_KEY = { planned: 'msPlanned', hit: 'msHit', missed: 'msMissed' };
export function msLabel(s) { return t(MS_KEY[s] || 'msPlanned'); }
const PRIO_KEY = ['prioLow', 'prioMid', 'prioHigh', 'prioUrgent'];
export function priorityLabel(p) { return t(PRIO_KEY[clampPriority(p)]); }

/* ------------------------------------------------------------------ */
/* DOM 小工具                                                          */
/* ------------------------------------------------------------------ */
const HTML_ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (ch) => HTML_ESC[ch]);
}
export function clampPriority(p) {
  const n = parseInt(p, 10);
  return n >= 0 && n <= 3 ? n : 1;
}
export function $(sel, root = document) { return root.querySelector(sel); }
export function $$(sel, root = document) { return Array.from(root.querySelectorAll(sel)); }
export function h(tag, attrs = {}, children = []) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const child of [].concat(children)) {
    if (child == null || child === false) continue;
    el.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return el;
}
export function debounce(fn, ms = 220) {
  let t0 = null;
  return (...args) => { clearTimeout(t0); t0 = setTimeout(() => fn(...args), ms); };
}
export function icon(name, cls = '') {
  const fn = icons[name];
  return fn ? fn(cls) : '';
}
export const ICON_NAMES = Object.keys(icons);

/* ------------------------------------------------------------------ */
/* 日期工具（全部使用本地时区，服务器时间戳无时区后缀）                  */
/* ------------------------------------------------------------------ */
const WEEK_CN = ['一', '二', '三', '四', '五', '六', '日'];
export function pad2(n) { return String(n).padStart(2, '0'); }
export function ymd(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
export function todayStr() { return ymd(new Date()); }
export function parseDate(s) {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s));
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3]);
}
export function parseTs(s) {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(s));
  if (!m) return parseDate(s);
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
}
export function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
export function startOfWeek(d) { return addDays(d, -((d.getDay() + 6) % 7)); }
export function dayDiff(a, b) { // whole days from a to b (string or Date)
  const da = a instanceof Date ? a : parseDate(a);
  const db = b instanceof Date ? b : parseDate(b);
  if (!da || !db) return 0;
  const ua = Date.UTC(da.getFullYear(), da.getMonth(), da.getDate());
  const ub = Date.UTC(db.getFullYear(), db.getMonth(), db.getDate());
  return Math.round((ub - ua) / 86400000);
}
export function fmtDate(s) {
  const d = parseDate(s);
  return d ? `${d.getMonth() + 1}月${d.getDate()}日` : '';
}
export function fmtDateFull(s) {
  const d = parseDate(s);
  return d ? `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` : '';
}
export function fmtDateTime(s) {
  const d = parseTs(s);
  if (!d) return '';
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
export function fmtRelative(s) {
  const d = parseTs(s);
  if (!d) return '';
  const sec = Math.round((Date.now() - d.getTime()) / 1000);
  if (sec < 60) return '刚刚';
  if (sec < 3600) return `${Math.floor(sec / 60)} 分钟前`;
  if (sec < 86400) return `${Math.floor(sec / 3600)} 小时前`;
  if (sec < 86400 * 7) return `${Math.floor(sec / 86400)} 天前`;
  return fmtDate(s);
}
export function fmtDays(seconds) {
  const d = (seconds || 0) / 86400;
  return d >= 1 ? `${d.toFixed(d >= 10 ? 0 : 1)} 天` : `${Math.max(1, Math.round(d * 24))} 小时`;
}
/** ISO 周：返回 {year, week, from, to}。 */
export function isoWeek(d = new Date()) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - day + 3); // Thursday of this week
  const year = x.getFullYear();
  const jan4 = new Date(year, 0, 4);
  const week = 1 + Math.round(((x - jan4) / 86400000 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
  const from = addDays(new Date(d.getFullYear(), d.getMonth(), d.getDate()), -day);
  return { year, week, from, to: addDays(from, 6) };
}
export function isoWeekKey(d = new Date()) { const w = isoWeek(d); return `${w.year}-W${pad2(w.week)}`; }
export function shiftWeekKey(key, delta) {
  const m = /^(\d{4})-W(\d{1,2})$/.exec(key || '');
  if (!m) return isoWeekKey();
  const y = +m[1];
  const jan4 = new Date(y, 0, 4);
  const monday = addDays(jan4, -((jan4.getDay() + 6) % 7) + (+m[2] - 1) * 7);
  return isoWeekKey(addDays(monday, delta * 7));
}
export function weekBounds(key) {
  const m = /^(\d{4})-W(\d{1,2})$/.exec(key || '');
  if (!m) return isoWeek(new Date());
  const y = +m[1];
  const jan4 = new Date(y, 0, 4);
  const from = addDays(jan4, -((jan4.getDay() + 6) % 7) + (+m[2] - 1) * 7);
  return { year: y, week: +m[2], from, to: addDays(from, 6) };
}
export function weekdayCN(d) { return '周' + WEEK_CN[(d.getDay() + 6) % 7]; }
export function monthTitle(d) { return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`; }
export function weekTitle(d) {
  const s = startOfWeek(d);
  return `${s.getMonth() + 1}/${s.getDate()} – ${fmtDate(ymd(addDays(s, 6)))}`;
}

/* ------------------------------------------------------------------ */
/* 头像 / chip / 骨架                                                  */
/* ------------------------------------------------------------------ */
export function initials(name) {
  const s = String(name || '').trim();
  if (!s) return '?';
  if (/[\u4e00-\u9fff]/.test(s)) return s.slice(-2, -1) || s.slice(0, 1);
  const parts = s.split(/[\s._-]+/).filter(Boolean);
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : s.slice(0, 2)).toUpperCase();
}
export function avatar(user, size = '') {
  if (!user) return `<span class="avatar avatar-empty ${size}" title="${esc(t('unassigned'))}">·</span>`;
  const name = user.display_name || user.assignee_name || user.name || user.username || '';
  const color = user.color || '#8e8e93';
  return `<span class="avatar ${size}" title="${esc(name)}" style="--avatar:${esc(color)}">${esc(initials(name))}</span>`;
}
export function avatarStack(users, max = 5) {
  const list = (users || []).slice(0, max);
  const extra = (users || []).length - list.length;
  return `<span class="avatar-stack">${list.map((u) => avatar(u, 'sm')).join('')}${extra > 0 ? `<span class="avatar sm avatar-more">+${extra}</span>` : ''}</span>`;
}
export function tagChip(tag) {
  const c = tag && tag.color ? tag.color : '#8e8e93';
  return `<span class="chip tag-chip" style="--tag:${esc(c)}">${esc(tag && tag.name || '')}</span>`;
}
export function milestoneChip(name, hard) {
  if (!name) return '';
  return `<span class="chip ms-chip" title="${esc(name)}">${hard ? '<span class="star">★</span>' : ''}${esc(shortMs(name))}</span>`;
}
export function shortMs(name) {
  const m = /^([A-Za-z]+\d+)/.exec(String(name || ''));
  return m ? m[1] : String(name || '');
}
export function skeleton(n = 3, kind = 'card') {
  return `<div class="skeleton-wrap">${Array.from({ length: n }, (_, i) => `<div class="sk sk-${kind}" style="--i:${i}"><span class="sk-line w60"></span><span class="sk-line w90"></span>${kind === 'card' ? '<span class="sk-line w40"></span>' : ''}</div>`).join('')}</div>`;
}
export function skRows(n = 6) {
  return `<div class="skeleton-rows">${Array.from({ length: n }, (_, i) => `<div class="sk sk-row" style="--i:${i}"><span></span><span class="w70"></span><span class="w30"></span></div>`).join('')}</div>`;
}
/** 空态：一句说明 + 一个主按钮（动作由调用方通过 data-action 绑定）。 */
export function emptyState(text, actionLabel, action = 'empty-action', iconName = 'inbox') {
  return `<div class="empty">
    <div class="empty-icon">${icon(iconName, 'lg')}</div>
    <p>${esc(text)}</p>
    ${actionLabel ? `<button class="btn btn-primary" data-action="${action}">${esc(actionLabel)}</button>` : ''}
  </div>`;
}
export function statBlock(n, label, tone = '') {
  return `<div class="stat ${tone}"><b>${esc(n)}</b><span>${esc(label)}</span></div>`;
}
export function prioDot(p) {
  return `<span class="prio-dot p${clampPriority(p)}" title="${esc(priorityLabel(p))}"></span>`;
}

/* ------------------------------------------------------------------ */
/* Markdown 简易渲染：标题、粗体、斜体、行内代码、代码块、列表、链接、引用 */
/* ------------------------------------------------------------------ */
export function mdToHtml(md) {
  const src = String(md || '').replace(/\r\n/g, '\n');
  const lines = src.split('\n');
  const out = [];
  let inCode = false;
  let listOpen = null; // 'ul' | 'ol'
  const closeList = () => { if (listOpen) { out.push(`</${listOpen}>`); listOpen = null; } };
  const openList = (kind) => { if (listOpen !== kind) { closeList(); out.push(`<${kind}>`); listOpen = kind; } };
  for (const raw of lines) {
    const line = raw;
    if (/^```/.test(line.trim())) {
      closeList();
      if (inCode) { out.push('</code></pre>'); inCode = false; } else { out.push('<pre><code>'); inCode = true; }
      continue;
    }
    if (inCode) { out.push(esc(line) + '\n'); continue; }
    if (!line.trim()) { closeList(); continue; }
    const hm = /^(#{1,6})\s+(.*)$/.exec(line);
    if (hm) { closeList(); const lv = Math.min(6, hm[1].length + 1); out.push(`<h${lv}>${inline(hm[2])}</h${lv}>`); continue; }
    const ul = /^\s*[-*+]\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(line);
    if (ul) {
      openList('ul');
      const cb = ul[1] == null ? '' : `<span class="md-check">${ul[1].trim() ? '✓' : ''}</span>`;
      out.push(`<li>${cb}${inline(ul[2])}</li>`);
      continue;
    }
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ol) { openList('ol'); out.push(`<li>${inline(ol[1])}</li>`); continue; }
    const bq = /^>\s?(.*)$/.exec(line);
    if (bq) { closeList(); out.push(`<blockquote>${inline(bq[1])}</blockquote>`); continue; }
    if (/^(-{3,}|\*{3,})$/.test(line.trim())) { closeList(); out.push('<hr>'); continue; }
    // table (single row per line, joined visually by CSS) — keep as text-safe paragraph
    closeList();
    out.push(`<p>${inline(line)}</p>`);
  }
  if (inCode) out.push('</code></pre>');
  closeList();
  return out.join('');
}
export function safeHref(url) {
  const u = String(url || '').trim();
  // 只允许协议白名单；vault:// 为文档路径（只展示、不跳转）
  if (/^(https?:\/\/|mailto:)/i.test(u)) return u;
  if (/^\/[^/]/.test(u)) return u; // 同源路径
  return null;
}
function inline(text) {
  let s = esc(text);
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\*)/g, '$1<em>$2</em>');
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) => {
    const href = safeHref(url);
    if (!href) return `<span class="md-link-plain">${label}</span>`;
    return `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (m, pre, url) => `${pre}<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${url}</a>`);
  s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[+i]}</code>`);
  return s;
}

/** 文档链接：只允许 http(s)/vault 协议（拒绝 javascript: 等）。 */
export function docHref(url) {
  const u = String(url || '').trim();
  if (/^vault:\/\//i.test(u)) return u;
  return safeHref(u);
}
export function docLinkHtml(link) {
  const href = docHref(link && link.url);
  const label = (link && (link.label || link.url)) || '';
  if (href && /^https?:/i.test(href)) {
    return `<a class="doc-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
  }
  return `<span class="doc-link is-vault" title="${esc(link && link.url)}">${esc(label)}<span class="doc-url">${esc(link && link.url)}</span></span>`;
}

/* ------------------------------------------------------------------ */
/* 弹窗 / toast / 抽屉                                                 */
/* ------------------------------------------------------------------ */
let modalSeq = 0;
/**
 * 打开一个模态弹窗；返回 {el, close(result)}。内容为 HTML 字符串或 Node。
 * opts: {title, body, footer, onClose(result), wide}
 */
export function openModal(opts) {
  const id = ++modalSeq;
  const prevFocus = document.activeElement;
  const wrap = h('div', { class: 'modal-wrap', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': `modal-title-${id}` });
  const box = h('div', { class: `modal glass ${opts.wide ? 'modal-wide' : ''}` });
  const head = h('div', { class: 'modal-head' }, [
    h('h3', { id: `modal-title-${id}`, text: opts.title || '' }),
    h('button', { class: 'icon-btn', 'aria-label': t('close'), html: icon('close'), onclick: () => close(null) }),
  ]);
  const body = h('div', { class: 'modal-body' });
  if (typeof opts.body === 'string') body.innerHTML = opts.body; else if (opts.body) body.append(opts.body);
  box.append(head, body);
  if (opts.footer) {
    const foot = h('div', { class: 'modal-foot' });
    if (typeof opts.footer === 'string') foot.innerHTML = opts.footer; else foot.append(opts.footer);
    box.append(foot);
  }
  wrap.append(box);
  let closed = false;
  function close(result) {
    if (closed) return;
    closed = true;
    wrap.classList.add('modal-leaving');
    setTimeout(() => wrap.remove(), 160);
    document.removeEventListener('keydown', onKey, true);
    if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch (_) { /* detached */ }
    if (opts.onClose) opts.onClose(result);
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(null); }
    else if (e.key === 'Enter' && opts.submitOnEnter && e.target.tagName === 'INPUT') { e.preventDefault(); opts.submitOnEnter(); }
  }
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(null); });
  document.addEventListener('keydown', onKey, true);
  document.getElementById('modal-root').append(wrap);
  requestAnimationFrame(() => wrap.classList.add('is-open'));
  const first = box.querySelector('input:not([type=hidden]), textarea, select, button.btn-primary');
  if (first) setTimeout(() => first.focus(), 30);
  return { el: box, close };
}

export function confirmDialog({ title, body, okText, danger = false, input = null }) {
  return new Promise((resolve) => {
    const bodyEl = h('div', { class: 'confirm-body', html: body ? `<p>${esc(body)}</p>` : '' });
    let inputEl = null;
    if (input) {
      inputEl = h('select', { class: 'select' }, input.options.map((o) => h('option', { value: o.value, text: o.label })));
      bodyEl.append(h('label', { class: 'field' }, [h('span', { text: input.label || '' }), inputEl]));
    }
    const foot = h('div', { class: 'row-end' }, [
      h('button', { class: 'btn', text: t('cancel'), onclick: () => m.close(false) }),
      h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, text: okText || t('confirm'), onclick: () => m.close(inputEl ? { ok: true, value: inputEl.value } : true) }),
    ]);
    const m = openModal({ title, body: bodyEl, footer: foot, onClose: (r) => resolve(r || false) });
    if (inputEl) setTimeout(() => inputEl.focus(), 40);
  });
}

export function toast(message, type = 'info', ms = 4000) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const iconName = type === 'error' ? 'alert' : type === 'success' ? 'check' : type === 'warn' ? 'warn' : 'info';
  const el = h('div', { class: `toast glass toast-${type}`, role: 'status' });
  el.innerHTML = `<span class="toast-icon">${icon(iconName)}</span><span class="toast-msg">${esc(message)}</span>`;
  root.append(el);
  requestAnimationFrame(() => el.classList.add('is-open'));
  const kill = () => {
    el.classList.remove('is-open');
    setTimeout(() => el.remove(), 200);
  };
  const timer = setTimeout(kill, ms);
  el.addEventListener('click', () => { clearTimeout(timer); kill(); });
}
export function toastError(err) {
  const msg = (err && (err.message || err.detail)) || t('errorNetwork');
  toast(msg, 'error');
}

/* 数字格式化：千分位 + 等宽数字 */
export function num(n) {
  const v = Number(n || 0);
  return Number.isFinite(v) ? v.toLocaleString('zh-CN') : '0';
}
export function formatBytes(n) {
  const v = Number(n || 0);
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${(v / 1024 / 1024).toFixed(1)} MB`;
}
/** HTML 转义后的 CSV 单元格。 */
export function csvCell(v) {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function downloadBlob(content, filename, mime = 'application/octet-stream') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
