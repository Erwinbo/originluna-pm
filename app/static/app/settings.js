// settings.js — 项目设置：项目信息、列 / 泳道 / 里程碑 / 标签 / 成员管理、归档与导出（/p/{key}/settings）。
import { api, state } from './api.js';
import {
  t, esc, icon, toast, toastError, confirmDialog, downloadBlob, avatar, msLabel, DASH, openModal, debounce,
} from './ui.js';
import { store, invalidateProject, canManage, clearAllUsers } from './store.js';
import { openMilestoneModal } from './milestones.js';

let st = null;

export async function renderSettings(host, key, { meta } = {}) {
  st = { host, key, meta, busy: false };
  host.innerHTML = settingsHtml();
  bind();
  return () => { st = null; };
}

async function reload() {
  const s = st;
  try {
    s.meta = await api.get(`/api/projects/${encodeURIComponent(s.key)}`);
    store.meta.set(s.key, s.meta);
    invalidateProject(s.key);
    await api.get('/api/projects'); // 让侧栏计数刷新
    store.projects = null;
  } catch (err) { if (err.status !== 401) toastError(err); }
  if (!st) return;
  st.host.innerHTML = settingsHtml();
  bind();
}

function settingsHtml() {
  const s = st;
  const m = s.meta;
  const p = m.project;
  const manage = canManage(s.key);
  const ro = manage ? '' : 'disabled';
  const canKey = state.user && state.user.role === 'admin';
  const cols = m.columns || [];
  const lanes = m.swimlanes || [];
  const ms = (m.milestones || []).slice().sort((a, b) => a.position - b.position || String(a.due_date || '').localeCompare(String(b.due_date || '')));
  const tags = m.tags || [];
  const members = m.members || [];
  return `<div class="settings">
    ${manage ? '' : `<div class="banner is-warn">${icon('lock')}${esc(t('readonly'))}</div>`}
    <section class="glass">
      <div class="sec-head"><h2>${esc(t('secProject'))}</h2><span class="hint">${esc(p.key)} · ${esc(p.owner_name || '')}</span></div>
      <div class="proj-form">
        <label class="field"><span>${esc(t('projectName'))}</span><input class="input" data-proj="name" value="${esc(p.name)}" maxlength="100" ${ro}></label>
        <label class="field"><span>${esc(t('projectKey'))}</span><input class="input mono" data-proj="key" value="${esc(p.key)}" maxlength="24" ${canKey && manage ? '' : 'disabled'} title="${esc(canKey ? '' : t('keyHint'))}"></label>
        <label class="field"><span>${esc(t('projectStatus'))}</span><select class="select" data-proj="status" ${ro}>
          <option value="active"${p.status === 'active' ? ' selected' : ''}>${esc(t('statusActive'))}</option>
          <option value="paused"${p.status === 'paused' ? ' selected' : ''}>${esc(t('statusPaused'))}</option>
          <option value="done"${p.status === 'done' ? ' selected' : ''}>${esc(t('statusDone'))}</option></select></label>
        <label class="field"><span>${esc(t('projectOwner'))}</span><select class="select" data-proj="owner_id" ${ro}>
          ${members.map((u) => `<option value="${u.user_id}"${u.user_id === p.owner_id ? ' selected' : ''}>${esc(u.display_name)}</option>`).join('')}</select></label>
        <label class="field"><span>${esc(t('projectStart'))}</span><input class="input" type="date" data-proj="start_date" value="${esc(p.start_date || '')}" ${ro}></label>
        <label class="field"><span>${esc(t('projectEnd'))}</span><input class="input" type="date" data-proj="end_date" value="${esc(p.end_date || '')}" ${ro}></label>
        <label class="field"><span>${esc(t('projectColor'))}</span><input class="input input-color" type="color" data-proj="color" value="${esc(p.color || '#0071e3')}" ${ro}></label>
        <label class="field" style="grid-column:1/-1"><span>${esc(t('projectDesc'))}</span><textarea class="textarea" data-proj="description" rows="2" ${ro}>${esc(p.description || '')}</textarea></label>
      </div>
      ${manage ? `<div class="row-end"><button class="btn btn-primary btn-sm" data-act="save-project">${esc(t('save'))}</button></div>` : ''}
    </section>

    <section class="glass">
      <div class="sec-head"><h2>${esc(t('secColumns'))}</h2><span class="hint">${esc(t('colsHint'))}</span></div>
      <div class="cfg-list">
        ${cols.map((c, i) => `<div class="cfg-row" data-col-row="${c.id}">
          <span class="col-color" style="--col-color:${esc(c.color || '#0071e3')}"></span>
          <input class="input cfg-title" data-col="${c.id}" data-field="title" value="${esc(c.title)}" ${ro} maxlength="40">
          <label class="inline-label">${esc(t('colWip'))}<input class="input cfg-wip" type="number" min="0" data-col="${c.id}" data-field="wip_limit" value="${c.wip_limit || 0}" ${ro}></label>
          <label class="done-col-check"><input type="checkbox" data-col="${c.id}" data-field="is_done_column" ${c.is_done_column ? 'checked' : ''} ${ro}>${esc(t('colDone'))}</label>
          ${manage ? `<span class="cfg-order">
            <button class="icon-btn icon-btn-sm" data-act="col-move" data-id="${c.id}" data-dir="-1" ${i === 0 ? 'disabled' : ''} title="${esc(t('colMoveLeft'))}">${icon('chevronLeft')}</button>
            <button class="icon-btn icon-btn-sm" data-act="col-move" data-id="${c.id}" data-dir="1" ${i === cols.length - 1 ? 'disabled' : ''} title="${esc(t('colMoveRight'))}">${icon('chevronRight')}</button>
          </span>
          <button class="icon-btn icon-btn-sm" data-act="col-del" data-id="${c.id}" data-title="${esc(c.title)}" title="${esc(t('deleteColumn'))}">${icon('trash')}</button>` : ''}
        </div>`).join('')}
      </div>
      ${manage ? `<div class="inline-form"><input class="input input-sm" data-act="new-col" placeholder="${esc(t('addColumn'))}" maxlength="40"><button class="btn btn-sm" data-act="add-col">${icon('plus')}${esc(t('add'))}</button></div>` : ''}
    </section>

    <section class="glass">
      <div class="sec-head"><h2>${esc(t('secSwimlanes'))}</h2><span class="hint">${esc(t('lanesHint'))}</span></div>
      <div class="cfg-list">
        ${lanes.map((l, i) => `<div class="cfg-row" data-lane-row="${l.id}">
          <input class="input cfg-title" data-lane="${l.id}" data-field="name" value="${esc(l.name || '')}" ${ro} maxlength="40">
          <label class="inline-label">${esc(t('laneWipLimit'))}<input class="input cfg-wip" type="number" min="0" data-lane="${l.id}" data-field="wip_limit" value="${l.wip_limit || 0}" ${ro}></label>
          ${manage ? `<span class="cfg-order">
            <button class="icon-btn icon-btn-sm" data-act="lane-move" data-id="${l.id}" data-dir="-1" ${i === 0 ? 'disabled' : ''} title="${esc(t('laneUp'))}">${icon('chevronUp')}</button>
            <button class="icon-btn icon-btn-sm" data-act="lane-move" data-id="${l.id}" data-dir="1" ${i === lanes.length - 1 ? 'disabled' : ''} title="${esc(t('laneDown'))}">${icon('chevronDown')}</button>
          </span>` : ''}
          <label class="check-line"><input type="checkbox" data-lane="${l.id}" data-field="is_active" ${l.is_active ? 'checked' : ''} ${ro}>${esc(t('laneActive'))}</label>
          ${manage ? `<button class="icon-btn icon-btn-sm" data-act="lane-del" data-id="${l.id}" data-name="${esc(l.name || '')}" title="${esc(t('delete'))}">${icon('trash')}</button>` : ''}
        </div>`).join('') || `<p class="hint">${esc(t('none'))}</p>`}
      </div>
      ${manage ? `<div class="inline-form"><input class="input input-sm" data-act="new-lane" placeholder="${esc(t('addSwimlane'))}" maxlength="40"><button class="btn btn-sm" data-act="add-lane">${icon('plus')}${esc(t('add'))}</button></div>` : ''}
    </section>

    <section class="glass">
      <div class="sec-head"><h2>${esc(t('secMilestones'))}</h2>
        ${manage ? `<button class="btn btn-sm" data-act="new-ms">${icon('plus')}${esc(t('addMilestone'))}</button>` : ''}</div>
      <div class="table-wrap" style="box-shadow:none">
        <table class="data-table"><thead><tr><th>${esc(t('msName'))}</th><th>${esc(t('msGate'))}</th><th>${esc(t('msDate'))}</th>
          <th class="th-center">${esc(t('msHard'))}</th><th>${esc(t('msOwner'))}</th><th>${esc(t('msStatus'))}</th><th class="th-num">${esc(t('msTasks'))}</th><th></th></tr></thead>
        <tbody>${ms.map((x) => `<tr>
          <td><b>${esc(x.name)}</b><div class="muted" style="font-size:11.5px">${esc(x.notes || '')}</div></td>
          <td>${x.gate ? `<span class="gate-chip">${esc(x.gate)}</span>` : esc(DASH)}</td>
          <td class="nowrap">${esc(x.due_date || DASH)}</td>
          <td class="th-center">${x.is_hard ? '<span class="star-glyph"></span>' : esc(DASH)}</td>
          <td>${esc(x.owner_name || DASH)}</td>
          <td><span class="pill ms-pill status-${esc(x.status)}">${esc(msLabel(x.status))}</span></td>
          <td class="td-num">${x.open_task_count}/${x.task_count}</td>
          <td class="td-actions">${manage ? `<button class="btn btn-sm btn-quiet" data-act="edit-ms" data-id="${x.id}">${esc(t('edit'))}</button>
            <button class="icon-btn icon-btn-sm" data-act="del-ms" data-id="${x.id}" data-name="${esc(x.name)}" title="${esc(t('delete'))}">${icon('trash')}</button>` : ''}</td>
        </tr>`).join('') || `<tr><td colspan="8" class="muted">${esc(t('msEmpty'))}</td></tr>`}</tbody></table>
      </div>
    </section>

    <section class="glass">
      <div class="sec-head"><h2>${esc(t('secTags'))}</h2><span class="hint">${esc(t('tagsHint'))}</span></div>
      <div class="tag-manage">
        ${tags.map((tg) => `<span class="tag-item">
          <input type="color" value="${esc(tg.color || '#8e8e93')}" data-tag="${tg.id}" data-field="color" ${ro} title="${esc(t('projectColor'))}">
          <input class="input input-sm" style="width:88px;border:none;background:transparent" value="${esc(tg.name)}" data-tag="${tg.id}" data-field="name" ${ro} maxlength="24">
          ${manage ? `<button class="icon-btn icon-btn-xs" data-act="del-tag" data-id="${tg.id}" data-name="${esc(tg.name)}" title="${esc(t('delete'))}">${icon('close')}</button>` : ''}
        </span>`).join('') || `<span class="hint">${esc(t('none'))}</span>`}
        ${manage ? `<span class="inline-form"><input class="input input-sm" data-act="new-tag" placeholder="${esc(t('addTag'))}" style="width:110px" maxlength="24"><button class="btn btn-sm" data-act="add-tag">${icon('plus')}${esc(t('add'))}</button></span>` : ''}
      </div>
    </section>

    <section class="glass">
      <div class="sec-head"><h2>${esc(t('secMembers'))}</h2><span class="hint">${esc(t('membersHint'))}</span></div>
      <div class="cfg-list">
        ${members.map((u) => `<div class="member-row">
          ${avatar({ display_name: u.display_name, color: u.color }, 'sm')}
          <div class="who"><b>${esc(u.display_name)}</b><small>${esc(u.username)} · ${esc(u.email || '')}${u.user_id === p.owner_id ? ' · ' + esc(t('projectOwner')) : ''}</small></div>
          <label class="inline-label">${esc(t('memberRole'))}
            <select class="select select-sm" data-member="${u.user_id}" ${ro}>
              ${['manager', 'member', 'viewer'].map((r) => `<option value="${r}"${u.role === r ? ' selected' : ''}>${esc(t(r === 'manager' ? 'projectRoleManager' : r === 'viewer' ? 'projectRoleViewer' : 'projectRoleMember'))}</option>`).join('')}
            </select></label>
          ${manage && u.user_id !== p.owner_id ? `<button class="icon-btn icon-btn-sm" data-act="member-del" data-id="${u.user_id}" data-name="${esc(u.display_name)}" title="${esc(t('remove'))}">${icon('close')}</button>` : ''}
        </div>`).join('') || `<p class="hint">${esc(t('none'))}</p>`}
      </div>
      ${manage ? `<div class="inline-form">
        <input class="input input-sm" data-act="new-member" placeholder="${esc(t('addMember'))} · ${esc(t('username'))}" list="member-candidates" autocomplete="off">
        <datalist id="member-candidates">${memberCandidates(members).map((c) => `<option value="${esc(c.username)}">${esc(c.display_name)}</option>`).join('')}</datalist>
        <select class="select select-sm" data-act="new-member-role" style="width:130px">
          <option value="member">${esc(t('projectRoleMember'))}</option>
          <option value="viewer">${esc(t('projectRoleViewer'))}</option>
          <option value="manager">${esc(t('projectRoleManager'))}</option>
        </select>
        <button class="btn btn-sm" data-act="member-add">${icon('plus')}${esc(t('add'))}</button>
      </div>` : ''}
    </section>

    <section class="glass">
      <div class="sec-head"><h2>${esc(t('secDanger'))}</h2></div>
      <p class="hint">${esc(t('archiveHint'))}</p>
      <div class="row-gap">
        <button class="btn btn-sm" data-act="export-json">${icon('download')}${esc(t('exportJson'))}</button>
        ${manage && (state.user.role === 'admin' || !p.is_archived) ? `<button class="btn btn-sm ${p.is_archived ? 'btn-success' : 'btn-ghost-danger'}" data-act="archive">${icon('archive')}${esc(p.is_archived ? t('unarchiveBtn') : t('archiveBtn'))}</button>` : ''}
      </div>
      ${manage ? `<p class="hint muted">${esc(t('projectDangerHint'))}</p>` : ''}
    </section>
  </div>`;
}

function memberCandidates(members) {
  // 从已知用户池中排除已在项目里的成员
  const ids = new Set(members.map((m) => m.user_id));
  const pool = (store.allUsers || store.users || []).filter((u) => !ids.has(u.id));
  return pool.map((u) => ({ username: u.username, display_name: u.display_name }));
}

/* ------------------------------------------------------------------ */
/* 事件                                                                */
/* ------------------------------------------------------------------ */
function bind() {
  const s = st;
  const host = s.host;
  host.onclick = onClick;
  host.onchange = onChange;
  host.onkeydown = (e) => {
    if (e.key === 'Enter' && e.target.matches('input[data-act=new-col],input[data-act=new-lane],input[data-act=new-tag],input[data-act=new-member]')) {
      e.preventDefault();
      if (e.target.dataset.act === 'new-col') onClick({ target: host.querySelector('[data-act=add-col]') });
      else if (e.target.dataset.act === 'new-lane') onClick({ target: host.querySelector('[data-act=add-lane]') });
      else if (e.target.dataset.act === 'new-tag') onClick({ target: host.querySelector('[data-act=add-tag]') });
      else if (e.target.dataset.act === 'new-member') onClick({ target: host.querySelector('[data-act=member-add]') });
    }
  };
}

async function projPatch(payload) {
  const res = await api.patch(`/api/projects/${encodeURIComponent(st.key)}`, payload);
  if (payload.key && payload.key !== st.key) {
    const oldKey = st.key;
    st.key = res.key;
    store.meta.delete(oldKey);
    history.replaceState({}, '', `/p/${encodeURIComponent(res.key)}/settings`);
  }
  invalidateProject(st.key);
  return res;
}

async function onClick(e) {
  const s = st;
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const id = Number(el.dataset.id);
  const key = encodeURIComponent(s.key);
  try {
    switch (act) {
      case 'save-project': {
        const p = {};
        s.host.querySelectorAll('[data-proj]').forEach((inp) => {
          if (inp.disabled) return;
          let v = inp.value;
          if (inp.dataset.proj === 'owner_id') v = Number(v);
          if (inp.dataset.proj === 'key') v = String(v || '').trim().toUpperCase();
          p[inp.dataset.proj] = v;
        });
        if (p.key && p.key !== s.meta.project.key && !(await confirmDialog({ title: t('revertKeyTitle'), body: t('revertKeyBody'), okText: t('save') }))) return;
        await projPatch(p);
        toast(t('projectSaved'), 'success');
        await reload();
        break;
      }
      case 'col-move': {
        const dir = Number(el.dataset.dir);
        const cols = s.meta.columns.slice().sort((a, b) => a.position - b.position);
        const idx = cols.findIndex((c) => c.id === id);
        const target = dir > 0 ? idx + 1 : idx - 1;
        if (target < 0 || target >= cols.length) return;
        // 交换位置后按新顺序重写 position（服务端会重新编号）
        const reordered = cols.slice();
        reordered.splice(idx, 1);
        reordered.splice(target, 0, cols[idx]);
        for (let i = 0; i < reordered.length; i += 1) {
          await api.patch(`/api/projects/${key}/columns/${reordered[i].id}`, { position: i + 1 });
        }
        await reload();
        break;
      }
      case 'col-del': {
        const title = el.dataset.title;
        let body = t('deleteColumnEmptyBody', { title });
        let input = null;
        // 先估算：若列里有任务，后端会 409；这里直接给目标列选择，稳妥
        const others = s.meta.columns.filter((c) => c.id !== id);
        if (others.length) {
          body = `${t('deleteColumnTitle')}：${title}`;
          input = { label: t('targetColumn'), options: others.map((c) => ({ value: String(c.id), label: c.title })) };
        }
        const ans = await confirmDialog({ title: t('deleteColumnTitle'), body, okText: t('delete'), danger: true, input });
        if (!ans) return;
        const target = ans && ans.value ? Number(ans.value) : null;
        try {
          await api.del(`/api/projects/${key}/columns/${id}`, target ? { target_column_id: target } : undefined);
          toast(t('toastDeleted'), 'success');
          await reload();
        } catch (err) {
          if (err.status === 409) {
            // 列非空：退回到“指定目标列”流程
            const opts = others.map((c) => ({ value: String(c.id), label: c.title }));
            const again = await confirmDialog({ title: t('deleteColumnTitle'), body: err.message, okText: t('delete'), danger: true, input: opts.length ? { label: t('targetColumn'), options: opts } : null });
            if (again && again.value) { await api.del(`/api/projects/${key}/columns/${id}`, { target_column_id: Number(again.value) }); await reload(); }
          } else throw err;
        }
        break;
      }
      case 'add-col': {
        const input = s.host.querySelector('[data-act=new-col]');
        const title = (input.value || '').trim();
        if (!title) return;
        await api.post(`/api/projects/${key}/columns`, { title });
        toast(t('toastCreated'), 'success');
        await reload();
        break;
      }
      case 'lane-move': {
        const dir = Number(el.dataset.dir);
        const lanes = s.meta.swimlanes.slice().sort((a, b) => a.position - b.position);
        const idx = lanes.findIndex((l) => l.id === id);
        const target = idx + dir;
        if (target < 0 || target >= lanes.length) return;
        const reordered = lanes.slice();
        reordered.splice(idx, 1);
        reordered.splice(target, 0, lanes[idx]);
        for (let i = 0; i < reordered.length; i += 1) await api.patch(`/api/projects/${key}/swimlanes/${reordered[i].id}`, { position: i + 1 });
        await reload();
        break;
      }
      case 'lane-del': {
        const ok = await confirmDialog({ title: t('deleteLaneTitle'), body: t('deleteLaneBody', { name: el.dataset.name }), okText: t('delete'), danger: true });
        if (!ok) return;
        await api.del(`/api/projects/${key}/swimlanes/${id}`, { target_swimlane_id: 0 });
        toast(t('toastDeleted'), 'success');
        await reload();
        break;
      }
      case 'add-lane': {
        const input = s.host.querySelector('[data-act=new-lane]');
        const name = (input.value || '').trim();
        if (!name) return;
        await api.post(`/api/projects/${key}/swimlanes`, { name });
        toast(t('toastCreated'), 'success');
        await reload();
        break;
      }
      case 'new-ms': openMilestoneModal({ projectKey: s.key, members: s.meta.members, onDone: reload }); break;
      case 'edit-ms': {
        const m = s.meta.milestones.find((x) => x.id === id);
        if (m) openMilestoneModal({ projectKey: s.key, milestone: m, members: s.meta.members, onDone: reload });
        break;
      }
      case 'del-ms': {
        if (!(await confirmDialog({ title: t('secMilestones'), body: t('confirmDelete', { name: el.dataset.name }), okText: t('delete'), danger: true }))) return;
        await api.del(`/api/projects/${key}/milestones/${id}`);
        toast(t('toastDeleted'), 'success');
        await reload();
        break;
      }
      case 'del-tag': {
        if (!(await confirmDialog({ title: t('secTags'), body: t('confirmDelete', { name: el.dataset.name }), okText: t('delete'), danger: true }))) return;
        await api.del(`/api/projects/${key}/tags/${id}`);
        toast(t('toastDeleted'), 'success');
        await reload();
        break;
      }
      case 'add-tag': {
        const input = s.host.querySelector('[data-act=new-tag]');
        const name = (input.value || '').trim().replace(/^#/, '');
        if (!name) return;
        await api.post(`/api/projects/${key}/tags`, { name });
        toast(t('toastCreated'), 'success');
        await reload();
        break;
      }
      case 'member-del': {
        if (!(await confirmDialog({ title: t('secMembers'), body: t('removeMemberBody', { name: el.dataset.name }), okText: t('remove'), danger: true }))) return;
        await api.del(`/api/projects/${key}/members/${id}`);
        clearAllUsers();
        toast(t('memberSaved'), 'success');
        await reload();
        break;
      }
      case 'member-add': {
        const input = s.host.querySelector('[data-act=new-member]');
        const roleSel = s.host.querySelector('[data-act=new-member-role]');
        const username = (input.value || '').trim();
        if (!username) return;
        await api.post(`/api/projects/${key}/members`, { username, role: roleSel ? roleSel.value : 'member' });
        clearAllUsers();
        toast(t('memberSaved'), 'success');
        await reload();
        break;
      }
      case 'archive': {
        const archived = !s.meta.project.is_archived;
        const proj = await api.patch(`/api/projects/${key}`, { is_archived: archived ? 1 : 0 });
        toast(t('toastSaved'), 'success');
        s.meta.project = { ...s.meta.project, ...proj };
        invalidateProject(s.key);
        await reload();
        break;
      }
      case 'export-json': {
        const res = await api.get(`/api/projects/${key}/export.json`);
        downloadBlob(JSON.stringify(res, null, 2), `${s.key}-export-${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
        toast(t('toastDownloadStarted'), 'success');
        break;
      }
      default: break;
    }
  } catch (err) {
    if (err.status !== 401) toastError(err);
  }
}

const saveCol = debounce(async (target, key) => {
  const payload = {};
  const field = target.dataset.field;
  const id = Number(target.dataset.col);
  if (field === 'title') payload.title = target.value.trim();
  else if (field === 'wip_limit') payload.wip_limit = Math.max(0, parseInt(target.value, 10) || 0);
  else if (field === 'is_done_column') payload.is_done_column = target.checked ? 1 : 0;
  if (payload.title === '') return;
  try {
    await api.patch(`/api/projects/${encodeURIComponent(key)}/columns/${id}`, payload);
    toast(t('toastSaved'), 'success');
    invalidateProject(key);
    store.meta.set(key, await api.get(`/api/projects/${encodeURIComponent(key)}`));
  } catch (err) { if (err.status !== 401) toastError(err); }
}, 350);

const saveLane = debounce(async (target, key) => {
  const payload = {};
  const field = target.dataset.field;
  const id = Number(target.dataset.lane);
  if (field === 'name') payload.name = target.value.trim();
  else if (field === 'wip_limit') payload.wip_limit = Math.max(0, parseInt(target.value, 10) || 0);
  else if (field === 'is_active') payload.is_active = target.checked ? 1 : 0;
  if (payload.name === '') return;
  try {
    await api.patch(`/api/projects/${encodeURIComponent(key)}/swimlanes/${id}`, payload);
    toast(t('toastSaved'), 'success');
    invalidateProject(key);
    store.meta.set(key, await api.get(`/api/projects/${encodeURIComponent(key)}`));
  } catch (err) { if (err.status !== 401) toastError(err); }
}, 350);

const saveTag = debounce(async (target, key) => {
  const field = target.dataset.field;
  const id = Number(target.dataset.tag);
  const payload = field === 'color' ? { color: target.value } : { name: target.value.trim().replace(/^#/, '') };
  if (field === 'name' && !payload.name) return;
  try {
    await api.patch(`/api/projects/${encodeURIComponent(key)}/tags/${id}`, payload);
    toast(t('tagSaved'), 'success');
    invalidateProject(key);
    store.meta.set(key, await api.get(`/api/projects/${encodeURIComponent(key)}`));
  } catch (err) { if (err.status !== 401) toastError(err); }
}, 450);

async function onChange(e) {
  const s = st;
  const target = e.target;
  try {
    if (target.dataset.col) { await saveCol(target, s.key); return; }
    if (target.dataset.lane) { await saveLane(target, s.key); return; }
    if (target.dataset.tag) { await saveTag(target, s.key); return; }
    if (target.dataset.member) {
      await api.post(`/api/projects/${encodeURIComponent(s.key)}/members`, { user_id: Number(target.dataset.member), role: target.value });
      toast(t('memberSaved'), 'success');
      await reload();
    }
  } catch (err) { if (err.status !== 401) toastError(err); }
}
