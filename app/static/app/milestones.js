// milestones.js — 里程碑表 + “下一个刚性节点倒计时”（/p/{key}/milestones）。
import { api, optimistic } from './api.js';
import {
  t, esc, icon, skeleton, emptyState, toast, toastError, fmtDateFull, parseDate, dayDiff, msLabel,
  avatar, openModal, DASH,
} from './ui.js';
import { store, invalidateProject, canManage, userOptions } from './store.js';

const GATES = ['', 'G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'PDR', 'APQP'];
let st = null;

export async function renderMilestones(host, key) {
  st = { host, key, meta: store.meta.get(key) || null };
  if (!st.meta) st.meta = await api.get(`/api/projects/${encodeURIComponent(key)}`);
  paint();
  // 列表接口在读取时会把过期未达成的里程碑回写为 missed，因此以它为最新来源
  try {
    const fresh = await api.get(`/api/projects/${encodeURIComponent(key)}`);
    st.meta = fresh;
    paint();
  } catch (_) { /* 失败时保留首屏 */ }
  return () => { st = null; };
}

async function reload() {
  const s = st;
  try {
    s.meta = await api.get(`/api/projects/${encodeURIComponent(s.key)}`);
    store.meta.set(s.key, s.meta);
    paint();
  } catch (err) { if (err.status !== 401) toastError(err); }
}

function countdownHtml(milestones) {
  const today = new Date();
  const pending = milestones
    .filter((m) => m.is_hard && m.status !== 'hit' && m.due_date)
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
  if (!pending.length) {
    return `<div class="countdown glass is-empty"><span class="cd-label">${esc(t('msNextHard'))}</span>
      <span class="cd-text">${esc(t('msNoHard'))}</span></div>`;
  }
  const next = pending.find((m) => dayDiff(today, parseDate(m.due_date)) >= 0) || pending[0];
  const days = dayDiff(today, parseDate(next.due_date));
  const tone = days < 0 ? 'is-past' : days === 0 ? 'is-today' : days <= 7 ? 'is-soon' : '';
  const label = days < 0 ? `${esc(t('msOverdueBy'))} ${Math.abs(days)} ${esc(t('msDays'))}`
    : days === 0 ? esc(t('msToday')) : esc(t('msCountdown', { date: fmtDateFull(next.due_date) }));
  return `<div class="countdown glass ${tone}">
    <span class="cd-label">${esc(t('msNextHard'))}${next.gate ? ` · ${esc(next.gate)}` : ''}</span>
    <span class="cd-main"><span class="cd-name"><span class="star-glyph"></span>${esc(next.name)}</span>
      <span class="cd-days">T<span class="cd-sign">${days >= 0 ? '' : '−'}</span><b>${Math.abs(days)}</b><small>${esc(t('msDays'))}</small></span></span>
    <span class="cd-sub">${label}${next.owner_name ? ` · ${esc(next.owner_name)}` : ''} · ${esc(t('msTasks'))} ${next.open_task_count}/${next.task_count}</span>
  </div>`;
}

function paint() {
  const s = st;
  const host = s.host;
  const ms = (s.meta.milestones || []).slice().sort((a, b) => (b.is_hard - a.is_hard) || String(a.due_date || '').localeCompare(String(b.due_date || '')) || a.position - b.position);
  const canEdit = canManage(s.key);
  const today = new Date();
  host.innerHTML = `<div class="ms-view">
    ${countdownHtml(ms)}
    ${canEdit ? `<div class="page-actions"><button class="btn btn-primary btn-sm" data-act="new-ms">${icon('plus')}${esc(t('msCreate'))}</button></div>` : ''}
    ${ms.length ? `<div class="table-wrap">
      <table class="data-table ms-table">
        <thead><tr>
          <th>${esc(t('msName'))}</th><th>${esc(t('msGate'))}</th><th>${esc(t('msDate'))}</th>
          <th class="th-center">${esc(t('msHard'))}</th><th>${esc(t('msOwner'))}</th>
          <th>${esc(t('msStatus'))}</th><th class="th-num">${esc(t('msTasks'))}</th><th>${esc(t('msNotes'))}</th>
        </tr></thead>
        <tbody>
          ${ms.map((m) => {
            const days = m.due_date ? dayDiff(today, parseDate(m.due_date)) : null;
            const left = days == null ? '' : days < 0 ? t('msPast', { n: Math.abs(days) }) : days === 0 ? t('msToday') : t('msDayLeft', { n: days });
            return `<tr class="${m.status === 'missed' ? 'is-missed' : ''} ${m.is_hard ? 'is-hard' : ''}">
              <td class="ms-name">${m.is_hard ? '<span class="star-glyph" title="' + esc(t('hardMilestone')) + '"></span>' : ''}<b>${esc(m.name)}</b></td>
              <td>${m.gate ? `<span class="gate-chip">${esc(m.gate)}</span>` : esc(DASH)}</td>
              <td class="nowrap">${m.due_date ? esc(m.due_date) : esc(DASH)}${left ? `<span class="ms-left ${days < 0 ? 'is-past' : days <= 7 ? 'is-soon' : ''}">${esc(left)}</span>` : ''}</td>
              <td class="th-center">${m.is_hard ? '<span class="star-glyph"></span>' : esc(DASH)}</td>
              <td>${m.owner_name ? `${avatar({ display_name: m.owner_name, color: colorOf(m.owner_id) }, 'xs')}<span class="cell-name">${esc(m.owner_name)}</span>` : esc(DASH)}</td>
              <td>${canEdit
                ? `<select class="select inline-select ms-status status-${esc(m.status)}" data-ms="${m.id}">
                     <option value="planned"${m.status === 'planned' ? ' selected' : ''}>${esc(t('msPlanned'))}</option>
                     <option value="hit"${m.status === 'hit' ? ' selected' : ''}>${esc(t('msHit'))}</option>
                     <option value="missed"${m.status === 'missed' ? ' selected' : ''}>${esc(t('msMissed'))}</option>
                   </select>`
                : `<span class="pill ms-pill status-${esc(m.status)}">${esc(msLabel(m.status))}</span>`}</td>
              <td class="th-num"><a class="count-link" href="/p/${esc(s.key)}?filters=${encodeURIComponent('milestone:' + m.id)}" title="${esc(t('msGoBoard'))}">${m.open_task_count}/${m.task_count}</a></td>
              <td class="muted ms-notes" title="${esc(m.notes || '')}">${esc(m.notes || DASH)}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table></div>`
      : emptyState(t('msEmpty'), canEdit ? t('msEmptyAction') : '', canEdit ? 'new-ms' : '', 'milestone')}
  </div>`;
  bind();
}

function colorOf(id) {
  const m = (st.meta.members || []).find((x) => x.user_id === id);
  return (m && m.color) || '#8e8e93';
}

function bind() {
  const s = st;
  s.host.onclick = (e) => {
    const act = e.target.closest('[data-act]');
    if (act && act.dataset.act === 'new-ms') {
      e.preventDefault();
      openMilestoneModal({ projectKey: s.key, members: s.meta.members || [], onDone: reload });
    }
  };
  s.host.onchange = async (e) => {
    const sel = e.target.closest('[data-ms]');
    if (!sel) return;
    const id = Number(sel.dataset.ms);
    const m = s.meta.milestones.find((x) => x.id === id);
    if (!m) return;
    const value = sel.value;
    const old = m.status;
    if (value === old) return;
    try {
      await optimistic({
        request: () => api.patch(`/api/projects/${encodeURIComponent(s.key)}/milestones/${id}`, { status: value }),
        apply: () => { m.status = value; sel.className = `select inline-select ms-status status-${value}`; },
        rollback: () => { m.status = old; sel.value = old; },
      });
      invalidateProject(s.key);
      toast(t('toastSaved'), 'success');
      await reload();
    } catch (err) { if (err.status !== 401) toastError(err); }
  };
}

/** 新建/编辑里程碑弹窗（设置页也复用）。 */
export function openMilestoneModal({ projectKey, milestone = null, members = [], onDone }) {
  const isEdit = !!milestone;
  const body = document.createElement('div');
  body.className = 'form-grid';
  body.innerHTML = `
    <label class="field field-wide"><span>${esc(t('msName'))}</span><input class="input" name="name" required maxlength="200" value="${esc(milestone ? milestone.name : '')}" placeholder="${esc(t('keyOrNamePlaceholder'))}"></label>
    <label class="field"><span>${esc(t('msGate'))}</span><select class="select" name="gate">${GATES.map((g) => `<option value="${g}"${milestone && milestone.gate === g ? ' selected' : ''}>${esc(g || t('none'))}</option>`).join('')}</select></label>
    <label class="field"><span>${esc(t('msDate'))}</span><input class="input" type="date" name="due_date" value="${esc(milestone ? milestone.due_date || '' : '')}"></label>
    <label class="field"><span>${esc(t('msOwner'))}</span><select class="select" name="owner_id">${userOptions(members.map((m) => ({ id: m.user_id, display_name: m.display_name, username: m.username, is_active: m.is_active })), milestone ? milestone.owner_id : null)}</select></label>
    <label class="field"><span>${esc(t('msStatus'))}</span><select class="select" name="status">${['planned', 'hit', 'missed'].map((v) => `<option value="${v}"${(milestone ? milestone.status : 'planned') === v ? ' selected' : ''}>${esc(msLabel(v))}</option>`).join('')}</select></label>
    <label class="field field-wide check-line"><input type="checkbox" name="is_hard" ${milestone && milestone.is_hard ? 'checked' : ''}><span>${esc(t('hardMilestone'))}</span></label>
    <label class="field field-wide"><span>${esc(t('msNotes'))}</span><textarea class="textarea" name="notes" rows="3">${esc(milestone ? milestone.notes || '' : '')}</textarea></label>`;
  const foot = document.createElement('div');
  foot.className = 'row-end';
  const cancel = document.createElement('button');
  cancel.className = 'btn';
  cancel.textContent = t('cancel');
  const ok = document.createElement('button');
  ok.className = 'btn btn-primary';
  ok.textContent = isEdit ? t('save') : t('create');
  foot.append(cancel, ok);
  const modal = openModal({ title: isEdit ? t('msTitle') : t('msCreate'), body, footer: foot });
  cancel.onclick = () => modal.close(null);
  let busy = false;
  ok.onclick = async () => {
    if (busy) return;
    const name = body.querySelector('[name=name]').value.trim();
    if (!name) { body.querySelector('[name=name]').focus(); return; }
    const payload = {
      name,
      gate: body.querySelector('[name=gate]').value || null,
      due_date: body.querySelector('[name=due_date]').value || null,
      owner_id: body.querySelector('[name=owner_id]').value ? Number(body.querySelector('[name=owner_id]').value) : null,
      status: body.querySelector('[name=status]').value,
      is_hard: body.querySelector('[name=is_hard]').checked ? 1 : 0,
      notes: body.querySelector('[name=notes]').value || null,
    };
    busy = true;
    ok.disabled = true;
    try {
      if (isEdit) await api.patch(`/api/projects/${encodeURIComponent(projectKey)}/milestones/${milestone.id}`, payload);
      else await api.post(`/api/projects/${encodeURIComponent(projectKey)}/milestones`, payload);
      invalidateProject(projectKey);
      toast(t('toastSaved'), 'success');
      modal.close(true);
      if (onDone) onDone();
    } catch (err) {
      if (err.status !== 401) toastError(err);
    } finally { busy = false; ok.disabled = false; }
  };
  return modal;
}

export function openNewMilestone(projectKey, onDone) {
  const meta = store.meta.get(projectKey);
  return openMilestoneModal({ projectKey, members: (meta && meta.members) || [], onDone });
}

export const reloadMilestones = reload;
