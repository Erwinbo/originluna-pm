// calendar.js — 月历：按 due_date 落卡，点击空白日期新建任务（/p/{key}/calendar?m=YYYY-MM）。
import { api } from './api.js';
import {
  t, esc, icon, skeleton, ymd, addDays, fmtDate, todayStr, monthTitle, msLabel,
} from './ui.js';
import { openNewTaskModal } from './store.js';
import { openTask } from './detail.js';

const MAX_VISIBLE = 3;
let st = null;

function parseMonth(raw) {
  const m = /^(\d{4})-(\d{1,2})$/.exec(raw || '');
  if (m) return new Date(+m[1], +m[2] - 1, 1);
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

export async function renderCalendar(host, key, { params = {}, meta } = {}) {
  const month = parseMonth(params.m);
  st = { host, key, month, meta, tasks: [], loading: true };
  paint();
  await loadMonth();
  return () => { st = null; };
}

async function loadMonth() {
  const s = st;
  const from = new Date(s.month.getFullYear(), s.month.getMonth(), 1);
  const to = new Date(s.month.getFullYear(), s.month.getMonth() + 1, 0);
  try {
    const data = await api.get(`/api/projects/${encodeURIComponent(s.key)}/calendar`, { from: ymd(from), to: ymd(to) });
    if (st !== s) return;
    s.tasks = data.tasks || [];
    s.loading = false;
    paint();
  } catch (err) {
    if (err.status === 401) return;
    s.loading = false;
    s.error = err;
    paint();
  }
}

function shiftMonth(delta) {
  const s = st;
  s.month = new Date(s.month.getFullYear(), s.month.getMonth() + delta, 1);
  const url = new URL(location.href);
  url.searchParams.set('m', `${s.month.getFullYear()}-${String(s.month.getMonth() + 1).padStart(2, '0')}`);
  history.replaceState(null, '', url.pathname + url.search);
  s.loading = true;
  s.tasks = [];
  paint();
  loadMonth();
}

function msByDate() {
  const map = new Map();
  for (const m of (st.meta && st.meta.milestones) || []) {
    if (!m.due_date) continue;
    if (!map.has(m.due_date)) map.set(m.due_date, []);
    map.get(m.due_date).push(m);
  }
  return map;
}

function paint() {
  const s = st;
  const host = s.host;
  const first = new Date(s.month.getFullYear(), s.month.getMonth(), 1);
  const lead = (first.getDay() + 6) % 7;
  const gridStart = addDays(first, -lead);
  const daysIn = new Date(s.month.getFullYear(), s.month.getMonth() + 1, 0).getDate();
  const cells = Math.ceil((lead + daysIn) / 7) * 7;
  const byDue = new Map();
  for (const task of s.tasks) {
    if (!byDue.has(task.due_date)) byDue.set(task.due_date, []);
    byDue.get(task.due_date).push(task);
  }
  const msm = msByDate();
  const today = todayStr();
  const dow = t('calWeek').split('|');

  const grid = s.loading
    ? `<div class="cal-grid-skel">${skeleton(4, 'column')}</div>`
    : Array.from({ length: cells }, (_, i) => {
      const d = addDays(gridStart, i);
      const ds = ymd(d);
      const inMonth = d.getMonth() === s.month.getMonth();
      const list = (byDue.get(ds) || []).sort((a, b) => (b.priority - a.priority) || (a.status === 'closed') - (b.status === 'closed'));
      const msList = msm.get(ds) || [];
      const shown = list.slice(0, MAX_VISIBLE);
      const more = list.length - shown.length;
      return `<div class="cal-cell ${inMonth ? '' : 'is-out'} ${ds === today ? 'is-today' : ''} ${d.getDay() === 0 || d.getDay() === 6 ? 'is-weekend' : ''}" data-day="${ds}">
        <div class="cal-date"><span class="cal-num">${d.getDate()}</span>
          ${d.getDate() === 1 ? `<span class="cal-month">${d.getMonth() + 1}月</span>` : ''}
          ${ds === today ? `<span class="cal-today-tag">${esc(t('today'))}</span>` : ''}
          <button class="cal-add" data-act="new-on" data-day="${ds}" title="${esc(t('calNewOn', { date: fmtDate(ds) }))}" aria-label="${esc(t('calNewOn', { date: fmtDate(ds) }))}">${icon('plus')}</button>
        </div>
        ${msList.length ? `<div class="cal-ms">${msList.map((m) => `<span class="cal-ms-chip ${m.is_hard ? 'is-hard' : ''} status-${esc(m.status)}" title="${esc(`${m.name} · ${msLabel(m.status)}`)}">${m.is_hard ? '<span class="star-small"></span>' : ''}${esc(m.name)}</span>`).join('')}</div>` : ''}
        <div class="cal-tasks">
          ${shown.map((task) => `<button class="cal-task prio-${Math.min(3, Math.max(0, task.priority))} ${task.is_overdue ? 'is-overdue' : ''} ${task.status === 'closed' ? 'is-closed' : ''}" data-task="${task.id}" title="${esc(task.key + ' ' + task.title)}">
            <span class="cal-task-key">${esc(task.key)}</span><span class="cal-task-title">${esc(task.title)}</span></button>`).join('')}
          ${more > 0 ? `<button class="cal-more" data-act="more" data-day="${ds}">${esc(t('calMore', { n: more }))}</button>` : ''}
        </div>
      </div>`;
    }).join('');

  host.innerHTML = `<div class="calendar">
    <div class="cal-toolbar">
      <button class="icon-btn" data-act="prev" aria-label="${esc(t('calPrev'))}">${icon('chevronLeft')}</button>
      <h2 class="cal-title">${esc(monthTitle(s.month))}</h2>
      <button class="icon-btn" data-act="next" aria-label="${esc(t('calNext'))}">${icon('chevronRight')}</button>
      <button class="btn btn-sm" data-act="today">${esc(t('calToday'))}</button>
      <span class="spacer"></span>
      ${!s.loading && s.tasks.length === 0 && !s.error ? `<span class="muted">${esc(t('calEmpty'))}</span>` : ''}
    </div>
    ${s.error ? `<div class="empty"><p>${esc(s.error.message || t('loadFailed'))}</p><button class="btn" data-act="reload">${esc(t('retry'))}</button></div>` : `
    <div class="cal-dow">${dow.map((w) => `<span>${esc(w)}</span>`).join('')}</div>
    <div class="cal-grid">${grid}</div>`}
  </div>`;
  bind();
}

function bind() {
  const s = st;
  s.host.onclick = (e) => {
    const act = e.target.closest('[data-act]');
    if (act) {
      if (act.dataset.act === 'prev') shiftMonth(-1);
      else if (act.dataset.act === 'next') shiftMonth(1);
      else if (act.dataset.act === 'today') {
        const now = new Date();
        st.month = new Date(now.getFullYear(), now.getMonth(), 1);
        const url = new URL(location.href);
        url.searchParams.delete('m');
        history.replaceState(null, '', url.pathname + url.search);
        st.loading = true; st.tasks = []; paint(); loadMonth();
      } else if (act.dataset.act === 'new-on') { e.stopPropagation(); openNew(act.dataset.day); }
      else if (act.dataset.act === 'more') openDay(act.dataset.day);
      else if (act.dataset.act === 'reload') loadMonth();
      return;
    }
    const task = e.target.closest('[data-task]');
    if (task) { openTask(task.dataset.task, st.key); return; }
    const cell = e.target.closest('[data-day]');
    if (cell) openNew(cell.dataset.day);
  };
}

function openNew(day) {
  const s = st;
  const meta = s.meta;
  openNewTaskModal({
    projectKey: s.key, columns: meta.columns, swimlanes: meta.swimlanes, milestoneList: meta.milestones,
    defaults: { due_date: day || todayStr() },
    onCreated: () => loadMonth(),
  });
}

function openDay(day) {
  // “另有 n 项”：左侧弹出当日完整列表（复用抽屉右侧位置不冲突，直接滚动到该日并展开）
  const s = st;
  const cell = s.host.querySelector(`[data-day="${day}"]`);
  if (!cell) return;
  cell.classList.toggle('is-expanded');
  const more = cell.querySelector('[data-act=more]');
  if (more) more.textContent = cell.classList.contains('is-expanded') ? t('close') : more.textContent;
}
