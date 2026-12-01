// admin.js — 系统设置（admin）：用户管理、API Token、备份下载、系统信息（/admin）。
import { api, state, request } from './api.js';
import {
  t, esc, icon, avatar, skeleton, toast, toastError, openModal, confirmDialog, roleLabel, fmtDateTime, num,
  DASH,
} from './ui.js';
import { clearAllUsers } from './store.js';

const ROLES = ['admin', 'manager', 'member', 'viewer'];
let st = null;

export async function renderAdmin(host, { params = {} } = {}) {
  if (!state.user || state.user.role !== 'admin') {
    host.innerHTML = `<div class="empty"><p>${esc(t('adminOnly'))}</p></div>`;
    return () => {};
  }
  st = { host, tab: ['users', 'tokens', 'backup', 'info'].includes(params.tab) ? params.tab : 'users', users: [], info: null };
  host.innerHTML = `<div class="admin-view">${skeleton(4, 'row')}</div>`;
  try {
    const [users, info] = await Promise.all([api.get('/api/users'), api.get('/api/admin/info')]);
    st.users = users || [];
    st.info = info;
    paint();
  } catch (err) {
    if (err.status === 401) return () => {};
    host.innerHTML = `<div class="empty"><p>${esc(err.message || t('loadFailed'))}</p><button class="btn" data-act="reload">${esc(t('retry'))}</button></div>`;
    host.querySelector('[data-act=reload]').onclick = () => renderAdmin(host, { params });
  }
  return () => { st = null; };
}

function paint() {
  const s = st;
  const host = s.host;
  const tabs = [
    ['users', 'secUsers', 'users'], ['tokens', 'secTokens', 'key'],
    ['backup', 'secBackupAdmin', 'database'], ['info', 'secInfo', 'info'],
  ];
  host.innerHTML = `<div class="admin-view">
    <div class="subnav seg seg-lg" role="tablist">
      ${tabs.map(([id, key, ic]) => `<button class="seg-btn ${s.tab === id ? 'is-active' : ''}" data-act="tab" data-tab="${id}" role="tab">${icon(ic)}${esc(t(key))}</button>`).join('')}
    </div>
    <section class="admin-panel glass" data-panel></section>
  </div>`;
  paintPanel();
  host.onclick = onClick;
  host.onchange = onChange;
  host.onsubmit = onSubmit;
}

function paintPanel() {
  const s = st;
  const panel = s.host.querySelector('[data-panel]');
  if (!panel) return;
  if (s.tab === 'users') panel.innerHTML = usersHtml();
  else if (s.tab === 'tokens') panel.innerHTML = tokensHtml();
  else if (s.tab === 'backup') panel.innerHTML = backupHtml();
  else panel.innerHTML = infoHtml();
}

function usersHtml() {
  const users = st.users;
  return `<div class="panel-head">
      <div><h2>${esc(t('secUsers'))}</h2><p class="muted">${esc(t('usersHint'))}</p></div>
      <button class="btn btn-primary btn-sm" data-act="new-user">${icon('plus')}${esc(t('addUser'))}</button>
    </div>
    <div class="table-wrap"><table class="data-table">
      <thead><tr><th>${esc(t('userNameShort'))}</th><th>${esc(t('userDisplay'))}</th><th>${esc(t('email'))}</th>
        <th>${esc(t('userRole'))}</th><th>${esc(t('userActive'))}</th><th>${esc(t('secTokens'))}</th><th>${esc(t('createdAt'))}</th><th></th></tr></thead>
      <tbody>${users.map((u) => `<tr class="${u.is_active ? '' : 'is-inactive'}">
        <td>${avatar(u, 'xs')}<span class="cell-name mono">${esc(u.username)}</span>${u.id === state.user.id ? '<span class="pill pill-quiet">我</span>' : ''}</td>
        <td>${esc(u.display_name)}</td><td class="muted">${esc(u.email || '')}</td>
        <td><select class="select inline-select" data-act="role" data-id="${u.id}" ${u.id === state.user.id ? 'disabled' : ''}>
          ${ROLES.map((r) => `<option value="${r}"${u.role === r ? ' selected' : ''}>${esc(roleLabel(r))}</option>`).join('')}
        </select></td>
        <td>${u.is_active ? `<span class="pill pill-open">${esc(t('userActive'))}</span>` : `<span class="pill pill-quiet">${esc(t('userInactive'))}</span>`}</td>
        <td>${u.has_api_token ? `<span class="pill pill-token">${esc(t('tokenHas'))}</span>` : `<span class="muted">${esc(t('tokenNone'))}</span>`}</td>
        <td class="muted nowrap">${esc(fmtDateTime(u.created_at))}</td>
        <td class="td-actions">
          <button class="btn btn-sm btn-quiet" data-act="reset-pwd" data-id="${u.id}" data-name="${esc(u.display_name)}">${esc(t('resetPassword'))}</button>
          ${u.id === state.user.id ? '' : `<button class="btn btn-sm btn-quiet ${u.is_active ? 'btn-ghost-danger' : ''}" data-act="toggle-active" data-id="${u.id}" data-active="${u.is_active ? 1 : 0}">${esc(u.is_active ? t('toggleActive') : t('toggleActivate'))}</button>`}
        </td></tr>`).join('')}
      </tbody></table></div>`;
}

function tokensHtml() {
  const users = st.users;
  return `<div class="panel-head"><div><h2>${esc(t('secTokens'))}</h2>
    <p class="muted">${esc(t('tokenUsage'))}</p></div></div>
    <div class="token-list">
      ${users.map((u) => `<div class="token-row">
        ${avatar(u, 'sm')}
        <div class="token-who"><b>${esc(u.display_name)}</b><span class="muted mono">${esc(u.username)}</span></div>
        <span class="token-state">${u.has_api_token ? `<code class="token-shown">pmt_••••••••</code>` : `<span class="muted">${esc(t('tokenNone'))}</span>`}</span>
        <span class="spacer"></span>
        ${u.has_api_token ? `<button class="btn btn-sm" data-act="token-revoke" data-id="${u.id}" data-name="${esc(u.display_name)}">${esc(t('tokenRevoke'))}</button>` : ''}
        <button class="btn btn-sm ${u.has_api_token ? '' : 'btn-primary'}" data-act="token-gen" data-id="${u.id}" data-name="${esc(u.display_name)}">${icon('key')}${esc(u.has_api_token ? t('tokenRegen') : t('tokenGenerate'))}</button>
      </div>`).join('')}
    </div>`;
}

function backupHtml() {
  return `<div class="panel-head"><div><h2>${esc(t('secBackupAdmin'))}</h2><p class="muted">${esc(t('backupHint'))}</p></div></div>
    <div class="backup-box">
      <div class="backup-icon">${icon('database')}</div>
      <div class="backup-text"><b>GET /api/admin/backup.json</b>
        <span class="muted">${esc(t('infoDbPath'))}: <code>${esc(st.info.db_path)}</code> · ${esc(t('infoUploads'))}: <code>${esc(st.info.uploads_dir)}</code></span></div>
      <button class="btn btn-primary" data-act="download-backup">${icon('download')}${esc(t('backupDownload'))}</button>
    </div>`;
}

function infoHtml() {
  const info = st.info;
  const rows = [
    [t('infoAppVersion'), info.version],
    [t('infoSchemaVersion'), info.schema_version],
    [t('infoDbPath'), info.db_path],
    [t('infoUploads'), info.uploads_dir],
    [t('infoAuthMethod'), info.auth_method === 'token' ? t('authToken') : t('authSession')],
    [t('generatedNow'), fmtDateTime(nowStamp())],
  ];
  const counts = info.counts || {};
  return `<div class="panel-head"><div><h2>${esc(t('secInfo'))}</h2></div></div>
    <dl class="info-list">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd class="mono">${esc(v == null ? DASH : v)}</dd></div>`).join('')}</dl>
    <h3 class="sub-head">${esc(t('infoCounts'))}</h3>
    <div class="stat-grid">${Object.entries(counts).map(([k, v]) => `<div class="stat"><b>${num(v)}</b><span>${esc(k)}</span></div>`).join('')}</div>`;
}

/* ------------------------------------------------------------------ */
/* 事件                                                                */
/* ------------------------------------------------------------------ */
async function onClick(e) {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const s = st;
  const id = Number(el.dataset.id);
  const act = el.dataset.act;
  try {
    if (act === 'tab') { s.tab = el.dataset.tab; const url = new URL(location.href); url.searchParams.set('tab', s.tab); history.replaceState(null, '', url.pathname + url.search); paint(); return; }
    if (act === 'reload') { paintPanel(); return; }
    if (act === 'new-user') { openNewUser(); return; }
    if (act === 'reset-pwd') { await resetPassword(id, el.dataset.name); return; }
    if (act === 'toggle-active') {
      const active = el.dataset.active !== '1';
      await api.patch(`/api/users/${id}`, { is_active: active ? 1 : 0 });
      const u = s.users.find((x) => x.id === id);
      if (u) u.is_active = active ? 1 : 0;
      toast(t('toastSaved'), 'success');
      paintPanel();
      return;
    }
    if (act === 'token-gen') { await generateToken(id, !!s.users.find((x) => x.id === id)?.has_api_token); return; }
    if (act === 'token-revoke') {
      if (!(await confirmDialog({ title: t('tokenRevoke'), body: t('tokenConfirmRevoke'), okText: t('tokenRevoke'), danger: true }))) return;
      await api.patch(`/api/users/${id}`, { revoke_token: true });
      const u = s.users.find((x) => x.id === id);
      if (u) u.has_api_token = false;
      toast(t('toastSaved'), 'success');
      paintPanel();
      return;
    }
    if (act === 'copy-token') { await copyText(el.dataset.token); return; }
    if (act === 'download-backup') { await downloadBackup(); return; }
  } catch (err) {
    if (err.status === 403) toast(t('adminOnly'), 'error');
    else if (err.status !== 401) toastError(err);
  }
}

async function onChange(e) {
  const sel = e.target.closest('[data-act=role]');
  if (!sel) return;
  try {
    const res = await api.patch(`/api/users/${Number(sel.dataset.id)}`, { role: sel.value });
    const u = st.users.find((x) => x.id === res.id);
    if (u) u.role = res.role;
    clearAllUsers();
    toast(t('toastSaved'), 'success');
  } catch (err) { if (err.status !== 401) toastError(err); paintPanel(); }
}

function onSubmit() { /* forms are handled inline */ }

async function openNewUser() {
  const body = document.createElement('form');
  body.className = 'form-grid';
  body.autocomplete = 'off';
  body.innerHTML = `
    <label class="field"><span>${esc(t('userNameShort'))}</span><input class="input" name="username" required maxlength="64" autocomplete="off"></label>
    <label class="field"><span>${esc(t('userDisplay'))}</span><input class="input" name="display_name" maxlength="64"></label>
    <label class="field"><span>${esc(t('email'))}</span><input class="input" type="email" name="email" maxlength="128"></label>
    <label class="field"><span>${esc(t('userRole'))}</span><select class="select" name="role">${ROLES.map((r) => `<option value="${r}"${r === 'member' ? ' selected' : ''}>${esc(roleLabel(r))}</option>`).join('')}</select></label>
    <label class="field field-wide"><span>${esc(t('password'))} · ${esc(t('userCreateHint'))}</span><input class="input" name="password" type="password" minlength="6" autocomplete="new-password"></label>`;
  const foot = document.createElement('div');
  foot.className = 'row-end';
  const cancel = Object.assign(document.createElement('button'), { className: 'btn', textContent: t('cancel') });
  const ok = Object.assign(document.createElement('button'), { className: 'btn btn-primary', textContent: t('create') });
  ok.type = 'submit';
  ok.setAttribute('form', 'new-user-form');
  body.id = 'new-user-form';
  foot.append(cancel, ok);
  const modal = openModal({ title: t('addUser'), body, footer: foot });
  cancel.onclick = () => modal.close(null);
  body.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(body);
    const payload = {};
    for (const [k, v] of fd.entries()) if (String(v).trim()) payload[k] = String(v).trim();
    if (!payload.password) delete payload.password;
    try {
      const res = await api.post('/api/users', payload);
      clearAllUsers();
      toast(t('toastCreated'), 'success');
      modal.close(true);
      st.users = await api.get('/api/users');
      paintPanel();
      const extra = res.password ? `\n${t('generatedPassword')}: ${res.password}` : '';
      if (extra) showSecret(t('generatedPassword'), res.password);
    } catch (err) { if (err.status !== 401) toastError(err); }
  });
}

async function resetPassword(id, name) {
  const pwd = randomPassword();
  if (!(await confirmDialog({ title: t('resetPassword'), body: `${name} · ${t('resetPasswordTitle')}`, okText: t('resetPassword') }))) return;
  try {
    await api.patch(`/api/users/${id}`, { password: pwd });
    st.users = await api.get('/api/users');
    paintPanel();
    showSecret(t('resetPasswordDone'), pwd);
  } catch (err) { if (err.status !== 401) toastError(err); }
}

async function generateToken(id, regen) {
  if (regen && !(await confirmDialog({ title: t('tokenRegen'), body: t('tokenConfirmRevoke'), okText: t('tokenRegen'), danger: true }))) return;
  try {
    const res = await api.patch(`/api/users/${id}`, { generate_token: true });
    const u = st.users.find((x) => x.id === res.id);
    if (u) u.has_api_token = true;
    paintPanel();
    if (res.api_token) showSecret(t('tokenGenerated'), res.api_token);
  } catch (err) { if (err.status !== 401) toastError(err); }
}

function showSecret(title, value) {
  const body = document.createElement('div');
  body.className = 'secret-box';
  body.innerHTML = `<p>${esc(title)}</p><div class="secret-row"><code class="secret">${esc(value)}</code>
    <button class="btn btn-sm" data-act="copy-token" data-token="${esc(value)}">${icon('copy')}${esc(t('copy'))}</button></div>
    <p class="muted">${esc(t('tokenUsage'))}</p>`;
  const foot = document.createElement('div');
  foot.className = 'row-end';
  const ok = Object.assign(document.createElement('button'), { className: 'btn btn-primary', textContent: t('ok') });
  foot.append(ok);
  const modal = openModal({ title, body, footer: foot });
  ok.onclick = () => modal.close(null);
  body.querySelector('[data-act=copy-token]').onclick = async (e) => copyText(e.currentTarget.dataset.token);
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast(t('toastCopied'), 'success'); }
  catch (_) { toast(t('toastCopyFailed'), 'error'); }
}

function nowStamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function randomPassword() {
  // 3 组可读字符，避免 0/O、1/l 混淆
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const buf = new Uint32Array(16);
  crypto.getRandomValues(buf);
  return Array.from(buf, (n) => alphabet[n % alphabet.length]).join('');
}

async function downloadBackup() {
  try {
    const res = await request('GET', '/api/admin/backup.json', { raw: true });
    const blob = await res.blob();
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pm-backup-${stamp}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast(t('toastDownloadStarted'), 'success');
  } catch (err) { if (err.status !== 401) toastError(err); }
}

