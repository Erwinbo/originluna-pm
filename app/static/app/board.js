// board.js — 看板：泳道 × 列，拖拽（跨列/跨泳道/列内排序）、WIP、折叠、快速添加、筛选。
import { api, optimistic } from './api.js';
import {
  t, esc, icon, avatar, tagChip, milestoneChip, skeleton, emptyState, confirmDialog, toast, toastError,
  fmtDate, todayStr, priorityLabel,
} from './ui.js';
import { store, invalidateProject, prefGet, prefSet, openNewTaskModal, canEdit } from './store.js';
import { openTask } from './detail.js';

let ctx = null; // {key, host, filters, collapsed:Set, board, onFiltersChange}
const laneEls = new Map(); // `${columnId}` -> column list element (for placeholder handling)

export const SAVED_VIEWS = [
  { id: 'mine', labelKey: 'savedMine', filters: 'assignee:me' },
  { id: 'overdue', labelKey: 'savedOverdue', filters: 'due:overdue' },
  { id: 'week', labelKey: 'savedWeek', filters: 'due:week' },
  { id: 'all', labelKey: 'savedAll', filters: '' },
];

/** 卡片 HTML（看板/列表/搜索结果共用）。 */
export function cardHtml(task, { draggable = true } = {}) {
  const prio = Math.min(3, Math.max(0, Number(task.priority) || 0));
  const tags = (task.tags || []).slice(0, 2).map(tagChip).join('');
  const extra = (task.tags || []).length > 2 ? `<span class="chip chip-more">+${task.tags.length - 2}</span>` : '';
  const due = task.due_date
    ? `<span class="due ${task.is_overdue ? 'is-overdue' : ''} ${task.due_date === todayStr() ? 'is-today' : ''}">${icon('calendarSmall')}${esc(fmtDate(task.due_date))}${task.is_overdue ? ` · ${esc(t('overdue'))}` : task.due_date === todayStr() ? ` · ${esc(t('dueToday'))}` : ''}</span>`
    : '';
  const sub = task.subtasks_total ? `<span class="meta-chip" title="${esc(t('subtasks'))}">${icon('check')}${task.subtasks_done}/${task.subtasks_total}</span>` : '';
  const cmt = task.comments_count ? `<span class="meta-chip" title="${esc(t('comments'))}">${icon('message')}${task.comments_count}</span>` : '';
  const att = task.attachments_count ? `<span class="meta-chip" title="${esc(t('attachments'))}">${icon('paperclip')}${task.attachments_count}</span>` : '';
  const blocked = task.is_blocked ? `<span class="blocked-dot" title="${esc(t('blocked'))}"></span>` : '';
  return `<article class="card prio-${prio} ${blocked ? 'is-blocked' : ''} ${task.status === 'closed' ? 'is-closed' : ''}" data-task-id="${task.id}" ${draggable ? 'draggable="true"' : ''} tabindex="0" role="button" aria-label="${esc(task.key)} ${esc(task.title)}">
    <div class="card-top">
      <span class="task-key">${esc(task.key)}</span>
      <span class="card-top-right">${blocked}${milestoneChip(task.milestone_name, task.is_hard_milestone)}</span>
    </div>
    <h4 class="card-title">${esc(task.title)}</h4>
    ${due || tags || extra ? `<div class="card-meta">${due}${tags}${extra}</div>` : ''}
    <div class="card-foot">
      <span class="meta-row">${sub}${cmt}${att}</span>
      ${avatar(task.assignee_id ? { display_name: task.assignee_name, color: colorOf(task.assignee_id) } : null, 'xs')}
    </div>
  </article>`;
}
function colorOf(uid) {
  const u = (store.users || []).find((x) => x.id === uid);
  return (u && u.color) || '#8e8e93';
}

export async function renderBoard(host, key, { filters = '', onFiltersChange } = {}) {
  ctx = {
    key, host, filters, onFiltersChange,
    collapsed: new Set(prefGet(`collapsed.${key}`, [])),
    board: null,
    drag: null,
  };
  host.innerHTML = `<div class="board-wrap">${skeleton(3, 'column')}</div>`;
  await loadBoard();
  return () => { ctx = null; };
}

async function loadBoard() {
  const c = ctx;
  if (!c) return;
  try {
    const q = c.filters ? { filters: c.filters } : {};
    c.board = await api.get(`/api/projects/${encodeURIComponent(c.key)}/board`, q);
  } catch (err) {
    if (err.status === 401) return;
    c.host.innerHTML = `<div class="empty"><p>${esc(err.message || t('loadFailed'))}</p>
      ${err.status === 400 ? `<button class="btn btn-primary" data-act="clear-filter">${esc(t('filterClear'))}</button>` : `<button class="btn" data-act="reload">${esc(t('retry'))}</button>`}</div>`;
    bindHostActions(c.host);
    return;
  }
  paint();
}

function paint() {
  const c = ctx;
  if (!c || !c.board) return;
  const b = c.board;
  const lanes = b.swimlanes || [];
  const columns = b.columns || [];
  const hasNamed = lanes.some((l) => l.id !== 0);
  // 默认泳道：有命名泳道时，若默认泳道为空则不渲染这一行（notes：默认行排最上、无行头）
  const visibleLanes = hasNamed ? lanes.filter((l) => l.id !== 0 || l.task_count > 0) : lanes.slice(0, 1);
  const editable = canEdit(c.key);
  const total = visibleLanes.reduce((s, l) => s + l.task_count, 0);
  const cols = columns.map((col) => `${c.collapsed.has(col.id) ? '44px' : 'minmax(190px, 1fr)'}`).join(' ');
  const gridStyle = `--cols:${esc(cols)};--lane-col:${hasNamed ? '160px' : '0px'}`;

  const head = `<div class="board-cols" style="${gridStyle}">
      ${hasNamed ? '<div class="lane-head-spacer"></div>' : ''}
      ${columns.map((col) => {
        const agg = aggregateColumn(b, col.id);
        const isCollapsed = c.collapsed.has(col.id);
        const over = col.wip_limit > 0 && agg.open >= col.wip_limit;
        return `<div class="col-head ${over ? 'is-over' : ''} ${isCollapsed ? 'is-collapsed' : ''}" style="${col.color ? `--col-color:${esc(col.color)}` : ''}">
          <div class="col-head-main">
            <span class="col-color"></span>
            ${isCollapsed
              ? `<button class="col-collapsed-title" data-act="expand-col" data-col="${col.id}" title="${esc(t('expandColumn'))}">${esc(col.title)}<b>${agg.count}</b></button>`
              : `<h3 class="col-title">${esc(col.title)}${col.is_done_column ? `<span class="done-mark" title="${esc(t('statusClosed'))}">${icon('check')}</span>` : ''}</h3>
                 <span class="col-count" data-count="${col.id}">${agg.count}</span>
                 ${col.wip_limit > 0 ? `<span class="wip ${over ? 'is-over' : ''}" title="${esc(t('colWip'))}">${agg.open}/${col.wip_limit}</span>` : ''}`}
          </div>
          ${isCollapsed ? '' : `<div class="col-head-actions">
            ${editable ? `<button class="icon-btn icon-btn-sm" data-act="quick-add" data-col="${col.id}" title="${esc(t('quickAdd'))}">${icon('plus')}</button>` : ''}
            <button class="icon-btn icon-btn-sm" data-act="collapse-col" data-col="${col.id}" title="${esc(t('collapseColumn'))}">${icon('collapse')}</button>
          </div>`}
        </div>`;
      }).join('')}
    </div>`;

  const empty = total === 0;
  const rows = visibleLanes.map((lane) => {
    const isDefault = lane.id === 0;
    const laneOver = lane.wip_limit > 0 && lane.open_count >= lane.wip_limit;
    return `<div class="board-row ${isDefault ? 'is-default-lane' : ''}" style="${gridStyle}" data-lane="${lane.id}">
      ${hasNamed ? (isDefault
        ? `<div class="lane-label lane-label-default" title="${esc(t('defaultLane'))}"></div>`
        : `<div class="lane-label">
            <div class="lane-name">${esc(lane.name || '')}</div>
            <div class="lane-meta"><span>${lane.task_count} ${esc(t('taskUnit'))}</span>
              ${lane.wip_limit > 0 ? `<span class="wip ${laneOver ? 'is-over' : ''}" title="${esc(t('laneWip'))}">${lane.open_count}/${lane.wip_limit}</span>` : ''}
            </div>
          </div>`) : ''}
      ${lane.columns.map((cell) => {
        const isCollapsed = c.collapsed.has(cell.id);
        const over = cell.wip_limit > 0 && cell.open_count >= cell.wip_limit;
        return `<div class="col-drop ${over ? 'is-over' : ''} ${isCollapsed ? 'is-collapsed' : ''} ${cell.is_done_column ? 'is-done-col' : ''}" data-col="${cell.id}" data-lane="${lane.id}">
          ${isCollapsed
            ? `<div class="col-collapsed-body">${cell.count ? `<span class="col-count-v">${cell.count}</span>` : ''}</div>`
            : `<div class="col-list" data-list data-col="${cell.id}" data-lane="${lane.id}">
                ${cell.tasks.map((task) => cardHtml(task, { draggable: editable })).join('')}
                ${editable ? quickAddRow(cell.id, lane.id) : ''}
                ${cell.tasks.length === 0 ? `<div class="col-hint">${esc(t('noTasksInColumn'))}</div>` : ''}
              </div>`}
        </div>`;
      }).join('')}
    </div>`;
  }).join('');

  const filtered = (b.filters || []).length > 0;
  const body = empty
    ? (filtered
      ? emptyState(t('filterNoResult'), t('filterClear'), 'clear-filter', 'search')
      : (columns.length ? emptyState(t('boardEmpty'), t('boardEmptyAction'), 'new-task', 'inbox')
        : emptyState(t('noColumns'), t('noColumnsAction'), 'goto-settings', 'settings')))
    : `<div class="board-grid" style="${gridStyle}">${head}${rows}</div>
       <div class="board-foot-hint">
         <span>${esc(t('savedAll'))}: ${total} ${esc(t('taskUnit'))}</span>
         <span class="board-legend">
           ${[0, 1, 2, 3].map((p) => `<span class="legend-item"><span class="prio-bar p${p}"></span>${esc(priorityLabel(p))}</span>`).join('')}
         </span>
       </div>`;

  c.host.innerHTML = `<div class="board-wrap">${body}</div>`;
  bind();
}

function quickAddRow(colId, laneId) {
  return `<form class="quick-add" data-quick data-col="${colId}" data-lane="${laneId}">
    <button class="quick-add-btn" type="button" data-act="quick-add-open">${icon('plus')}<span>${esc(t('quickAdd'))}</span></button>
    <div class="quick-add-box">
      <input class="input input-sm" name="title" placeholder="${esc(t('quickAddPlaceholder'))}" maxlength="300">
    </div>
  </form>`;
}

function aggregateColumn(b, colId) {
  let count = 0; let open = 0;
  for (const lane of b.swimlanes || []) {
    const cell = lane.columns.find((x) => x.id === colId);
    if (!cell) continue;
    count += cell.count;
    open += cell.open_count;
  }
  return { count, open };
}

/* ------------------------------------------------------------------ */
/* 事件                                                                */
/* ------------------------------------------------------------------ */
function bind() {
  const host = ctx.host;
  host.onclick = onClick;
  host.ondblclick = onDblClick;
  host.onchange = null;
  host.onsubmit = onSubmit;
  host.onkeydown = onKeydown;
  host.ondragstart = onDragStart;
  host.ondragover = onDragOver;
  host.ondragleave = onDragLeave;
  host.ondrop = onDrop;
  host.ondragend = onDragEnd;
  host.onfocusin = (e) => {
    const qa = e.target.closest('.quick-add');
    if (qa) qa.classList.add('is-active');
  };
  host.onfocusout = (e) => {
    const qa = e.target.closest('.quick-add');
    if (qa && !qa.contains(e.relatedTarget)) qa.classList.remove('is-active');
  };
}

function bindHostActions(root) {
  root.onclick = (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    if (act === 'reload') loadBoard();
    else if (act === 'clear-filter' && ctx) { ctx.filters = ''; if (ctx.onFiltersChange) ctx.onFiltersChange(''); loadBoard(); }
  };
}

async function onClick(e) {
  const c = ctx;
  if (!c) return;
  const actEl = e.target.closest('[data-act]');
  const card = e.target.closest('.card');
  if (actEl) {
    const act = actEl.dataset.act;
    if (act === 'collapse-col') toggleCollapse(Number(actEl.dataset.col), true);
    else if (act === 'expand-col') toggleCollapse(Number(actEl.dataset.col), false);
    else if (act === 'quick-add-open') {
      const form = actEl.closest('.quick-add');
      form.classList.add('is-active');
      form.querySelector('input').focus();
    } else if (act === 'new-task') {
      openQuickNew();
    } else if (act === 'goto-settings') {
      location.href = `/p/${encodeURIComponent(c.key)}/settings`;
    } else if (act === 'clear-filter') {
      c.filters = '';
      if (c.onFiltersChange) c.onFiltersChange('');
      loadBoard();
    } else if (card && card.dataset.taskId) {
      openTask(card.dataset.taskId, c.key);
    }
    return;
  }
  if (card && card.dataset.taskId) openTask(card.dataset.taskId, c.key);
}

function onDblClick(e) {
  const col = e.target.closest('.col-list');
  if (!col || !canEdit(ctx.key) || e.target.closest('.card')) return;
  const form = col.querySelector('.quick-add');
  if (form) { form.classList.add('is-active'); form.querySelector('input').focus(); }
}

function onKeydown(e) {
  const card = e.target.closest('.card');
  if (!card) return;
  if ((e.key === 'Enter' || e.key === ' ') && e.target === card) {
    e.preventDefault();
    openTask(card.dataset.taskId, ctx.key);
  }
}

async function onSubmit(e) {
  const form = e.target.closest('[data-quick]');
  if (!form) return;
  e.preventDefault();
  const input = form.querySelector('input');
  const title = input.value.trim();
  if (!title) return;
  const colId = Number(form.dataset.col);
  const laneId = Number(form.dataset.lane) || 0;
  input.value = '';
  try {
    const res = await api.post(`/api/projects/${encodeURIComponent(ctx.key)}/tasks`, { title, column_id: colId, swimlane_id: laneId });
    invalidateProject(ctx.key);
    insertCardOptimistic(res.task, 'end');
    if (res.warning === 'wip_limit') toast(t('toastWip'), 'warn');
    bumpColumn(colId, +1, res.task.status === 'open');
    input.focus();
  } catch (err) { toastError(err); }
}

function openQuickNew() {
  const c = ctx;
  const b = c.board;
  const cols = b.columns || [];
  const lanes = (b.swimlanes || []).filter((l) => l.id !== 0);
  openNewTaskModal({
    projectKey: c.key, columns: cols, swimlanes: lanes,
    defaults: { column_id: cols[0] ? cols[0].id : null },
    onCreated: () => loadBoard(),
  });
}

function toggleCollapse(colId, collapse) {
  const c = ctx;
  if (collapse) c.collapsed.add(colId); else c.collapsed.delete(colId);
  prefSet(`collapsed.${c.key}`, [...c.collapsed]);
  paint();
}

/* ------------------------------------------------------------------ */
/* 拖拽                                                                */
/* ------------------------------------------------------------------ */
function onDragStart(e) {
  const card = e.target.closest('.card');
  if (!card || !canEdit(ctx.key)) { e.preventDefault(); return; }
  ctx.drag = { id: Number(card.dataset.taskId), fromCard: card };
  e.dataTransfer.effectAllowed = 'move';
  try { e.dataTransfer.setData('text/plain', card.dataset.taskId); } catch (_) { /* safari */ }
  requestAnimationFrame(() => card.classList.add('is-dragging'));
}

function dropList(el) {
  return el && el.closest ? el.closest('.col-list') : null;
}

function onDragOver(e) {
  const list = dropList(e.target);
  if (!list || !ctx.drag) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  list.closest('.col-drop').classList.add('is-drag-over');
  const cards = [...list.querySelectorAll('.card:not(.is-dragging)')];
  let before = null;
  for (const card of cards) {
    const r = card.getBoundingClientRect();
    if (e.clientY < r.top + r.height / 2) { before = card; break; }
  }
  const ph = placeholderEl();
  if (before) list.insertBefore(ph, before); else list.insertBefore(ph, list.querySelector('.quick-add') || null);
  cleanupDropTargets(list);
}

function cleanupDropTargets(keep) {
  document.querySelectorAll('.col-drop.is-drag-over').forEach((el) => { if (el !== keep) el.classList.remove('is-drag-over'); });
  document.querySelectorAll('.col-list .drop-ph').forEach((ph) => { if (ph.parentElement !== keep) ph.remove(); });
}

function placeholderEl() {
  let ph = document.querySelector('.drop-ph');
  if (!ph) { ph = document.createElement('div'); ph.className = 'drop-ph'; }
  return ph;
}

function onDragLeave(e) {
  const list = dropList(e.target);
  if (!list) return;
  if (e.relatedTarget && list.contains(e.relatedTarget)) return;
  list.closest('.col-drop').classList.remove('is-drag-over');
}

function onDragEnd() {
  const ph = document.querySelector('.drop-ph');
  if (ph) ph.remove();
  document.querySelectorAll('.is-dragging').forEach((el) => el.classList.remove('is-dragging'));
  document.querySelectorAll('.col-drop.is-drag-over').forEach((el) => el.classList.remove('is-drag-over'));
  ctx.drag = null;
}

async function onDrop(e) {
  const list = dropList(e.target);
  const drag = ctx.drag;
  if (!list || !drag) return;
  e.preventDefault();
  const ph = document.querySelector('.drop-ph');
  const listEl = list;
  const colId = Number(listEl.dataset.col);
  const laneId = Number(listEl.dataset.lane) || 0;
  const card = drag.fromCard;
  let beforeId = null;
  if (ph && ph.parentElement === listEl) {
    let n = ph.nextElementSibling;
    while (n && !n.classList.contains('card')) n = n.nextElementSibling;
    if (n) beforeId = Number(n.dataset.taskId);
  }
  // 捕获原位置（DOM）+ 原泳道/列，用于回滚
  const prevParent = card.parentElement;
  const prevNext = card.nextElementSibling;
  const fromList = card.closest('.col-list');
  const oldCol = Number(fromList.dataset.col);
  const oldLane = Number(fromList.dataset.lane) || 0;
  if (ph) ph.remove();
  onDragEnd();
  ctx.drag = null;
  if (beforeId === drag.id) beforeId = null;
  const sameCell = oldCol === colId && oldLane === laneId;
  if (sameCell && (prevNext === null ? beforeId === null : beforeId === Number(prevNext.dataset.taskId))) return;

  // WIP 二次确认（前端 confirm，不阻断）
  const targetCell = cellOf(colId, laneId);
  if (targetCell && targetCell.wip_limit > 0 && (oldCol !== colId || oldLane !== laneId)
      && targetCell.open_count >= targetCell.wip_limit) {
    const ok = await confirmDialog({
      title: t('wipConfirmTitle'),
      body: t('wipConfirmBody', { column: targetCell.title, count: targetCell.open_count, limit: targetCell.wip_limit }),
      okText: t('wipConfirmOk'),
    });
    if (!ok) return;
  }

  // 乐观移动
  const target = beforeId ? [...listEl.querySelectorAll('.card')].find((x) => Number(x.dataset.taskId) === beforeId) : null;
  if (target) listEl.insertBefore(card, target); else listEl.insertBefore(card, listEl.querySelector('.quick-add') || null);
  card.classList.add('just-moved');
  setTimeout(() => card.classList.remove('just-moved'), 900);
  updateColCounts(oldCol, colId, oldLane, laneId);
  if (oldCol !== colId) bounceScroll(listEl);

  try {
    await optimistic({
      request: () => api.post(`/api/tasks/${drag.id}/move`, { column_id: colId, swimlane_id: laneId, ...(beforeId ? { before_task_id: beforeId } : {}) }),
      apply: () => {},
      rollback: () => {
        if (prevNext && prevNext.parentElement === prevParent) prevParent.insertBefore(card, prevNext);
        else if (prevParent) prevParent.insertBefore(card, prevParent.querySelector('.quick-add') || null);
        updateColCounts(colId, oldCol, laneId, oldLane);
      },
      failMessage: t('toastMoveFailed'),
    }).then((res) => {
      invalidateProject(ctx.key);
      if (res && res.warning === 'wip_limit') toast(t('toastWip'), 'warn');
      refreshCountsFromServer(res);
    });
  } catch (_) { /* toast 已由 optimistic 发出 */ }
}

function cellOf(colId, laneId) {
  const b = ctx && ctx.board;
  if (!b) return null;
  const lane = (b.swimlanes || []).find((l) => l.id === laneId);
  return lane ? lane.columns.find((x) => x.id === colId) : null;
}

function insertCardOptimistic(task, where) {
  const target = ctx.host.querySelector(`.col-list[data-col="${task.column_id}"][data-lane="${task.swimlane_id || 0}"]`);
  if (!target) { loadBoard(); return; }
  const hint = target.querySelector('.col-hint');
  if (hint) hint.remove();
  const tmp = document.createElement('div');
  tmp.innerHTML = cardHtml(task);
  const node = tmp.firstElementChild;
  if (where === 'end' || !where) target.insertBefore(node, target.querySelector('.quick-add') || null);
  else target.insertBefore(node, where);
  node.classList.add('just-added');
  setTimeout(() => node.classList.remove('just-added'), 700);
}

function bumpColumn(colId, delta, openDelta) {
  const head = ctx.host.querySelector(`.col-count[data-count="${colId}"]`);
  if (head) head.textContent = String(Math.max(0, Number(head.textContent || 0) + delta));
}

function updateColCounts(oldCol, newCol, oldLane, newLane) {
  // 用服务端 column_counts 更可靠；这里先做本地即时反馈
  if (oldCol !== newCol) {
    const o = ctx.host.querySelector(`.col-list[data-col="${oldCol}"][data-lane="${oldLane}"]`);
    const n = ctx.host.querySelector(`.col-list[data-col="${newCol}"][data-lane="${newLane}"]`);
    if (o) { const hint = o.querySelector('.col-hint'); if (!o.querySelector('.card') && !hint) o.insertAdjacentHTML('beforeend', `<div class="col-hint">${esc(t('noTasksInColumn'))}</div>`); }
    if (n) { const hint = n.querySelector('.col-hint'); if (hint) hint.remove(); }
  }
}

async function refreshCountsFromServer(res) {
  if (!res) return;
  if (res.tasks) {
    // 用服务端返回的目标单元顺序重排 DOM（去抖：连续拖拽时以最后为准）
    scheduleReorder(res);
  }
  if (res.column_counts) {
    for (const [cid, cc] of Object.entries(res.column_counts)) {
      const el = ctx.host.querySelector(`.col-count[data-count="${cid}"]`);
      const b = ctx.board;
      const col = (b.columns || []).find((x) => x.id === Number(cid));
      if (el) el.textContent = String(cc.count);
      if (col && col.wip_limit > 0) {
        const wipEl = el && el.parentElement.querySelector('.wip');
        if (wipEl) {
          wipEl.textContent = `${cc.count}/${col.wip_limit}`;
          wipEl.classList.toggle('is-over', cc.count >= col.wip_limit);
          wipEl.parentElement.parentElement.classList.toggle('is-over', cc.count >= col.wip_limit);
        }
      }
    }
  }
}

let reorderTimer = null;
let pendingReorder = null;
function scheduleReorder(res) {
  pendingReorder = res;
  clearTimeout(reorderTimer);
  reorderTimer = setTimeout(() => {
    const r = pendingReorder;
    pendingReorder = null;
    if (!r || !ctx) return;
    const t0 = r.task || {};
    const list = ctx.host.querySelector(`.col-list[data-col="${t0.column_id}"][data-lane="${t0.swimlane_id || 0}"]`);
    if (!list) return;
    const byId = new Map(r.tasks.map((x) => [x.id, x]));
    for (const card of [...list.querySelectorAll('.card')]) {
      const srv = byId.get(Number(card.dataset.taskId));
      if (!srv) continue;
      // 同步状态（是否已完成）到卡片样式
      card.classList.toggle('is-closed', srv.status === 'closed');
    }
    if (ctx.board) {
      const lane = ctx.board.swimlanes.find((l) => l.id === (t0.swimlane_id || 0));
      const cell = lane && lane.columns.find((c2) => c2.id === t0.column_id);
      if (cell) { cell.open_count = r.wip ? r.wip.count : cell.open_count; }
    }
  }, 150);
}

function bounceScroll(el) {
  el.classList.add('drop-bounce');
  setTimeout(() => el.classList.remove('drop-bounce'), 400);
}

/** 外部（抽屉保存后）通知看板刷新某个任务卡片。 */
export function boardRefresh() {
  if (!ctx) return;
  loadBoard();
}
