// detail.js — 任务详情右侧抽屉：整包读取 GET /api/tasks/{id}，单字段 PATCH 保存。
import { api, state } from './api.js';
import {
  T, t, esc, h, $, icon, avatar, initials, tagChip, milestoneChip, mdToHtml, docLinkHtml, docHref,
  confirmDialog, toast, toastError, fmtDateFull, fmtDateTime, fmtRelative, fmtDays, priorityLabel,
  skeleton, clampPriority, formatBytes, openModal, DASH,
} from './ui.js';
import {
  store, invalidateProject, canEdit, priorityOptions, columnOptions, laneOptions, milestoneOptions,
  userOptions,
} from './store.js';

const current = { id: null, data: null, editing: new Set(), projectKey: null, busy: false };
let hostEl = null;
let onChange = null;

export function mountDrawer(el) { hostEl = el; }
/** 任务变更通知（看板/列表用它做局部刷新）。 */
export function setDrawerChangeHandler(fn) { onChange = fn; }
function emitChange(projectKey, task) { if (onChange) onChange(projectKey, task); }
export function drawerIsOpen() { return !!(hostEl && hostEl.querySelector('.drawer.is-open')); }

function closeDrawer() {
  const node = hostEl && hostEl.querySelector('.drawer.is-open');
  if (!node) return;
  node.classList.remove('is-open');
  current.id = null;
  current.data = null;
  current.editing.clear();
  setTimeout(() => { if (!node.classList.contains('is-open')) hostEl.replaceChildren(); }, 200);
  if (window.location.hash.startsWith('#task=')) window.history.replaceState(null, '', window.location.pathname + window.location.search);
}

export async function openTask(taskId, projectKey) {
  if (!hostEl) return;
  if (current.id && current.id !== Number(taskId)) closeDrawer();
  current.id = Number(taskId);
  current.projectKey = projectKey || null;
  const wrap = h('div', { class: 'drawer is-open', role: 'dialog', 'aria-modal': 'false', 'aria-label': t('drawerTitle') });
  wrap.innerHTML = drawerSkeleton();
  hostEl.replaceChildren(wrap);
  requestAnimationFrame(() => wrap.classList.add('visible'));
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) closeDrawer(); });
  try {
    const data = await api.get(`/api/tasks/${encodeURIComponent(taskId)}`);
    if (current.id !== Number(taskId)) return;
    current.data = data;
    current.projectKey = projectKey || data.project.key;
    renderDrawer();
  } catch (err) {
    wrap.innerHTML = `<div class="drawer-inner glass"><div class="drawer-head"><h2>${esc(t('drawerTitle'))}</h2>
      <button class="icon-btn" data-act="close" aria-label="${esc(t('close'))}">${icon('close')}</button></div>
      <div class="drawer-body">${err.status === 404 || err.status === 403 ? emptyBox(t('drawerNotFound')) : emptyBox(err.message)}</div></div>`;
    wrap.querySelector('[data-act=close]').onclick = closeDrawer;
    if (err.status === 401) closeDrawer();
  }
}

function emptyBox(msg) {
  return `<div class="empty"><p>${esc(msg)}</p><button class="btn" data-act="close">${esc(t('close'))}</button></div>`;
}

function drawerSkeleton() {
  return `<div class="drawer-inner glass">
    <div class="drawer-head"><span class="sk sk-pill"></span><h2>${esc(t('drawerTitle'))}</h2>
      <button class="icon-btn" data-act="close" aria-label="${esc(t('close'))}">${icon('close')}</button></div>
    <div class="drawer-body">${skeleton(2, 'card')}<span class="skeleton-label">${esc(t('drawerLoading'))}</span></div></div>`;
}

/* ------------------------------------------------------------------ */
/* 渲染                                                                */
/* ------------------------------------------------------------------ */
function renderDrawer(errorMsg) {
  const d = current.data;
  if (!d) return;
  const wrap = hostEl.querySelector('.drawer');
  if (!wrap) return;
  const task = d.task;
  const key = d.project.key;
  const meta = store.meta.get(key) || {};
  const editable = canEdit(key);
  wrap.innerHTML = `<div class="drawer-inner glass">
    <div class="drawer-head">
      <div class="drawer-head-main">
        <a class="task-key" href="/p/${esc(key)}">${esc(task.key)}</a>
        ${task.status === 'closed' ? `<span class="pill pill-done">${esc(t('statusClosed'))}</span>` : ''}
        ${task.is_blocked ? `<span class="pill pill-danger">${icon('alert')}${esc(t('blocked'))}</span>` : ''}
      </div>
      <button class="icon-btn" data-act="close" aria-label="${esc(t('close'))}">${icon('close')}</button>
    </div>
    <div class="drawer-body">
      ${errorMsg ? `<div class="inline-error">${esc(errorMsg)}</div>` : ''}
      <div class="title-edit">
        <h1 class="task-title" data-act="edit-title" title="${esc(editable ? t('edit') : '')}">${esc(task.title)}</h1>
      </div>
      <div class="drawer-cols">
        <section class="drawer-main">
          ${current.editing.has('description') ? descEditor(task.description) : descView(task.description, editable)}
          ${subtasksSection(d, editable)}
          ${depsSection(d, editable)}
          ${attachmentsSection(d, editable)}
          ${docsSection(task, editable)}
          ${timelineSection(d)}
        </section>
        <aside class="drawer-side">
          ${fieldsSection(task, meta, editable)}
          ${transitionSection(d)}
          ${feedSection(d, editable)}
        </aside>
      </div>
    </div>
    <div class="drawer-foot">
      <div class="row-gap">
        ${editable ? (task.status === 'closed'
          ? `<button class="btn" data-act="reopen">${icon('refresh')}${esc(t('reopen'))}</button>`
          : `<button class="btn btn-success" data-act="close-task">${icon('check')}${esc(t('markDone'))}</button>`) : ''}
        <button class="btn" data-act="copy-link">${icon('link')}${esc(t('copy'))}</button>
      </div>
      ${editable && (state.user.role === 'admin' || canManageProject(key)) ? `<button class="btn btn-ghost-danger" data-act="delete">${icon('trash')}${esc(t('deleteTask'))}</button>` : ''}
    </div>
  </div>`;
  bind();
}

function canManageProject(key) {
  const meta = store.meta.get(key);
  return !!(meta && meta.access && meta.access.can_manage);
}

function descView(desc, editable) {
  return `<div class="block">
    <div class="block-head"><h3>${esc(t('descLabel'))}</h3>
      ${editable ? `<button class="btn btn-sm btn-quiet" data-act="edit-desc">${icon('edit')}${esc(t('descEdit'))}</button>` : ''}
    </div>
    ${desc && String(desc).trim() ? `<div class="md-preview" data-act="edit-desc">${mdToHtml(desc)}</div>` : `<p class="muted" data-act="edit-desc">${esc(t('descPreviewEmpty'))}</p>`}
  </div>`;
}
function descEditor(desc) {
  return `<div class="block">
    <div class="block-head"><h3>${esc(t('descLabel'))}</h3><span class="muted">${esc(t('descPlaceholder'))}</span></div>
    <textarea class="textarea md-editor" data-field="description" rows="8">${esc(desc || '')}</textarea>
    <div class="row-end">
      <button class="btn btn-sm" data-act="cancel-desc">${esc(t('cancel'))}</button>
      <button class="btn btn-sm btn-primary" data-act="save-desc">${esc(t('save'))}</button>
    </div>
    <div class="md-live" data-live="description">${mdToHtml(desc)}</div>
  </div>`;
}

function fieldsSection(task, meta, editable) {
  const dis = editable ? '' : 'disabled';
  const users = store.users || [];
  const prioKey = `p${clampPriority(task.priority)}`;
  return `<div class="block block-side">
    <div class="field-grid">
      <label class="field"><span>${esc(t('fieldStatus'))}</span>
        <select class="select" data-field="status" ${dis}>${statusOptions(task.status)}</select></label>
      <label class="field"><span>${esc(t('fieldAssignee'))}</span>
        <select class="select" data-field="assignee_id" ${dis}>${userOptions(users, task.assignee_id)}</select></label>
      <label class="field"><span>${esc(t('fieldPriority'))}</span>
        <select class="select prio-${prioKey}" data-field="priority" ${dis}>${priorityOptions(task.priority)}</select></label>
      <label class="field"><span>${esc(t('fieldColumn'))}</span>
        <select class="select" data-field="column_id" ${dis}>${columnOptions(meta.columns || [], task.column_id)}</select></label>
      <label class="field"><span>${esc(t('fieldSwimlane'))}</span>
        <select class="select" data-field="swimlane_id" ${dis}>${laneOptions(meta.swimlanes || [], task.swimlane_id || 0)}</select></label>
      <label class="field"><span>${esc(t('fieldMilestone'))}</span>
        <select class="select" data-field="milestone_id" ${dis}>${milestoneOptions(meta.milestones || [], task.milestone_id)}</select></label>
      <label class="field"><span>${esc(t('fieldStart'))}</span>
        <input class="input" type="date" data-field="start_date" value="${esc(task.start_date || '')}" ${dis}></label>
      <label class="field"><span>${esc(t('fieldDue'))}</span>
        <input class="input ${task.is_overdue ? 'is-overdue' : ''}" type="date" data-field="due_date" value="${esc(task.due_date || '')}" ${dis}></label>
      <label class="field"><span>${esc(t('fieldEstimate'))}</span>
        <input class="input" type="number" min="0" step="0.5" data-field="estimate_hours" value="${esc(task.estimate_hours || '')}" ${dis}></label>
      <label class="field"><span>${esc(t('fieldSpent'))}</span>
        <input class="input" type="number" min="0" step="0.5" data-field="spent_hours" value="${esc(task.spent_hours || '')}" ${dis}></label>
    </div>
    <div class="field"><span class="field-label">${esc(t('fieldTags'))}</span>
      <div class="tag-row" data-tags>${(task.tags || []).map(tagChip).join('') || `<span class="muted">${esc(t('none'))}</span>`}</div>
      ${editable ? `<div class="inline-form"><input class="input input-sm" data-act="new-tag" list="taglist-${task.id}" placeholder="${esc(t('addTagPlaceholder'))}">
        <datalist id="taglist-${task.id}">${(meta.tags || []).map((tg) => `<option value="${esc(tg.name)}"></option>`).join('')}</datalist>
        <button class="btn btn-sm" data-act="add-tag">${esc(t('addTagBtn'))}</button></div>` : ''}
    </div>
    <dl class="meta-list">
      <div><dt>${esc(t('creator'))}</dt><dd>${esc(task.creator_name || t('unknownUser'))}</dd></div>
      <div><dt>${esc(t('createdAt'))}</dt><dd>${esc(fmtDateTime(task.created_at))}</dd></div>
      <div><dt>${esc(t('movedAt'))}</dt><dd>${esc(fmtDateTime(task.moved_at))}</dd></div>
      ${task.closed_at ? `<div><dt>${esc(t('closedAt'))}</dt><dd>${esc(fmtDateTime(task.closed_at))}</dd></div>` : ''}
    </dl>
  </div>`;
}
function statusOptions(cur) {
  return `<option value="open"${cur === 'open' ? ' selected' : ''}>${esc(t('statusOpen'))}</option>` +
    `<option value="closed"${cur === 'closed' ? ' selected' : ''}>${esc(t('statusClosed'))}</option>`;
}

function subtasksSection(d, editable) {
  const total = d.subtasks.length;
  const done = d.subtasks.filter((s) => s.is_done).length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  return `<div class="block">
    <div class="block-head"><h3>${esc(t('subtasks'))}</h3>
      <span class="muted">${total ? esc(t('subtaskProgress', { done, total })) : ''}</span></div>
    ${total ? `<div class="progress"><span style="width:${pct}%"></span></div>` : ''}
    <ul class="subtask-list">
      ${d.subtasks.map((s) => `<li class="subtask ${s.is_done ? 'is-done' : ''}">
        <label class="check"><input type="checkbox" data-subtask="${s.id}" ${s.is_done ? 'checked' : ''} ${editable ? '' : 'disabled'}><span>${esc(s.title)}</span></label>
        <span class="subtask-assignee">${s.assignee_name ? avatar({ display_name: s.assignee_name, color: '#8e8e93' }, 'xs') : ''}</span>
        ${editable ? `<button class="icon-btn icon-btn-sm" data-act="del-subtask" data-id="${s.id}" aria-label="${esc(t('delete'))}">${icon('close')}</button>` : ''}
      </li>`).join('') || `<li class="muted">${esc(t('noSubtasks'))}</li>`}
    </ul>
    ${editable ? `<form class="inline-form" data-form="subtask">
      <input class="input input-sm" name="title" placeholder="${esc(t('subtasksAdd'))}" maxlength="300">
      <button class="btn btn-sm" type="submit">${icon('plus')}${esc(t('add'))}</button></form>` : ''}
  </div>`;
}

function depsSection(d, editable) {
  const task = d.task;
  const groups = { blockedBy: [], blocks: [], other: [] };
  for (const l of d.links || []) {
    if (l.type === 'blocks' && l.direction === 'in') groups.blockedBy.push(l);
    else if (l.type === 'blocks' && l.direction === 'out') groups.blocks.push(l);
    else groups.other.push(l);
  }
  const item = (l, verb) => `<li class="dep-item">
    <span class="dep-type ${l.type}">${esc(l.type === 'blocks' ? t('blocked') : l.type === 'relates' ? t('depsRelates') : '')}</span>
    <a class="dep-link" href="/p/${esc(d.project.key)}#task=${l.other_id}" data-open-task="${l.other_id}">${esc(l.other_key)}</a>
    <span class="dep-title">${esc(l.other_title)}</span>
    <span class="pill ${l.other_status === 'closed' ? 'pill-done' : 'pill-quiet'}">${esc(l.other_status === 'closed' ? t('statusClosed') : t('statusOpen'))}</span>
    ${editable ? `<button class="icon-btn icon-btn-sm" data-act="del-link" data-id="${l.id}" aria-label="${esc(t('remove'))}">${icon('close')}</button>` : ''}
    <span class="sr-only">${esc(verb)}</span>
  </li>`;
  const has = groups.blockedBy.length + groups.blocks.length + groups.other.length;
  return `<div class="block">
    <div class="block-head"><h3>${esc(t('depsTitle'))}</h3></div>
    ${!has ? `<p class="muted">${esc(t('depsEmpty'))}</p>` : `
      ${groups.blockedBy.length ? `<h4 class="sub-head">${esc(t('depsBlockedBy'))}</h4><ul class="dep-list">${groups.blockedBy.map((l) => item(l)).join('')}</ul>` : ''}
      ${groups.blocks.length ? `<h4 class="sub-head">${esc(t('depsBlocks'))}</h4><ul class="dep-list">${groups.blocks.map((l) => item(l)).join('')}</ul>` : ''}
      ${groups.other.length ? `<h4 class="sub-head">${esc(t('depsRelates'))}</h4><ul class="dep-list">${groups.other.map((l) => item(l)).join('')}</ul>` : ''}`}
    ${editable ? `<form class="inline-form dep-form" data-form="dep">
      <select class="select select-sm" name="type">
        <option value="blocked_by">${esc(t('depsBlockedByOpt'))}</option>
        <option value="blocks">${esc(t('depsBlocksOpt'))}</option>
        <option value="relates">${esc(t('depsRelatesOpt'))}</option>
      </select>
      <input class="input input-sm" name="other" placeholder="${esc(t('depsOther'))}" maxlength="40" required>
      <button class="btn btn-sm" type="submit">${icon('plus')}${esc(t('add'))}</button></form>` : ''}
  </div>`;
}

function attachmentsSection(d, editable) {
  const atts = d.attachments || [];
  return `<div class="block">
    <div class="block-head"><h3>${esc(t('attachments'))}</h3>
      ${editable ? `<label class="btn btn-sm btn-quiet">${icon('upload')}${esc(t('attUpload'))}
        <input type="file" class="sr-only" data-act="upload"></label>` : ''}</div>
    ${atts.length ? `<ul class="att-list">${atts.map((a) => `<li class="att-item">
      <span class="att-icon">${icon('paperclip')}</span>
      <a class="att-name" href="${esc(a.url)}" download="${esc(a.filename)}">${esc(a.filename)}</a>
      <span class="muted">${esc(formatBytes(a.size))}</span>
      <a class="icon-btn icon-btn-sm" href="${esc(a.url)}" download="${esc(a.filename)}" aria-label="${esc(t('download'))}">${icon('download')}</a>
    </li>`).join('')}</ul>` : `<p class="muted">${esc(t('attEmpty'))}</p>`}
  </div>`;
}

function docsSection(task, editable) {
  const links = task.doc_links || [];
  return `<div class="block">
    <div class="block-head"><h3>${esc(t('fieldDocs'))}</h3>
      ${editable ? `<button class="btn btn-sm btn-quiet" data-act="add-doc">${icon('plus')}${esc(t('addDocLink'))}</button>` : ''}</div>
    <ul class="doc-list">
      ${links.map((l, i) => `<li>${docLinkHtml(l)}${editable ? `<button class="icon-btn icon-btn-sm" data-act="del-doc" data-idx="${i}" aria-label="${esc(t('remove'))}">${icon('close')}</button>` : ''}</li>`).join('') || `<li class="muted">${esc(t('none'))}</li>`}
    </ul>
  </div>`;
}

function transitionSection(d) {
  const list = (d.transitions || []).slice(-6).reverse();
  return `<div class="block block-side">
    <div class="block-head"><h3>${esc(t('transitionTitle'))}</h3></div>
    ${list.length ? `<ul class="trans-list">${list.map((tr) => `<li>
      <span class="trans-flow">${esc(tr.from_title || DASH)} <span class="arrow">→</span> ${esc(tr.to_title || DASH)}</span>
      <span class="muted">${esc(fmtRelative(tr.at))} · ${esc(t('stayIn', { d: fmtDays(tr.seconds_in_from) }))}</span>
    </li>`).join('')}</ul>` : `<p class="muted">${esc(t('noTransitions'))}</p>`}
  </div>`;
}

/** 追溯：每个列的停留时长（由 transitions 的 seconds_in_from 汇总），以及当前列停留天数。 */
function timelineSection(d) {
  const byCol = new Map();
  for (const tr of d.transitions || []) {
    if (tr.to_title && tr.seconds_in_from) byCol.set(tr.to_title, (byCol.get(tr.to_title) || 0) + Number(tr.seconds_in_from));
  }
  const rows = [...byCol.entries()].sort((a, b) => b[1] - a[1]);
  const cur = d.task.column_title;
  const curSecs = cur && d.task.moved_at ? Math.max(0, (Date.now() - new Date(String(d.task.moved_at).replace(' ', 'T').slice(0, 19)).getTime()) / 1000) : 0;
  return `<div class="block">
    <div class="block-head"><h3>${esc(t('stayTitle'))}</h3>
      ${cur ? `<span class="muted">${esc(t('stayNow', { column: cur, d: fmtDays(curSecs) }))}</span>` : ''}</div>
    ${rows.length ? `<ul class="stay-list">${rows.map(([col, secs]) => `<li><span>${esc(col)}</span><span class="muted">${esc(fmtDays(secs))}</span></li>`).join('')}</ul>`
      : `<p class="muted">${esc(t('noTransitions'))}</p>`}
  </div>`;
}

function feedSection(d, editable) {
  const items = [];
  for (const c of d.comments || []) {
    items.push({ at: c.created_at, kind: 'comment', user: { display_name: c.user_name || c.user_username, color: c.user_color }, body: c.body, id: c.id, user_id: c.user_id });
  }
  for (const a of d.activities || []) {
    if (a.event === 'task.comment') continue; // 评论本身已在上面展示
    items.push({ at: a.created_at, kind: 'activity', user: { display_name: a.user_name }, label: a.label || a.event, detail: a.detail });
  }
  items.sort((x, y) => String(x.at).localeCompare(String(y.at)) || 0);
  return `<div class="block block-side">
    <div class="block-head"><h3>${esc(t('activityTitle'))} · ${esc(t('comments'))}</h3></div>
    <ul class="feed">
      ${items.map((it) => it.kind === 'comment'
        ? `<li class="feed-item comment">${avatar(it.user, 'sm')}
            <div class="feed-body"><div class="feed-head"><b>${esc(it.user.display_name || '')}</b><time>${esc(fmtRelative(it.at))}</time>
              ${editable && (state.user.role !== 'viewer') ? `<button class="icon-btn icon-btn-xs" data-act="del-comment" data-id="${it.id}" data-uid="${it.user_id}" aria-label="${esc(t('delete'))}">${icon('close')}</button>` : ''}</div>
              <div class="comment-text">${mdToHtml(it.body)}</div></div></li>`
        : `<li class="feed-item activity">${avatar(it.user, 'sm')}
            <div class="feed-body"><div class="feed-head"><b>${esc(it.user.display_name || t('unknownUser'))}</b> <span class="feed-label">${esc(it.label)}</span> <time>${esc(fmtRelative(it.at))}</time></div>
            ${it.detail && it.detail !== it.label ? `<div class="feed-detail">${esc(it.detail)}</div>` : ''}</div></li>`).join('')
        || `<li class="muted">${esc(t('noComments'))}</li>`}
    </ul>
    ${editable ? `<form class="comment-form" data-form="comment">
      <textarea class="textarea" name="body" rows="3" placeholder="${esc(t('commentPlaceholder'))}"></textarea>
      <div class="row-end"><button class="btn btn-sm btn-primary" type="submit">${esc(t('commentSend'))}</button></div>
    </form>` : ''}
  </div>`;
}

/* ------------------------------------------------------------------ */
/* 事件绑定                                                            */
/* ------------------------------------------------------------------ */
function bind() {
  const wrap = hostEl.querySelector('.drawer');
  if (!wrap) return;
  wrap.querySelector('[data-act=close]').addEventListener('click', closeDrawer);
  wrap.addEventListener('click', onClick);
  wrap.addEventListener('change', onChangeEvent);
  wrap.addEventListener('input', onInput);
  wrap.addEventListener('keydown', onKeydown);
  wrap.addEventListener('submit', onSubmit);
  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      const form = wrap.querySelector('[data-form=comment]');
      if (form && e.target.closest('[data-form=comment]')) { e.preventDefault(); form.requestSubmit(); }
    }
  });
}

async function onClick(e) {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const d = current.data;
  if (!d) return;
  const task = d.task;
  const key = d.project.key;
  try {
    switch (act) {
      case 'close': closeDrawer(); break;
      case 'edit-title': await editTitle(); break;
      case 'edit-desc': {
        if (!canEdit(key) || current.editing.has('description')) break;
        current.editing.add('description');
        renderDrawer();
        const ta = hostEl.querySelector('textarea[data-field=description]');
        if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
        break;
      }
      case 'cancel-desc': current.editing.delete('description'); renderDrawer(); break;
      case 'save-desc': {
        const ta = hostEl.querySelector('textarea[data-field=description]');
        current.editing.delete('description');
        if (ta) await patch({ description: ta.value }, { silent: false });
        renderDrawer();
        break;
      }
      case 'close-task': await api.post(`/api/tasks/${task.id}/close`); await refresh(); invalidateProject(key); emitChange(key, task); toast(t('toastSaved'), 'success'); break;
      case 'reopen': await api.post(`/api/tasks/${task.id}/open`); await refresh(); invalidateProject(key); emitChange(key, task); toast(t('toastSaved'), 'success'); break;
      case 'copy-link': {
        const url = `${location.origin}/p/${key}#task=${task.id}`;
        try { await navigator.clipboard.writeText(url); toast(t('toastCopied'), 'success'); } catch (_) { toast(t('toastCopyFailed'), 'error'); }
        break;
      }
      case 'delete': {
        if (!(await confirmDialog({ title: t('deleteTask'), body: t('deleteTaskConfirm', { title: task.title }), okText: t('delete'), danger: true }))) return;
        await api.del(`/api/tasks/${task.id}`);
        invalidateProject(key);
        emitChange(key, { ...task, _deleted: true });
        toast(t('toastDeleted'), 'success');
        closeDrawer();
        break;
      }
      case 'del-subtask': {
        await api.del(`/api/subtasks/${el.dataset.id}`);
        await refresh(); break;
      }
      case 'del-link': {
        if (!(await confirmDialog({ title: t('depsTitle'), body: t('depsRemoveConfirm'), okText: t('delete'), danger: true }))) return;
        await api.del(`/api/task-links/${el.dataset.id}`);
        await refresh(); break;
      }
      case 'del-comment': {
        await api.del(`/api/comments/${el.dataset.id}`);
        await refresh(); break;
      }
      case 'add-tag': {
        const input = hostEl.querySelector('[data-act=new-tag]');
        const name = (input && input.value || '').trim().replace(/^#/, '');
        if (!name) return;
        input.value = '';
        await patchTags((task.tags || []).map((tg) => tg.id !== undefined ? tg.name : tg).concat(name));
        break;
      }
      case 'del-doc': {
        const links = (task.doc_links || []).filter((_, i) => String(i) !== el.dataset.idx);
        await patch({ doc_links: links });
        break;
      }
      case 'add-doc': await addDocLink(task); break;
      default: break;
    }
  } catch (err) {
    if (err && err.status === 409 && err.code === 'dependency_cycle') toast(err.message || t('depsCycle'), 'error');
    else if (err && err.status !== 401) toastError(err);
  }
}

async function onInput(e) {
  const ta = e.target.closest('textarea[data-field=description]');
  if (ta) {
    const live = hostEl.querySelector('[data-live=description]');
    if (live) live.innerHTML = mdToHtml(ta.value);
  }
}
function onKeydown(e) {
  // 标签输入框回车即添加
  if (e.key === 'Enter' && e.target.matches('[data-act=new-tag]')) {
    e.preventDefault();
    const btn = hostEl.querySelector('[data-act=add-tag]');
    if (btn) onClick({ target: btn });
  }
}

async function onChangeEvent(e) {
  const field = e.target.dataset && e.target.dataset.field;
  const d = current.data;
  if (!d) return;
  if (e.target.dataset && e.target.dataset.subtask) {
    const id = e.target.dataset.subtask;
    const done = e.target.checked;
    e.target.closest('.subtask').classList.toggle('is-done', done);
    try {
      await api.patch(`/api/subtasks/${id}`, { is_done: done ? 1 : 0 });
      await refresh();
    } catch (err) { toastError(err); await refresh(); }
    return;
  }
  if (e.target.dataset && e.target.dataset.act === 'upload') {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (file) await uploadFile(d.task.id, file);
    return;
  }
  if (!field) return;
  if (field === 'status') {
    await api.post(`/api/tasks/${d.task.id}/${e.target.value === 'closed' ? 'close' : 'open'}`, {});
    await refresh();
    invalidateProject(d.project.key);
    emitChange(d.project.key, d.task);
    toast(t('toastSaved'), 'success');
    return;
  }
  if (field === 'column_id') {
    const colId = Number(e.target.value);
    try {
      const res = await api.post(`/api/tasks/${d.task.id}/move`, { column_id: colId, swimlane_id: d.task.swimlane_id || 0 });
      if (res && res.warning === 'wip_limit') toast(t('toastWip'), 'warn');
      await refresh();
      invalidateProject(d.project.key);
      emitChange(d.project.key, res && res.task);
    } catch (err) { toastError(err); await refresh(); }
    return;
  }
  let value = e.target.value;
  if (field === 'assignee_id' || field === 'milestone_id') value = value === '' ? null : Number(value);
  else if (field === 'swimlane_id') value = value === '' ? 0 : Number(value);
  else if (field === 'priority') value = Number(value);
  else if (field === 'estimate_hours' || field === 'spent_hours') value = value === '' ? 0 : Number(value);
  else if (field === 'start_date' || field === 'due_date') value = value ? value : null;
  await patch({ [field]: value });
  if (field === 'milestone_id' || field === 'assignee_id' || field === 'swimlane_id') emitChange(d.project.key, d.task);
}

async function onSubmit(e) {
  const form = e.target.closest('[data-form]');
  if (!form) return;
  e.preventDefault();
  const d = current.data;
  if (!d) return;
  const kind = form.dataset.form;
  try {
    if (kind === 'subtask') {
      const title = form.querySelector('[name=title]').value.trim();
      if (!title) return;
      await api.post(`/api/tasks/${d.task.id}/subtasks`, { title });
      await refresh();
    } else if (kind === 'dep') {
      const other = form.querySelector('[name=other]').value.trim();
      const mode = form.querySelector('[name=type]').value;
      if (!other) return;
      if (mode === 'blocked_by') {
        // 本任务被 other 阻塞 => 边从 other 指向本任务
        await api.post(`/api/tasks/${encodeURIComponent(other)}/links`, { type: 'blocks', other_task_id: d.task.id });
      } else {
        await api.post(`/api/tasks/${d.task.id}/links`, { type: mode === 'blocks' ? 'blocks' : 'relates', other_task_id: other });
      }
      toast(t('depsAdded'), 'success');
      await refresh();
    } else if (kind === 'comment') {
      const body = form.querySelector('[name=body]').value.trim();
      if (!body) return;
      await api.post(`/api/tasks/${d.task.id}/comments`, { body });
      await refresh();
    }
  } catch (err) {
    if (err && err.status === 409) toast(err.message || t('depsCycle'), 'error');
    else toastError(err);
  }
}

async function uploadFile(taskId, file) {
  if (file.size > 20 * 1024 * 1024) { toast(t('attTooLarge'), 'error'); return; }
  const banner = hostEl.querySelector('.drawer-body');
  banner.classList.add('is-busy');
  const fd = new FormData();
  fd.append('file', file);
  try {
    await api.upload(`/api/tasks/${taskId}/attachments`, fd);
    toast(t('attDone'), 'success');
    await refresh();
  } catch (err) { toastError(err); }
  finally { banner.classList.remove('is-busy'); }
}

async function addDocLink(task) {
  const body = h('div', { class: 'form-grid' });
  body.innerHTML = `<label class="field"><span>${esc(t('docLabel'))}</span><input class="input" name="label" maxlength="200"></label>
    <label class="field"><span>${esc(t('docUrl'))}</span><input class="input" name="url" required maxlength="2000" placeholder="vault://26-PM-Board/FAB/12"></label>
    <p class="muted field-wide">${esc(t('fieldDocsHint'))}</p>`;
  const foot = h('div', { class: 'row-end' }, [
    h('button', { class: 'btn', text: t('cancel'), onclick: () => m.close(null) }),
    h('button', { class: 'btn btn-primary', text: t('add'), onclick: () => doAdd() }),
  ]);
  const m = openModal({ title: t('addDocLink'), body, footer: foot });
  async function doAdd() {
    const label = body.querySelector('[name=label]').value.trim();
    const url = body.querySelector('[name=url]').value.trim();
    if (!url) return;
    if (!docHref(url) && !/^vault:\/\//i.test(url)) { toast(t('docUrl'), 'error'); return; }
    const links = (task.doc_links || []).concat({ label: label || url, url });
    m.close(true);
    await patch({ doc_links: links });
  }
}

async function editTitle() {
  const d = current.data;
  if (!d || !canEdit(d.project.key)) return;
  const h1 = hostEl.querySelector('.task-title');
  if (!h1 || h1.dataset.editing) return;
  h1.dataset.editing = '1';
  const input = h('input', { class: 'input input-lg', value: d.task.title, maxlength: '300' });
  h1.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    const val = input.value.trim();
    if (save && val && val !== d.task.title) {
      try { await patch({ title: val }, { silent: true }); toast(t('toastSaved'), 'success'); return; }
      catch (err) { toastError(err); renderDrawer(); return; }
    }
    renderDrawer();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
}

async function patchTags(names) {
  await patch({ tags: names });
}

/** 单字段 PATCH；成功后用返回的整包刷新（一次请求）。 */
async function patch(payload, opts = {}) {
  const d = current.data;
  if (!d) return null;
  const res = await api.patch(`/api/tasks/${d.task.id}`, payload);
  current.data = res;
  invalidateProject(d.project.key);
  emitChange(d.project.key, res && res.task);
  if (!opts.silent) toast(t('toastSaved'), 'success');
  renderDrawer();
  return res;
}

async function refresh() {
  if (!current.id) return;
  const data = await api.get(`/api/tasks/${current.id}`);
  current.data = data;
  renderDrawer();
}

export function closeTaskDrawer() { closeDrawer(); }
