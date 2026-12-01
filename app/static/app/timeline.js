// timeline.js — 甘特：周/月缩放、按泳道/负责人分组、今日线、里程碑菱形（★ 加粗）、逾期红边。
// 说明：产品规格与后端周报中的刚性节点符号为 “⭐”，UI 统一用内联 SVG 五角星（无 emoji）。
import { api } from './api.js';
import {
  t, esc, skeleton, emptyState, parseDate, ymd, addDays, startOfWeek, dayDiff, isoWeekKey, weekTitle,
  monthTitle, openModal,
} from './ui.js';
import { store, openNewTaskModal } from './store.js';
import { openTask } from './detail.js';

const ROW_H = 34;
const LABEL_W = 268;
let st = null;

export async function renderTimeline(host, key, { params = {} } = {}) {
  const zoom = params.zoom === 'month' ? 'month' : 'week';
  const group = params.group === 'assignee' ? 'assignee' : 'lane';
  st = { host, key, zoom, group, tasks: [], milestones: [], meta: null };
  host.innerHTML = `<div class="gantt-wrap">${skeleton(8, 'row')}</div>`;
  try {
    const meta = store.meta.get(key) || (await api.get(`/api/projects/${encodeURIComponent(key)}`));
    const tasks = await api.get(`/api/projects/${encodeURIComponent(key)}/timeline`);
    st.tasks = tasks || [];
    st.meta = meta;
    st.milestones = (meta && meta.milestones) || [];
    // 长周期项目（如 18 个月建厂）默认按月视图，否则周视图要横向拖很久才能看到里程碑
    if (!params.zoom) {
      const dates = [];
      for (const tk of st.tasks) { if (tk.start) dates.push(parseDate(tk.start)); if (tk.due) dates.push(parseDate(tk.due)); }
      for (const m of st.milestones) if (m.due_date) dates.push(parseDate(m.due_date));
      if (dates.length) {
        const span = dayDiff(dates.reduce((a, b) => (a < b ? a : b)), dates.reduce((a, b) => (a > b ? a : b)));
        if (span > 180) st.zoom = 'month';
      }
    }
    paint();
  } catch (err) {
    if (err.status === 401) return () => {};
    host.innerHTML = `<div class="empty"><p>${esc(err.message || t('loadFailed'))}</p><button class="btn" data-act="retry">${esc(t('retry'))}</button></div>`;
    host.querySelector('[data-act=retry]').onclick = () => renderTimeline(host, key, { params: {} });
  }
  return () => { st = null; };
}

function range() {
  const today = new Date();
  const dates = [];
  for (const task of st.tasks) {
    if (task.start) dates.push(parseDate(task.start));
    if (task.due) dates.push(parseDate(task.due));
  }
  for (const m of st.milestones) if (m.due_date) dates.push(parseDate(m.due_date));
  let min = addDays(today, -7);
  let max = addDays(today, 21);
  if (dates.length) {
    const realMin = dates.reduce((a, b) => (a < b ? a : b));
    const realMax = dates.reduce((a, b) => (a > b ? a : b));
    min = realMin < min ? addDays(startOfWeek(realMin), -7) : min;
    max = realMax > max ? addDays(realMax, 7) : max;
  }
  if (st.zoom === 'month') {
    const m0 = new Date(min.getFullYear(), min.getMonth(), 1);
    let cur = m0;
    const cols = [];
    while (cur <= max) {
      const next = new Date(cur.getFullYear(), cur.getMonth() + 1, 1);
      cols.push({ from: cur, to: addDays(next, -1), label: monthTitle(cur), days: dayDiff(cur, addDays(next, -1)) + 1 });
      cur = next;
    }
    const totalDays = dayDiff(cols[0].from, cols[cols.length - 1].to) + 1;
    return { from: cols[0].from, to: cols[cols.length - 1].to, cols, dayWidth: Math.max(4, Math.round((cols.length * 120) / totalDays)) };
  }
  const from = startOfWeek(min);
  const to = addDays(startOfWeek(max), 6);
  const cols = [];
  for (let d = new Date(from); d <= to; d = addDays(d, 1)) {
    cols.push({ from: new Date(d), dow: (d.getDay() + 6) % 7, day: d.getDate(), month: d.getMonth() + 1 });
  }
  return { from, to, cols, dayWidth: 34 };
}

function groups() {
  const map = new Map();
  for (const task of st.tasks) {
    let gid;
    let name;
    if (st.group === 'assignee') {
      gid = task.assignee_id || 0;
      name = task.assignee || t('unassigned');
    } else {
      gid = task.swimlane_id || 0;
      name = task.swimlane || t('defaultLane');
    }
    if (!map.has(gid)) map.set(gid, { id: gid, name, tasks: [] });
    map.get(gid).tasks.push(task);
  }
  const list = [...map.values()];
  list.sort((a, b) => {
    if (a.id === 0) return -1;
    if (b.id === 0) return 1;
    if (st.group === 'lane') {
      const la = st.meta.swimlanes.find((x) => x.id === a.id);
      const lb = st.meta.swimlanes.find((x) => x.id === b.id);
      return (la ? la.position : 0) - (lb ? lb.position : 0);
    }
    return String(a.name).localeCompare(String(b.name), 'zh-CN');
  });
  return list;
}

function pctOfDay(R, d) {
  const total = dayDiff(R.from, R.to) + 1;
  return (dayDiff(R.from, d) / total) * 100;
}

function barGeometry(task, R) {
  const total = dayDiff(R.from, R.to) + 1;
  let s = task.start ? parseDate(task.start) : null;
  let e = task.due ? parseDate(task.due) : null;
  if (!s && e) s = addDays(e, -3);
  if (s && !e) e = addDays(s, 3);
  if (!s || !e) return null;
  if (e < s) e = s;
  const startOffset = Math.max(0, dayDiff(R.from, s));
  const endOffset = Math.min(total, dayDiff(R.from, e) + 1);
  if (endOffset <= 0 || startOffset >= total) return null; // 完全在视野之外
  return {
    left: (startOffset / total) * 100,
    width: (Math.max(1, endOffset - startOffset) / total) * 100,
  };
}

function paint() {
  const host = st.host;
  const R = range();
  const gs = groups();
  const today = new Date();
  const todayPct = pctOfDay(R, today);
  const todayVisible = todayPct >= 0 && todayPct <= 100;

  // 里程碑：按日期聚合，刚性优先
  const msByDay = new Map();
  for (const m of st.milestones) {
    const d = parseDate(m.due_date);
    if (!d || d < R.from || d > R.to) continue;
    if (!msByDay.has(m.due_date)) msByDay.set(m.due_date, []);
    msByDay.get(m.due_date).push(m);
  }
  const msMarkers = [...msByDay.entries()].map(([date, list]) => {
    list.sort((a, b) => b.is_hard - a.is_hard);
    const hard = list.some((m) => m.is_hard);
    const main = list[0];
    const tipLines = list.map((m) => `${m.is_hard ? '[刚性] ' : ''}${m.name} · ${m.due_date}${m.gate ? ' · ' + m.gate : ''}`);
    return `<button class="ms-marker ${hard ? 'is-hard' : ''} status-${esc(main.status)}" style="left:${pctOfDay(R, parseDate(date))}%"
      data-ms-tip="${esc(JSON.stringify(tipLines))}"
      title="${esc(list.map((m) => (m.is_hard ? '[刚性] ' : '') + m.name).join('，'))}">
      <span class="ms-diamond">${hard ? '<span class="ms-star"></span>' : ''}</span></button>`;
  }).join('');

  const dw = R.dayWidth;
  const trackW = `${(dayDiff(R.from, R.to) + 1) * dw}px`;
  const headCols = st.zoom === 'month'
    ? R.cols.map((c) => `<div class="tl-col is-month" style="width:${c.days * dw}px"><span class="tl-month">${esc(c.label)}</span></div>`).join('')
    : R.cols.map((c, i) => {
      const isToday = dayDiff(c.from, today) === 0;
      const label = c.dow === 0 ? `${c.month}/${c.day}` : String(c.day);
      return `<div class="tl-col ${c.dow >= 5 ? 'is-weekend' : ''} ${isToday ? 'is-today' : ''} ${c.dow === 0 ? 'is-week-start' : ''}" style="width:${dw}px">
        <span class="tl-dow">${['一', '二', '三', '四', '五', '六', '日'][c.dow]}</span>
        <span class="tl-day">${label}</span>
        ${i === 0 || c.day === 1 ? `<span class="tl-month-tag">${c.month}月</span>` : ''}
      </div>`;
    }).join('');

  const rowsHtml = gs.map((g) => {
    const lane = st.group === 'lane' && g.id ? st.meta.swimlanes.find((l) => l.id === g.id) : null;
    const openN = g.tasks.filter((x) => x.status === 'open').length;
    // 标签排布：标签从条右端开始；与同一泳道里已排布标签冲突时换到下一行（行高随之增高）
    const occupied = [];
    const rows = g.tasks.map((task) => {
      const geo = barGeometry(task, R);
      if (!geo) return null;
      const label = `${task.key} · ${task.title}`;
      const labelPx = label.length * 6.4 + 10;
      const startPx = ((dayDiff(R.from, parseDate(task.start || task.due)) ) * dw);
      const barPx = (dayDiff(parseDate(task.start || task.due), parseDate(task.due || task.start)) + 1) * dw;
      const labelStart = startPx + Math.max(barPx, 12) + 6;
      const labelEnd = labelStart + labelPx;
      let row = 0;
      while (occupied.some((o) => o.row === row && !(labelEnd < o.start - 4 || labelStart > o.end + 4))) row += 1;
      occupied.push({ row, start: labelStart, end: labelEnd });
      return { task, geo, row, label };
    }).filter(Boolean);
    const laneH = (Math.max(0, ...rows.map((r) => r.row)) + 1) * 18 + 12;
    const bars = rows.map(({ task, geo, row, label }) => {
      const tip = `${task.key} ${task.title}\n${task.start || ''} → ${task.due || ''}${task.estimated ? `\n${t('ganttEstimated')}` : ''}\n${t('progress')}: ${task.progress}%`;
      // 条够宽时把编号写在条内；否则只显示色条，标题用 ::after 画在条右侧（见 CSS）
      const inline = geo.width > 11;
      const labelTop = 6 + row * 18;
      return `<button class="tl-bar prio-${Math.min(3, Math.max(0, task.priority))} ${task.is_overdue ? 'is-overdue' : ''} ${task.status === 'closed' ? 'is-closed' : ''} ${task.estimated ? 'is-estimated' : ''} ${inline ? 'is-inline' : ''}"
        style="left:${geo.left}%;width:${geo.width}%;top:${labelTop}px" data-task-id="${task.id}" data-label="${esc(label)}" title="${esc(tip)}" aria-label="${esc(tip)}">
        <span class="tl-bar-fill" style="width:${Math.max(0, Math.min(100, task.progress || 0))}%"></span>
        <span class="tl-bar-label">${esc(task.key)}</span>
      </button>`;
    }).join('');
    return `<div class="tl-row" style="--row-h:${laneH}px">
      <div class="tl-label" title="${esc(g.name)}">
        <span class="tl-label-name">${esc(g.name)}</span>
        <span class="tl-label-meta">${g.tasks.length} ${esc(t('taskUnit'))}${lane && lane.wip_limit ? ` · <span class="wip ${openN >= lane.wip_limit ? 'is-over' : ''}">${openN}/${lane.wip_limit}</span>` : ''}</span>
      </div>
      <div class="tl-track">${bars}</div>
    </div>`;
  }).join('');

  const weekCount = Math.round((dayDiff(R.from, R.to) + 1) / 7);
  host.innerHTML = `<div class="gantt">
    <div class="gantt-toolbar">
      <div class="seg" role="group" aria-label="${esc(t('zoomWeek'))}/${esc(t('zoomMonth'))}">
        <button class="seg-btn ${st.zoom === 'week' ? 'is-active' : ''}" data-act="zoom" data-zoom="week">${esc(t('zoomWeek'))}</button>
        <button class="seg-btn ${st.zoom === 'month' ? 'is-active' : ''}" data-act="zoom" data-zoom="month">${esc(t('zoomMonth'))}</button>
      </div>
      <div class="seg" role="group">
        <button class="seg-btn ${st.group === 'lane' ? 'is-active' : ''}" data-act="group" data-group="lane">${esc(t('groupByLane'))}</button>
        <button class="seg-btn ${st.group === 'assignee' ? 'is-active' : ''}" data-act="group" data-group="assignee">${esc(t('groupByAssignee'))}</button>
      </div>
      <span class="gantt-range">${esc(st.zoom === 'week' ? `${weekTitle(R.from)} · ${weekCount} 周` : `${monthTitle(R.from)} – ${monthTitle(R.to)}`)}</span>
      <span class="gantt-legend">
        <span class="legend-item"><span class="legend-diamond"></span>${esc(t('ganttMilestoneLegend'))}</span>
        <span class="legend-item"><span class="legend-bar is-overdue"></span>${esc(t('ganttOverdueLegend'))}</span>
        <span class="legend-item"><span class="legend-bar is-estimated"></span>${esc(t('ganttEstimated'))}</span>
        <span class="legend-item"><span class="legend-line"></span>${esc(t('ganttToday'))}</span>
      </span>
    </div>
    ${st.tasks.length === 0
      ? emptyState(t('ganttEmpty'), t('ganttEmptyAction'), 'new-task', 'gantt')
      : `<div class="gantt-viewport">
        <div class="gantt-head" style="--label-w:${LABEL_W}px;--track-w:${trackW};--day-w:${dw}px">
          <div class="tl-label tl-head">${esc(st.group === 'lane' ? t('groupByLane') : t('groupByAssignee'))}</div>
          <div class="tl-cols">${headCols}${msMarkers}${todayVisible ? `<div class="today-line" style="left:${todayPct}%"><span>${esc(t('ganttToday'))}</span></div>` : ''}</div>
        </div>
        <div class="gantt-body" style="--label-w:${LABEL_W}px;--track-w:${trackW};--day-w:${dw}px">
          ${rowsHtml}
          ${todayVisible ? `<div class="today-line body-line" style="left:calc(${LABEL_W}px + (100% - ${LABEL_W}px) * ${todayPct / 100})"></div>` : ''}
        </div>
      </div>`}
  </div>`;
  bind();
  scrollToToday();
}

function bind() {
  const host = st.host;
  host.onclick = (e) => {
    const act = e.target.closest('[data-act]');
    if (act) {
      if (act.dataset.act === 'zoom') { st.zoom = act.dataset.zoom; updateUrl(); paint(); }
      else if (act.dataset.act === 'group') { st.group = act.dataset.group; updateUrl(); paint(); }
      else if (act.dataset.act === 'new-task') openNew();
      else if (act.dataset.act === 'retry') renderTimeline(st.host, st.key, { params: {} });
      return;
    }
    const bar = e.target.closest('.tl-bar');
    if (bar) { openTask(bar.dataset.taskId, st.key); return; }
    const ms = e.target.closest('.ms-marker');
    if (ms) showMsTip(ms);
  };
}

function showMsTip(el) {
  let lines = [];
  try { lines = JSON.parse(el.dataset.msTip || '[]'); } catch (_) { lines = []; }
  openModal({
    title: t('msTitle'),
    body: `<ul class="ms-tip-list">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`,
  });
}

function scrollToToday() {
  requestAnimationFrame(() => {
    if (!st) return;
    const vp = st.host.querySelector('.gantt-viewport');
    const line = st.host.querySelector('.today-line');
    const cols = st.host.querySelector('.tl-cols');
    if (!vp || !line || !cols) return;
    const pct = parseFloat(String(line.style.left || '0').replace('%', '')) || 0;
    // 让今天线大约停在可视区 40% 处
    const head = st.host.querySelector('.gantt-head');
    const todayX = LABEL_W + (head.clientWidth - LABEL_W) * pct / 100;
    vp.scrollLeft = Math.max(0, todayX - (vp.clientWidth - LABEL_W) * 0.4);
  });
}

function updateUrl() {
  const url = new URL(location.href);
  url.searchParams.set('zoom', st.zoom);
  url.searchParams.set('group', st.group);
  history.replaceState(null, '', url.pathname + url.search);
}

function openNew() {
  const meta = st.meta;
  openNewTaskModal({
    projectKey: st.key, columns: meta.columns, swimlanes: meta.swimlanes, milestoneList: meta.milestones,
    defaults: { due_date: ymd(new Date()) },
    onCreated: () => renderTimeline(st.host, st.key, { params: { zoom: st.zoom, group: st.group } }),
  });
}
