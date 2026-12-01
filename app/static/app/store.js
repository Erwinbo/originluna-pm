// store.js — 跨页面共享的数据缓存（项目元数据 / 用户列表 / 用户偏好）与小部件宿主。
import { api, state } from './api.js';
import {
  t, esc, h, openModal, toast, toastError, priorityLabel, todayStr, clampPriority,
} from './ui.js';

export const store = {
  projects: null,          // [{...counts}]
  meta: new Map(),         // key -> {project, columns, swimlanes, milestones, members, tags, access}
  users: null,             // 全局用户列表（admin 可全量；其它角色用项目成员）
  allUsers: null,          // admin only
};

// 请求串行化由 api.js 的 serial() 统一负责；这里只做“同一份数据只取一次”的去重。
export async function fetchProjects(force = false) {
  if (store.projects && (!force || store.projectsComplete)) {
    if (force && store.projectsComplete) {
      // 显式刷新：排队执行，调用方 await（保证与随后请求的顺序）
      store.projects = await api.get(store.projectsAll ? '/api/projects?include_archived=true' : '/api/projects');
      store.projectsComplete = !store.projectsAll;
      return store.projects;
    }
    return store.projects;
  }
  if (store.projectsPromise && !force) return store.projectsPromise;
  store.projectsPromise = api.get(store.projectsAll ? '/api/projects?include_archived=true' : '/api/projects').then((list) => {
    store.projects = list;
    store.projectsComplete = !store.projectsAll;
    return list;
  }).finally(() => { store.projectsPromise = null; });
  return store.projectsPromise;
}

export async function fetchProjectMeta(key, force = false) {
  if (store.meta.has(key) && !force) return store.meta.get(key);
  const pending = store.pendingMeta || (store.pendingMeta = new Map());
  if (pending.has(key)) return pending.get(key);
  const p = api.get(`/api/projects/${encodeURIComponent(key)}`).then((data) => {
    // GET /api/projects/{key} 只含 {project, columns, swimlanes, milestones, members, tags, access}
    store.meta.set(key, data);
    mergeUsers(data.members);
    return data;
  }).finally(() => pending.delete(key));
  pending.set(key, p);
  return p;
}
export function invalidateProject(key) { store.meta.delete(key); store.projects = null; store.projectsComplete = false; }
export function invalidateAll() { store.meta.clear(); store.projects = null; store.projectsComplete = false; }
export function clearAllUsers() { store.allUsers = null; store.users = null; }

export async function fetchAllUsers(force = false) {
  if (store.allUsers && !force) return store.allUsers;
  if (state.user && state.user.role === 'admin') {
    try {
      store.allUsers = await api.get('/api/users');
      mergeUsers(store.allUsers);
      return store.allUsers;
    } catch (_) { /* fall through to accessible users */ }
  }
  const users = [];
  const seen = new Set();
  for (const p of await fetchProjects()) {
    try {
      const meta = await fetchProjectMeta(p.key);
      for (const m of meta.members) {
        if (seen.has(m.user_id)) continue;
        seen.add(m.user_id);
        users.push({ id: m.user_id, username: m.username, display_name: m.display_name, color: m.color, is_active: m.is_active, role: m.role });
      }
    } catch (_) { /* ignore */ }
  }
  store.users = users;
  return users;
}

/** 可指派用户集合（项目成员 ∪ 当前用户）。 */
export async function assignableUsers(key) {
  const meta = await fetchProjectMeta(key);
  const list = meta.members.map((m) => ({ id: m.user_id, username: m.username, display_name: m.display_name, color: m.color, is_active: m.is_active }));
  if (state.user && !list.some((u) => u.id === state.user.id)) list.push(state.user);
  return list;
}
function mergeUsers(list) {
  mergePool((list || []).map((m) => ({ ...m, id: m.user_id != null ? m.user_id : m.id })));
}
function mergePool(list) {
  if (!list || !list.length) return;
  const pool = store.users || (store.users = []);
  for (const u of list) {
    const i = pool.findIndex((x) => x.id === u.id);
    if (i >= 0) pool[i] = { ...pool[i], ...u }; else pool.push(u);
  }
}

export function userById(id) {
  if (!id) return null;
  const pools = [store.users, store.allUsers];
  for (const pool of pools) {
    const u = (pool || []).find((x) => x.id === id);
    if (u) return u;
  }
  if (state.user && state.user.id === id) return state.user;
  return null;
}
export function canManage(key) {
  if (state.user && state.user.role === 'admin') return true;
  const meta = store.meta.get(key);
  return !!(meta && meta.access && meta.access.can_manage);
}
export function canEdit(key) {
  if (state.user && state.user.role === 'admin') return true;
  const meta = store.meta.get(key);
  return !!(meta && meta.access && meta.access.can_edit);
}

/* ------------------------------------------------------------------ */
/* 用户偏好（列折叠等），localStorage，键带用户 id 隔离                     */
/* ------------------------------------------------------------------ */
export function prefGet(key, fallback = null) {
  try {
    const raw = localStorage.getItem(`pm.${state.user ? state.user.id : 0}.${key}`);
    return raw == null ? fallback : JSON.parse(raw);
  } catch (_) { return fallback; }
}
export function prefSet(key, value) {
  try {
    const names = [state.user ? state.user.id : 0];
    if (state.user) names.push(0); // 首帧前读不到用户 id：同时写一份全局默认值
    for (const n of names) localStorage.setItem(`pm.${n}.${key}`, JSON.stringify(value));
  } catch (_) { /* quota / 隐私模式 */ }
}

/* ------------------------------------------------------------------ */
/* 共享选项组件                                                        */
/* ------------------------------------------------------------------ */
export function userOptions(users, selected, { includeNone = true, noneLabel } = {}) {
  const none = includeNone ? `<option value=""${selected == null || selected === '' ? ' selected' : ''}>${esc(noneLabel || t('unassignedOpt'))}</option>` : '';
  return none + users.map((u) => {
    const name = u.display_name || u.username;
    return `<option value="${u.id}"${String(selected) === String(u.id) ? ' selected' : ''}>${esc(name)}${u.is_active === 0 ? '（已停用）' : ''}</option>`;
  }).join('');
}
export function priorityOptions(selected) {
  const sel = clampPriority(selected);
  return [0, 1, 2, 3].map((p) => `<option value="${p}"${p === sel ? ' selected' : ''}>${esc(priorityLabel(p))}</option>`).join('');
}
export function columnOptions(columns, selected) {
  return columns.map((c) => `<option value="${c.id}"${c.id === selected ? ' selected' : ''}>${esc(c.title)}${c.is_done_column ? '（完成）' : ''}</option>`).join('');
}
export function laneOptions(lanes, selected) {
  const list = [{ id: 0, name: null }].concat(lanes.filter((l) => l.is_active !== 0));
  return list.map((l) => `<option value="${l.id}"${l.id === selected ? ' selected' : ''}>${esc(l.name || t('defaultLane'))}</option>`).join('');
}
export function milestoneOptions(milestones, selected) {
  const none = `<option value=""${!selected ? ' selected' : ''}>${esc(t('none'))}</option>`;
  return none + milestones.map((m) => `<option value="${m.id}"${String(selected) === String(m.id) ? ' selected' : ''}>${m.is_hard ? '★ ' : ''}${esc(m.name)}</option>`).join('');
}

/* ------------------------------------------------------------------ */
/* 新建任务弹窗（仪表盘 / 项目 / 日历 / 快捷键 n 共用）                     */
/* ------------------------------------------------------------------ */
export function openNewTaskModal({ projectKey, columns, swimlanes, milestoneList = [], defaults = {}, onCreated }) {
  const key = projectKey;
  const formId = `nt-${Date.now()}`;
  const body = h('form', { id: formId, class: 'form-grid', autocomplete: 'off' });
  body.innerHTML = `
    <label class="field field-wide"><span>${esc(t('titleLabel'))}</span>
      <input class="input" name="title" required maxlength="300" placeholder="${esc(t('titlePlaceholder'))}" value="${esc(defaults.title || '')}"></label>
    <label class="field"><span>${esc(t('columnLabel'))}</span><select class="select" name="column_id">${columnOptions(columns, defaults.column_id || (columns[0] && columns[0].id))}</select></label>
    <label class="field"><span>${esc(t('swimlaneLabel'))}</span><select class="select" name="swimlane_id">${laneOptions(swimlanes, defaults.swimlane_id || 0)}</select></label>
    <label class="field"><span>${esc(t('fieldAssignee'))}</span><select class="select" name="assignee_id" id="${formId}-assignee"></select></label>
    <label class="field"><span>${esc(t('fieldPriority'))}</span><select class="select" name="priority">${priorityOptions(defaults.priority)}</select></label>
    <label class="field"><span>${esc(t('fieldStart'))}</span><input class="input" type="date" name="start_date"></label>
    <label class="field"><span>${esc(t('fieldDue'))}</span><input class="input" type="date" name="due_date" value="${esc(defaults.due_date || '')}"></label>
    <label class="field field-wide"><span>${esc(t('fieldMilestone'))}</span><select class="select" name="milestone_id">${milestoneOptions(milestoneList, null)}</select></label>`;
  const foot = h('div', { class: 'row-end' }, [
    h('button', { class: 'btn', type: 'button', text: t('cancel'), onclick: () => modal.close(null) }),
    h('button', { class: 'btn btn-primary', type: 'submit', form: formId, text: t('createTask') }),
  ]);
  const modal = openModal({ title: t('newTaskTitle'), body, footer: foot, submitOnEnter: () => submit() });
  let busy = false;
  async function submit() {
    if (busy) return;
    const fd = new FormData(body);
    const title = String(fd.get('title') || '').trim();
    if (!title) { body.querySelector('[name=title]').focus(); return; }
    const payload = { title };
    for (const f of ['column_id', 'swimlane_id', 'assignee_id', 'priority', 'milestone_id']) {
      const v = fd.get(f);
      if (v !== '' && v != null) payload[f] = Number(v);
      else if (f === 'assignee_id' || f === 'milestone_id') payload[f] = null;
    }
    for (const f of ['start_date', 'due_date']) { const v = fd.get(f); if (v) payload[f] = v; }
    busy = true;
    try {
      const res = await api.post(`/api/projects/${encodeURIComponent(key)}/tasks`, payload);
      invalidateProject(key);
      toast(t('toastCreated'), 'success');
      if (res && res.warning === 'wip_limit') toast(t('toastWip'), 'warn');
      modal.close(res);
      if (onCreated) onCreated(res);
    } catch (err) {
      if (err && err.status === 401) modal.close(null);
      toastError(err);
    } finally { busy = false; }
  }
  body.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  // 负责人下拉异步填充
  assignableUsers(key).then((users) => {
    const sel = body.querySelector(`#${formId}-assignee`);
    if (sel) sel.innerHTML = userOptions(users, defaults.assignee_id);
  }).catch(() => { /* ignore */ });
  return modal;
}

export function dueTone(task) {
  if (!task) return '';
  if (task.is_overdue) return 'due-overdue';
  if (task.due_date && task.due_date === todayStr()) return 'due-today';
  if (task.due_date && task.due_date < todayStr()) return 'due-past';
  return '';
}
