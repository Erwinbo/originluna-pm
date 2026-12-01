// icons.js — 全部图标为内联 SVG 字符串（无外部图标库、无字体文件）。
// 用法：icon('board') -> '<svg …>…</svg>'；CSS 通过 .icon svg 统一控制尺寸/描边。
const svg = (body, cls = '', vb = '0 0 24 24') =>
  `<svg class="icon-svg ${cls}" viewBox="${vb}" fill="none" stroke="currentColor" stroke-width="1.8" ` +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;

export const icons = {
  // 导航
  dashboard: (c) => svg('<rect x="3" y="3" width="7.5" height="9" rx="2"/><rect x="13.5" y="3" width="7.5" height="5.5" rx="2"/><rect x="13.5" y="12" width="7.5" height="9" rx="2"/><rect x="3" y="15.5" width="7.5" height="5.5" rx="2"/>', c),
  projects: (c) => svg('<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H10l2 2.5h6.5A2.5 2.5 0 0 1 21 10v7.5A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z"/>', c),
  board: (c) => svg('<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16M15 4v16"/>', c),
  list: (c) => svg('<path d="M8.5 6.5h12M8.5 12h12M8.5 17.5h12"/><circle cx="4" cy="6.5" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="17.5" r="1"/>', c),
  gantt: (c) => svg('<path d="M3 5h9M6 10h9M4 15h7M10 20h9"/>', c),
  calendar: (c) => svg('<rect x="3" y="4.5" width="18" height="16" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>', c),
  milestone: (c) => svg('<path d="M6 3h9l4 4.5-4 4.5H6z" transform="translate(0 4.5)"/>', c),
  search: (c) => svg('<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>', c),
  report: (c) => svg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>', c),
  settings: (c) => svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.6V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.6 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>', c),
  users: (c) => svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M17.5 14.2A6.5 6.5 0 0 1 21.5 20"/>', c),
  // 动作
  plus: (c) => svg('<path d="M12 5v14M5 12h14"/>', c),
  minus: (c) => svg('<path d="M5 12h14"/>', c),
  close: (c) => svg('<path d="M6 6l12 12M18 6 6 18"/>', c),
  chevronDown: (c) => svg('<path d="m6 9 6 6 6-6"/>', c),
  chevronRight: (c) => svg('<path d="m9 6 6 6-6 6"/>', c),
  chevronLeft: (c) => svg('<path d="m15 6-6 6 6 6"/>', c),
  chevronUp: (c) => svg('<path d="m6 15 6-6 6 6"/>', c),
  collapse: (c) => svg('<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M15 4v16"/>', c),
  expand: (c) => svg('<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/>', c),
  check: (c) => svg('<path d="m5 12.5 4.5 4.5L19 7.5"/>', c),
  alert: (c) => svg('<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.5"/>', c),
  warn: (c) => svg('<path d="M10.3 4.2 2.6 18a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4M12 17v.3"/>', c),
  info: (c) => svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.5v.5"/>', c),
  clock: (c) => svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>', c),
  calendarSmall: (c) => svg('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>', c),
  user: (c) => svg('<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>', c),
  logout: (c) => svg('<path d="M15 4.5h3.5A2.5 2.5 0 0 1 21 7v10a2.5 2.5 0 0 1-2.5 2.5H15M10 16.5 5.5 12 10 7.5M5.5 12H16"/>', c),
  tag: (c) => svg('<path d="M20.5 13.5 13.5 20.5a2 2 0 0 1-2.8 0L3 12.8V3.5h9.3l8.2 8.2a1.3 1.3 0 0 1 0 1.8z"/><circle cx="8" cy="8" r="1.3"/>', c),
  message: (c) => svg('<path d="M20.5 12a8.5 8.5 0 0 1-12.4 7.5L3.5 20.5l1-4.1A8.5 8.5 0 1 1 20.5 12z"/>', c),
  paperclip: (c) => svg('<path d="M20 11.5 11.6 20a5 5 0 0 1-7.1-7.1l8.9-8.9a3.4 3.4 0 0 1 4.8 4.8L9.6 17.5a1.8 1.8 0 0 1-2.5-2.5l8-8"/>', c),
  link: (c) => svg('<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3A4.5 4.5 0 0 0 13 4.6l-1.5 1.5M14 10a4.5 4.5 0 0 0-6.4 0l-3 3A4.5 4.5 0 0 0 11 19.4l1.5-1.5"/>', c),
  download: (c) => svg('<path d="M12 4v11M7 10.5l5 5 5-5M4.5 19.5h15"/>', c),
  upload: (c) => svg('<path d="M12 15.5V4.5M7 9.5l5-5 5 5M4.5 19.5h15"/>', c),
  copy: (c) => svg('<rect x="8.5" y="8.5" width="12" height="12" rx="2.5"/><path d="M15.5 8.5V6a2.5 2.5 0 0 0-2.5-2.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5"/>', c),
  trash: (c) => svg('<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5"/>', c),
  edit: (c) => svg('<path d="M4 20h4l11-11-4-4L4 16z"/><path d="m13.5 5.5 4 4"/>', c),
  refresh: (c) => svg('<path d="M20 11a8 8 0 1 0-2.3 6.2M20 4.5V11h-6.5"/>', c),
  filter: (c) => svg('<path d="M4 5.5h16l-6.2 7.4v5.6l-3.6 1.8v-7.4z"/>', c),
  sort: (c) => svg('<path d="M8 5v14M8 5 4.5 8.5M8 5l3.5 3.5M16 19V5M16 19l-3.5-3.5M16 19l3.5-3.5"/>', c),
  external: (c) => svg('<path d="M14 4h6v6M20 4 10.5 13.5M18 14v4.5A2.5 2.5 0 0 1 15.5 21H5.5A2.5 2.5 0 0 1 3 18.5v-10A2.5 2.5 0 0 1 5.5 6H10"/>', c),
  lock: (c) => svg('<rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>', c),
  star: (c) => svg('<path d="m12 3.5 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17.5l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" fill="currentColor" stroke="none"/>', c),
  flag: (c) => svg('<path d="M5 21V4M5 4h11l-1.5 3.5L16 11H5"/>', c),
  inbox: (c) => svg('<path d="M3.5 13.5h4l1.5 3h6l1.5-3h4M4.5 13.5 7 5h10l2.5 8.5V18a2.5 2.5 0 0 1-2.5 2.5H7A2.5 2.5 0 0 1 4.5 18z"/>', c),
  folder: (c) => svg('<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H10l2 2.5h6.5A2.5 2.5 0 0 1 21 10v7.5A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z"/>', c),
  key: (c) => svg('<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M16.5 6.5l2.5 2.5M14 9l2.5 2.5"/>', c),
  database: (c) => svg('<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>', c),
  shield: (c) => svg('<path d="M12 3 4.5 6v6c0 4.4 3.2 7.6 7.5 9 4.3-1.4 7.5-4.6 7.5-9V6z"/>', c),
  archive: (c) => svg('<rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v9.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V9M10 13h4"/>', c),
  arrowRight: (c) => svg('<path d="M4 12h16M14 6l6 6-6 6"/>', c),
  menu: (c) => svg('<path d="M4 7h16M4 12h16M4 17h16"/>', c),
  grip: (c) => svg('<circle cx="9" cy="6" r="1.2"/><circle cx="15" cy="6" r="1.2"/><circle cx="9" cy="12" r="1.2"/><circle cx="15" cy="12" r="1.2"/><circle cx="9" cy="18" r="1.2"/><circle cx="15" cy="18" r="1.2"/>', c),
  eye: (c) => svg('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>', c),
  keyboard: (c) => svg('<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M8 14h8"/>', c),
  sun: (c) => svg('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>', c),
};

/** 内联 SVG 的 data URI 版本（用于 <link rel=icon>，仍为本地内容）。 */
export const faviconDataUri =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#0071e3"/>' +
      '<path d="M7 8h10M7 12h6M7 16h8" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>',
  );
