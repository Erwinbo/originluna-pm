// list.js — 列表视图：排序、行内改状态/负责人/截止、批量操作、CSV 导出（/p/{key}?view=list）。
import { api, optimistic } from './api.js';
import {
  t, esc, icon, avatar, skeleton, emptyState, toast, toastError, fmtRelative, fmtDateFull, todayStr,
  priorityLabel, confirmDialog, downloadBlob, csvCell, fmtDate, DASH,
} from './ui.js';
import { store, invalidateProject, canEdit, userOptions, openNewTaskModal } from './store.js';
import { openTask } from './detail.js';

const PAGE_SIZE = 100;
const SORT_OPTIONS = [
  ['position', 'sortPosition'], ['-updated', 'sortUpdated'], ['due', 'sortDue'], ['-due', 'sortDue'],
  ['priority', 'sortPriority'], ['title', 'sortTitle'], ['id', 'colKey'], ['-id', 'colKey'],
];
const COLS = [
  { id: 'key', label: 'colKey', sort: 'id' },
  { id: 'title', label: 'colTitle', sort: 'title' },
  { id: 'status', label: 'colStatus' },
  { id: 'column', label: 'colColumn' },
  { id: 'swimlane', label: 'colSwimlane' },
  { id: 'assignee', label: 'colAssignee', sort: 'assignee' },
  { id: 'priority', label: 'colPriority', sort: 'priority' },
  { id: 'start', label: 'colStart' },
  { id: 'due', label: 'colDue', sort: 'due' },
  { id: 'milestone', label: 'colMilestone' },
  { id: 'progress', label: 'colProgress' },
  { id: 'updated', label: 'colUpdated', sort: '-updated' },
];

let st = null;

export async function renderList(host, key, { params = {}, meta, filters = '', onFiltersChange } = {}) {
  const sort = params.sort || 'position';
  const status = params.status || '';
  st = { host, key, meta, filters, sort, status, page: 1, selected: new Set(), tasks: [], total: 0, users: [], loading: true, onFiltersChange };
  paint();
  await loadUsers();
  await loadRows();
  return () => { st = null; };
}

export function currentListFilters() { return st ? st.filters : ''; }

function effFilters() {
  const parts = [];
  if (st.filters) parts.push(st.filters);
  if (st.status) parts.push(`status:${st.status}`);
  return parts.join(' ');
}

async function loadUsers() {
  try {
    const meta = await (store.meta.get(st.key) ? Promise.resolve(store.meta.get(st.key)) : api.get(`/api/projects/${encodeURIComponent(st.key)}`));
    st.users = meta.members.map((m) => ({ id: m.user_id, username: m.username, display_name: m.display_name, color: m.color, is_active: m.is_active }));
  } catch (_) { st.users = []; }
}

async function loadRows() {
  const s = st;
  if (!s) return;
  s.loading = true;
  paintRows();
  try {
    const data = await api.get(`/api/projects/${encodeURIComponent(s.key)}/tasks`, {
      filters: effFilters() || undefined, sort: s.sort, page: s.page, page_size: PAGE_SIZE, view: 'list',
    });
    if (!st || st !== s) return;
    s.tasks = data.tasks || [];
    s.total = data.total || 0;
    s.loading = false;
    for (const id of [...s.selected]) if (!s.tasks.some((x) => x.id === id)) s.selected.delete(id);
    paint();
  } catch (err) {
    if (err.status === 401) return;
    s.loading = false;
    s.error = err;
    paint();
  }
}

function toolHtml() {
  const s = st;
  if (s.loading) return `<div class="sk sk-line w40"></div>`;
  const pages = Math.max(1, Math.ceil(s.total / PAGE_SIZE));
  return `<div class="list-tools">
    <div class="seg" role="group" aria-label="${esc(t('colStatus'))}">
      ${[['', 'countTotal'], ['open', 'statusOpen'], ['closed', 'statusClosed']].map(([v, k]) =>
        `<button class="seg-btn ${s.status === v ? 'is-active' : ''}" data-act="status" data-status="${v}">${esc(t(k))}</button>`).join('')}
    </div>
    <label class="inline-label">${esc(t('sortBy'))}
      <select class="select select-sm" data-act="sort">
        ${SORT_OPTIONS.filter(([v], i, arr) => arr.findIndex((x) => x[1] === x[1] && x[0] === v) === i)
          .map(([v, k]) => `<option value="${v}"${s.sort === v ? ' selected' : ''}>${esc(t(k))}${v === '-due' ? ' ↓' : v === '-updated' || v === '-id' ? ' ↓' : ''}</option>`).join('')}
      </select></label>
    <span class="spacer"></span>
    <button class="btn btn-sm" data-act="export">${icon('download')}${esc(t('exportCsv'))}</button>
    ${s.page > 1 || pages > 1 ? `<span class="pager">
      <button class="icon-btn icon-btn-sm" data-act="prev" ${s.page <= 1 ? 'disabled' : ''} aria-label="${esc(t('pagePrev'))}">${icon('chevronLeft')}</button>
      <span class="muted">${esc(t('pageInfo', { page: s.page, pages, total: s.total }))}</span>
      <button class="icon-btn icon-btn-sm" data-act="next" ${s.page >= pages ? 'disabled' : ''} aria-label="${esc(t('pageNext'))}">${icon('chevronRight')}</button>
    </span>` : ''}
  </div>`;
}

function batchHtml() {
  const n = st.selected.size;
  if (!n || !canEdit(st.key)) return '';
  return `<div class="batch-bar glass" role="toolbar">
    <span class="batch-count">${esc(t('selectedN', { n }))}</span>
    <span class="batch-sep"></span>
    <select class="select select-sm" data-act="batch-assignee">
      <option value="">${esc(t('batchAssignee'))}…</option>
      <option value="__none__">${esc(t('unassignedOpt'))}</option>
      ${st.users.map((u) => `<option value="${u.id}">${esc(u.display_name || u.username)}</option>`).join('')}
    </select>
    <button class="btn btn-sm" data-act="batch-close">${icon('check')}${esc(t('batchClose'))}</button>
    <button class="btn btn-sm" data-act="batch-open">${icon('refresh')}${esc(t('batchOpen'))}</button>
    <button class="btn btn-sm btn-ghost" data-act="batch-clear">${esc(t('batchClear'))}</button>
  </div>`;
}

function paint() {
  const s = st;
  const host = s.host;
  const editable = canEdit(s.key);
  const sortBase = s.sort.replace(/^-/, '');
  const aria = sortBase;
  const table = `<div class="table-wrap">
    <table class="data-table list-table">
      <thead><tr>
        <th class="th-check">${editable ? `<input type="checkbox" data-act="select-all" aria-label="${esc(t('selectAll'))}" ${s.tasks.length && s.tasks.every((x) => s.selected.has(x.id)) ? 'checked' : ''}>` : ''}</th>
        ${COLS.map((c) => `<th class="${c.sort ? 'th-sort' : ''} ${aria === c.sort ? 'is-sorted' : ''}" ${c.sort ? `data-act="sort" data-sort="${sortFor(c)}" tabindex="0" role="button"` : ''}>${esc(t(c.label))}${c.sort ? `<span class="sort-ind">${aria === c.sort ? (s.sort.startsWith('-') ? '↓' : '↑') : ''}</span>` : ''}</th>`).join('')}
      </tr></thead>
      <tbody data-rows>${rowsHtml(s, editable)}</tbody>
    </table>
  </div>`;
  host.innerHTML = `<div class="list-view">${toolHtml()}${batchHtml()}${table}</div>`;
  bind();
}

function sortFor(col) {
  if (!col.sort) return '';
  // 点击同一列切换升降序
  return st.sort === col.sort ? `-${col.sort}` : col.sort;
}

function priorityChip(p) {
  const v = Math.min(3, Math.max(0, Number(p) || 0));
  return `<span class="prio-chip p${v}">${esc(priorityLabel(v))}</span>`;
}

function rowsHtml(s, editable) {
  if (s.loading) return `<tr><td colspan="13">${skeleton(1, 'row')}</td></tr>`;
  if (!s.tasks.length) {
    const filtered = !!(s.filters || s.status);
    return `<tr><td colspan="13">${filtered
      ? emptyState(t('listEmpty'), t('listEmptyAction'), 'clear-filter', 'search')
      : emptyState(t('listEmpty'), t('newTask'), 'new-task', 'inbox')}</td></tr>`;
  }
  const today = todayStr();
  return s.tasks.map((task) => {
    const dueTone = task.is_overdue ? 'is-overdue' : task.due_date === today ? 'is-today' : '';
    const sel = s.selected.has(task.id);
    const prog = task.subtasks_total ? `${task.subtasks_done}/${task.subtasks_total}` : (task.status === 'closed' ? '100%' : '0%');
    const pct = task.subtasks_total ? Math.round(100 * task.subtasks_done / task.subtasks_total) : (task.status === 'closed' ? 100 : 0);
    return `<tr class="${sel ? 'is-selected' : ''}" data-row="${task.id}">
      <td class="td-check">${editable ? `<input type="checkbox" data-act="select" data-id="${task.id}" ${sel ? 'checked' : ''} aria-label="${esc(task.key)}">` : ''}</td>
      <td class="mono"><a class="task-key-link" href="#" data-open="${task.id}">${esc(task.key)}</a></td>
      <td class="td-title"><button class="link-title" data-open="${task.id}">${esc(task.title)}</button>
        ${task.is_blocked ? `<span class="blocked-dot" title="${esc(t('blocked'))}"></span>` : ''}
        ${task.tags && task.tags.length ? `<span class="row-tags">${task.tags.slice(0, 2).map((x) => `<span class="chip chip-xs" style="--tag:${esc(x.color || '#8e8e93')}">${esc(x.name)}</span>`).join('')}</span>` : ''}</td>
      <td>${task.status === 'closed' ? `<span class="pill pill-done">${esc(t('statusClosed'))}</span>` : `<span class="pill pill-open">${esc(t('statusOpen'))}</span>`}</td>
      <td>${editable ? `<select class="select inline-select" data-edit="column_id" data-id="${task.id}">${columnOptions(s, task.column_id)}</select>` : esc(task.column_title || '')}</td>
      <td>${esc(task.swimlane_name || t('defaultLane'))}</td>
      <td>${editable ? `<select class="select inline-select" data-edit="assignee_id" data-id="${task.id}">${userOptions(s.users, task.assignee_id)}</select>` : (task.assignee_name ? `${avatar({ display_name: task.assignee_name, color: colorOfUser(task.assignee_id) }, 'xs')}<span class="cell-name">${esc(task.assignee_name)}</span>` : esc(DASH))}</td>
      <td>${priorityChip(task.priority)}</td>
      <td class="nowrap">${task.start_date ? esc(fmtDate(task.start_date)) : esc(DASH)}</td>
      <td class="nowrap">${editable
        ? `<input type="date" class="input inline-date ${dueTone}" data-edit="due_date" data-id="${task.id}" value="${esc(task.due_date || '')}">`
        : `<span class="${dueTone}">${task.due_date ? esc(fmtDate(task.due_date)) : esc(DASH)}</span>`}</td>
      <td class="nowrap">${task.milestone_name ? `<span class="ms-inline" title="${esc(task.milestone_name)}">${task.is_hard_milestone ? '<span class="star-glyph"></span>' : ''}${esc(task.milestone_name)}</span>` : esc(DASH)}</td>
      <td><span class="progress-inline" title="${esc(t('progress'))}"><span style="width:${pct}%"></span></span><span class="muted">${prog}</span></td>
      <td class="nowrap muted">${esc(fmtRelative(task.updated_at))}</td>
    </tr>`;
  }).join('');
}

function colorOfUser(id) {
  const u = st.users.find((x) => x.id === id);
  return (u && u.color) || '#8e8e93';
}

function columnOptions(s, cur) {
  const cols = (s.meta && s.meta.columns) || [];
  return cols.map((c) => `<option value="${c.id}"${c.id === cur ? ' selected' : ''}>${esc(c.title)}</option>`).join('');
}

function paintRows() {
  const s = st;
  if (!s) return;
  const tbody = s.host.querySelector('[data-rows]');
  if (tbody) tbody.innerHTML = rowsHtml(s, canEdit(s.key));
  const tools = s.host.querySelector('.list-tools');
  if (tools) tools.outerHTML = toolHtml();
}

function bind() {
  const host = st.host;
  host.onclick = onClick;
  host.onchange = onChange;
  host.onkeydown = (e) => {
    if (e.key === 'Enter' && e.target.matches('th[data-act=sort]')) { e.preventDefault(); handleSort(e.target.dataset.sort); }
  };
}

function handleSort(sort) {
  if (!sort) return;
  st.sort = sort;
  st.page = 1;
  const url = new URL(location.href);
  url.searchParams.set('view', 'list');
  url.searchParams.set('sort', sort);
  history.replaceState(null, '', url.pathname + url.search);
  loadRows();
}

async function onClick(e) {
  const s = st;
  const el = e.target.closest('[data-act]');
  if (!el) {
    const open = e.target.closest('[data-open]');
    if (open) { e.preventDefault(); openTask(open.dataset.open, s.key); }
    return;
  }
  const act = el.dataset.act;
  try {
    if (act === 'sort') { handleSort(el.dataset.sort); return; }
    if (act === 'status') {
      s.status = el.dataset.status; s.page = 1; paint(); loadRows(); return;
    }
    if (act === 'prev') { s.page = Math.max(1, s.page - 1); loadRows(); return; }
    if (act === 'next') { s.page += 1; loadRows(); return; }
    if (act === 'export') { await exportCsv(); return; }
    if (act === 'clear-filter') {
      s.filters = ''; s.status = ''; s.page = 1;
      if (s.onFiltersChange) s.onFiltersChange('');
      paint(); loadRows(); return;
    }
    if (act === 'new-task') {
      openNewTaskModal({ projectKey: s.key, columns: s.meta.columns, swimlanes: s.meta.swimlanes, milestoneList: s.meta.milestones, onCreated: () => loadRows() });
      return;
    }
    if (act === 'select') {
      const id = Number(el.dataset.id);
      if (el.checked) s.selected.add(id); else s.selected.delete(id);
      el.closest('tr').classList.toggle('is-selected', el.checked);
      const bar = s.host.querySelector('.batch-bar');
      if (bar) bar.outerHTML = batchHtml(); else paint();
      return;
    }
    if (act === 'select-all') {
      s.selected.clear();
      if (el.checked) s.tasks.forEach((x) => s.selected.add(x.id));
      paint();
      return;
    }
    if (act === 'batch-clear') { s.selected.clear(); paint(); return; }
    if (act === 'batch-close' || act === 'batch-open') {
      const close = act === 'batch-close';
      const ids = [...s.selected];
      if (close && !(await confirmDialog({ title: t('batchStatus'), body: t('batchConfirmClose', { n: ids.length }), okText: t('batchClose') }))) return;
      await runBatch(ids, async (id) => { await api.post(`/api/tasks/${id}/${close ? 'close' : 'open'}`, {}); });
      return;
    }
  } catch (err) { if (err.status !== 401) toastError(err); }
}

async function onChange(e) {
  const s = st;
  const el = e.target;
  try {
    if (el.dataset.act === 'batch-assignee') {
      const v = el.value;
      if (!v) return;
      const value = v === '__none__' ? null : Number(v);
      el.value = '';
      const ids = [...s.selected];
      await runBatch(ids, async (id) => { await api.patch(`/api/tasks/${id}`, { assignee_id: value }); });
      return;
    }
    if (el.dataset.act === 'sort') { handleSort(el.value); return; }
    const field = el.dataset.edit;
    if (!field) return;
    const id = Number(el.dataset.id);
    const task = s.tasks.find((x) => x.id === id);
    if (!task) return;
    let value = el.value;
    if (field === 'assignee_id') value = value === '' ? null : Number(value);
    else if (field === 'column_id') value = Number(value);
    else if (field === 'due_date') value = value || null;
    const old = task[field];
    if (old === value) return;
    if (field === 'column_id') {
      // 列 = 状态：走 move（服务端同步 open/closed 并写流转审计）
      await optimistic({
        request: () => api.post(`/api/tasks/${id}/move`, { column_id: value, swimlane_id: task.swimlane_id || 0 }),
        apply: () => { task.column_id = value; const c = s.meta.columns.find((x) => x.id === value); task.column_title = c ? c.title : ''; },
        rollback: () => { task.column_id = old; },
        settle: (res) => {
          if (res && res.warning === 'wip_limit') toast(t('toastWip'), 'warn');
          if (res && res.task) Object.assign(task, res.task);
        },
      });
    } else {
      await optimistic({
        request: () => api.patch(`/api/tasks/${id}`, { [field]: value }),
        apply: () => {
          task[field] = value;
          if (field === 'assignee_id') { const u = s.users.find((x) => x.id === value); task.assignee_name = u ? (u.display_name || u.username) : null; }
          if (field === 'due_date') { task.is_overdue = !!(value && value < todayStr() && task.status === 'open'); }
        },
        rollback: () => { task[field] = old; },
        settle: (res) => { if (res && res.task) Object.assign(task, res.task); },
      });
    }
    invalidateProject(s.key);
    toast(t('toastSaved'), 'success');
    paintRows();
  } catch (err) {
    if (err.status !== 401) toastError(err);
    paintRows();
  }
}

/** 批量：并行 PATCH，失败的不影响其它；结束后一并刷新。 */
async function runBatch(ids, fn) {
  const results = await Promise.allSettled(ids.map((id) => fn(id)));
  const failed = results.filter((r) => r.status === 'rejected');
  invalidateProject(st.key);
  st.selected.clear();
  if (failed.length) toast(failed[0].reason && failed[0].reason.message || t('errorNetwork'), 'error');
  else toast(t('batchDone', { n: ids.length }), 'success');
  await loadRows();
}

/** CSV 导出：读全部页（page_size 上限 1000），按当前排序与筛选。 */
async function exportCsv() {
  const s = st;
  let all = [];
  let page = 1;
  for (;;) {
    const data = await api.get(`/api/projects/${encodeURIComponent(s.key)}/tasks`, {
      filters: effFilters() || undefined, sort: s.sort, page, page_size: 1000, view: 'list',
    });
    all = all.concat(data.tasks || []);
    if (!data.tasks || data.tasks.length < 1000 || all.length >= (data.total || 0)) break;
    page += 1;
  }
  const header = ['编号', '标题', '状态', '列', '泳道', '负责人', '优先级', '开始', '截止', '里程碑', '子任务进度', '标签', '更新时间'];
  const lines = [header.map(csvCell).join(',')];
  for (const x of all) {
    lines.push([
      x.key, x.title, x.status === 'closed' ? t('statusClosed') : t('statusOpen'), x.column_title || '',
      x.swimlane_name || t('defaultLane'), x.assignee_name || '', priorityLabel(x.priority),
      x.start_date || '', x.due_date || '', x.milestone_name || (x.is_hard_milestone ? '' : ''),
      `${x.subtasks_done}/${x.subtasks_total}`, (x.tags || []).map((tg) => tg.name).join(' '),
      String(x.updated_at || '').replace('T', ' '),
    ].map(csvCell).join(','));
  }
  // BOM 让 Excel 正确识别 UTF-8 中文
  downloadBlob('\uFEFF' + lines.join('\r\n'), `${s.key}-tasks-${todayStr()}.csv`, 'text/csv;charset=utf-8');
  toast(t('csvDone'), 'success');
}
