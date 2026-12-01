// report.js — 周报：选项目 + 周次 → Markdown 预览、复制、下载 .md、下载自包含 .html（/report）。
import { api } from './api.js';
import {
  t, esc, icon, skeleton, emptyState, mdToHtml, toast, isoWeekKey, shiftWeekKey, weekBounds,
  weekTitle, downloadBlob,
} from './ui.js';
import { fetchProjects } from './store.js';

let st = null;

export async function renderReport(host, { params = {} } = {}) {
  st = {
    host,
    projects: [],
    key: params.project || '',
    week: params.week || isoWeekKey(),
    mode: params.mode === 'rendered' ? 'rendered' : 'md',
    data: null,
    loading: false,
  };
  host.innerHTML = `<div class="report-view">${skeleton(2, 'card')}</div>`;
  try {
    st.projects = await fetchProjects(true);
  } catch (err) {
    if (err.status === 401) return () => {};
    host.innerHTML = `<div class="empty"><p>${esc(err.message || t('loadFailed'))}</p></div>`;
    return () => {};
  }
  if (!st.key && st.projects.length) st.key = st.projects[0].key;
  layout();
  if (st.key) await generate();
  return () => { st = null; };
}

function layout() {
  const s = st;
  const host = s.host;
  if (!s.projects.length) {
    host.innerHTML = `<div class="report-view">${emptyState(t('reportNoProjects'), t('projectsEmptyAction'), 'goto-projects', 'projects')}</div>`;
    host.querySelector('[data-action=projectsEmptyAction]').onclick = () => { location.href = '/projects'; };
    return;
  }
  const wb = weekBounds(s.week);
  host.innerHTML = `<div class="report-view">
    <div class="report-toolbar glass">
      <label class="inline-label">${esc(t('reportProject'))}
        <select class="select" data-act="project">
          ${s.projects.map((p) => `<option value="${esc(p.key)}"${p.key === s.key ? ' selected' : ''}>${esc(p.name)}（${esc(p.key)}）</option>`).join('')}
        </select></label>
      <label class="inline-label">${esc(t('week'))}
        <span class="week-stepper">
          <button class="icon-btn icon-btn-sm" data-act="week-prev" aria-label="${esc(t('reportWeekPrev'))}">${icon('chevronLeft')}</button>
          <input class="input input-week" type="week" data-act="week" value="${esc(s.week)}">
          <button class="icon-btn icon-btn-sm" data-act="week-next" aria-label="${esc(t('reportWeekNext'))}">${icon('chevronRight')}</button>
        </span></label>
      <button class="btn btn-sm" data-act="week-now">${esc(t('reportWeekNow'))}</button>
      <span class="muted week-range">${esc(weekTitle(wb.from))}</span>
      <span class="spacer"></span>
      <button class="btn btn-primary btn-sm" data-act="generate">${esc(t('reportGenerate'))}</button>
    </div>
    <div class="report-body">
      <section class="report-preview glass">
        <div class="report-preview-head">
          <div class="seg">
            <button class="seg-btn ${s.mode === 'md' ? 'is-active' : ''}" data-act="mode" data-mode="md">${esc(t('reportPreviewMd'))}</button>
            <button class="seg-btn ${s.mode === 'rendered' ? 'is-active' : ''}" data-act="mode" data-mode="rendered">${esc(t('reportPreviewRendered'))}</button>
          </div>
          <span class="spacer"></span>
          <button class="btn btn-sm" data-act="copy" ${s.data ? '' : 'disabled'}>${icon('copy')}${esc(t('reportCopy'))}</button>
          <button class="btn btn-sm" data-act="dl-md" ${s.data ? '' : 'disabled'}>${icon('download')}${esc(t('reportDownloadMd'))}</button>
          <button class="btn btn-sm" data-act="dl-html" ${s.data ? '' : 'disabled'}>${icon('download')}${esc(t('reportDownloadHtml'))}</button>
        </div>
        <div class="report-content" data-content>${contentHtml()}</div>
      </section>
      <aside class="report-side">${statsHtml()}</aside>
    </div>
  </div>`;
  bind();
}

function contentHtml() {
  const s = st;
  if (s.loading) return `<div class="report-md">${skeleton(3, 'row')}</div>`;
  if (s.error) return `<div class="empty"><p>${esc(s.error.message || t('loadFailed'))}</p><button class="btn btn-primary" data-act="generate">${esc(t('reportGenerate'))}</button></div>`;
  if (!s.data) return emptyState(t('reportEmpty'), t('reportEmptyAction'), 'generate', 'report');
  return s.mode === 'rendered'
    ? `<div class="md-preview report-md">${mdToHtml(s.data.markdown)}</div>`
    : `<pre class="report-md-src">${esc(s.data.markdown)}</pre>`;
}

function statsHtml() {
  const s = st;
  if (!s.data) return '';
  const x = s.data.stats || {};
  const items = [
    ['statCompleted', x.completed], ['statInProgress', x.in_progress], ['statNextWeek', x.next_week],
    ['statOverdue', x.overdue, 'red'], ['statBlocked', x.blocked, 'orange'], ['statMsNear', x.milestones_near, 'purple'],
    ['statMsMissed', x.milestones_missed],
  ];
  return `<div class="stat-card glass">
    <h3>${esc(t('reportStats'))}</h3>
    <div class="stat-grid">${items.map(([k, v, tone]) => `<div class="stat ${tone || ''}"><b>${Number(v || 0)}</b><span>${esc(t(k))}</span></div>`).join('')}</div>
    <div class="stat-meta muted">${esc(x.week || '')} · ${esc(x.week_from || '')} ~ ${esc(x.week_to || '')}</div>
  </div>`;
}

function refreshContent() {
  const s = st;
  const c = s.host.querySelector('[data-content]');
  if (c) c.innerHTML = contentHtml();
  const side = s.host.querySelector('aside.report-side');
  if (side) side.innerHTML = statsHtml();
  for (const b of s.host.querySelectorAll('[data-act=copy],[data-act=dl-md],[data-act=dl-html]')) b.disabled = !s.data;
  for (const b of s.host.querySelectorAll('[data-act=mode]')) b.classList.toggle('is-active', b.dataset.mode === s.mode);
  const gen = s.host.querySelector('[data-act=generate]');
  if (gen) gen.disabled = s.loading;
  bind();
}

async function generate() {
  const s = st;
  if (!s.key) return;
  s.loading = true;
  s.error = null;
  refreshContent();
  syncUrl();
  try {
    s.data = await api.get(`/api/projects/${encodeURIComponent(s.key)}/report/weekly`, { week: s.week });
    if (st !== s) return;
    toast(t('reportGenerated'), 'success');
  } catch (err) {
    if (err.status === 401) return;
    s.data = null;
    s.error = err;
  } finally {
    s.loading = false;
    if (st === s) refreshContent();
  }
}

function syncUrl() {
  const url = new URL(location.href);
  url.searchParams.set('project', st.key);
  url.searchParams.set('week', st.week);
  history.replaceState(null, '', url.pathname + url.search);
}

function fileName(ext) {
  const s = st;
  const name = (s.data && s.data.project && s.data.project.name) || s.key;
  return `${name}_${s.week}_${t('reportFileBase')}.${ext}`;
}

async function copyMd() {
  if (!st.data) return;
  try {
    await navigator.clipboard.writeText(st.data.markdown);
    toast(t('toastCopied'), 'success');
  } catch (_) {
    // 退路：隐藏 textarea + execCommand
    const ta = document.createElement('textarea');
    ta.value = st.data.markdown;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand && document.execCommand('copy');
    ta.remove();
    toast(ok ? t('toastCopied') : t('toastCopyFailed'), ok ? 'success' : 'error');
  }
}

/** 自包含亮色 HTML（内联样式，无外部资源，断网可看、可直接发邮件附件）。 */
export function reportHtmlDoc(md, title) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
:root{--text:#1d1d1f;--text-2:#6e6e73;--accent:#0071e3;--stroke:rgba(0,0,0,.07);--bg:#f5f5f7}
*{box-sizing:border-box}
body{margin:0;background:var(--bg) radial-gradient(900px 400px at 10% -10%,#e8f0ff,transparent),radial-gradient(700px 380px at 100% 0,#eef2ff,transparent);
 color:var(--text);font:15px/1.65 -apple-system,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif}
main{max-width:860px;margin:40px auto;padding:40px 48px;background:#fff;border:1px solid var(--stroke);border-radius:22px;box-shadow:0 8px 32px rgba(0,0,0,.06)}
h1{font-size:26px;font-weight:600;letter-spacing:-.02em;margin:0 0 8px}
h2{font-size:19px;font-weight:600;margin:32px 0 10px;padding-bottom:8px;border-bottom:1px solid var(--stroke)}
h3{font-size:16px;font-weight:600;margin:22px 0 8px;color:var(--text-2)}
p{margin:6px 0} ul{margin:6px 0;padding-left:22px} li{margin:4px 0}
blockquote{margin:12px 0;padding:8px 14px;border-left:3px solid var(--accent);color:var(--text-2);background:#f5f8ff;border-radius:0 10px 10px 0}
code{font:13px ui-monospace,SFMono-Regular,Menlo,monospace;background:#f2f2f4;padding:1px 5px;border-radius:5px}
pre{background:#f2f2f4;padding:12px 14px;border-radius:10px;overflow:auto}
table{border-collapse:collapse;width:100%;font-size:14px;margin:8px 0}
th,td{border-bottom:1px solid var(--stroke);padding:7px 10px;text-align:left}
th{color:var(--text-2);font-weight:500;background:#fafafa}
strong{font-weight:600} a{color:var(--accent);text-decoration:none}
@media print{body{background:#fff}main{box-shadow:none;border:0;margin:0;padding:0}}
</style></head>
<body><main>${mdToHtml(md)}</main></body></html>`;
}

function bind() {
  const s = st;
  s.host.onclick = async (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    if (act === 'generate') generate();
    else if (act === 'project') { /* select 走 change */ }
    else if (act === 'week-prev') { s.week = shiftWeekKey(s.week, -1); layout(); generate(); }
    else if (act === 'week-next') { s.week = shiftWeekKey(s.week, 1); layout(); generate(); }
    else if (act === 'week-now') { s.week = isoWeekKey(); layout(); generate(); }
    else if (act === 'mode') { s.mode = el.dataset.mode; refreshContent(); }
    else if (act === 'copy') copyMd();
    else if (act === 'dl-md') {
      if (!s.data) return;
      downloadBlob(s.data.markdown, fileName('md'), 'text/markdown;charset=utf-8');
      toast(t('toastDownloadStarted'), 'success');
    } else if (act === 'dl-html') {
      if (!s.data) return;
      const title = (s.data.markdown.split('\n')[0] || '').replace(/^#\s*/, '') || s.key;
      downloadBlob(reportHtmlDoc(s.data.markdown, title), fileName('html'), 'text/html;charset=utf-8');
      toast(t('toastDownloadStarted'), 'success');
    }
  };
  s.host.onchange = (e) => {
    if (e.target.dataset.act === 'project') { s.key = e.target.value; generate(); }
    else if (e.target.dataset.act === 'week') {
      const v = e.target.value;
      if (/^\d{4}-W\d{2}$/.test(v)) { s.week = v; layout(); generate(); }
    }
  };
}
