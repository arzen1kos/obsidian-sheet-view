'use strict';
/*
 * Sheet Views - an Excel-like sheet for Obsidian.
 * Plain JavaScript, no build step. Sheets are stored as JSON in ".osheet" files.
 */
const obsidian = require('obsidian');
const { Plugin, TextFileView, Modal, Menu, Notice, FuzzySuggestModal, PluginSettingTab, Setting, TFile, openExternal, setIcon } = obsidian;

const VIEW_TYPE = 'osheet-view';
const EXT = 'osheet';
const SINGLETON_SHEET_PATH = 'Job Application Tracker.osheet';

const TYPES = [
  ['text', 'Text', 'Aa'],
  ['link', 'Obsidian link', '↗'],
  ['url', 'URL', '↗'],
  ['money', 'Money range (NZD)', '$'],
  ['list', 'List (multiple)', '≡'],
  ['select', 'List (single)', '▾'],
  ['date', 'Date', '◷'],
];
const TYPE_LABEL = Object.fromEntries(TYPES.map((t) => [t[0], t[1]]));
const TYPE_ICON = Object.fromEntries(TYPES.map((t) => [t[0], t[2]]));
const VIEWS = [['table', 'Table'], ['gallery', 'Gallery'], ['kanban', 'Kanban'], ['list', 'List'], ['calendar', 'Calendar'], ['metrics', 'Metrics']];
const VIEW_ICON = { table: 'table', gallery: 'image', kanban: 'columns', list: 'list', calendar: 'calendar', metrics: 'bar-chart-3' };
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100, 250];
const DEFAULT_PAGE_SIZE = 25;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DEFAULT_CATEGORIES = ['AI', 'Developer', 'QA', 'Helpdesk', 'IoT', 'Cybersecurity', 'General IT', 'Others', 'Retail', 'Project Manager'];
const DEFAULT_STATUSES = ['ToDo', 'In Progress', 'Applied', 'Screening', 'Interviewing', 'Offer', 'Accepted', 'Rejected', 'Withdrawn', 'Ghosted', 'Blocked'];
const INTERVIEW_TYPES = [
  'Recruiter Screen', 'Hiring Manager', 'Behavioral (Online)', 'Behavioral (Onsite/Panel)',
  'Technical Screen', 'Coding Challenge', 'Executive/Final', 'Other',
];
const DEFAULT_PRIORITIES = ['High (Early Career)','High (Closing Soon)','High', 'Medium', 'Medium (Non-Urgent)', 'Low'];
const DEFAULT_GAPS = ['Citizenship', "Driver's License", 'Experience', 'Junior', 'Location', 'Special Projects', 'Special Tools', 'Advanced AI', 'Late'];
const DEFAULT_LOCATIONS = ['Christchurch', 'Auckland', 'Otago', 'Wellington', 'North Island', 'South Island', 'Australia', 'International'];
const DEFAULT_JOB_TYPES = ['Full Time', 'Part Time', 'Contract/Temp', 'Casual/Vacation', 'Internship', 'Expression of Interest'];
const DEFAULT_MODES = ['On site', 'Hybrid', 'Remote'];
const STATUS_COLORS = {
  ToDo: '#94a3b8', InProgress: '#3b82f6', Applied: '#3b82f6', Screening: '#06b6d4', Interviewing: '#8b5cf6',
  Offer: '#f59e0b', Accepted: '#10b981', Rejected: '#ef4444', Withdrawn: '#64748b', Ghosted: '#ea580c',
};
const COLOR_PALETTE = ['#3b82f6', '#8b5cf6', '#ec4899', '#06b6d4', '#10b981', '#f59e0b', '#6366f1', '#14b8a6'];
const safeColor = (value) => /^#[0-9a-f]{6}$/i.test(String(value || '')) ? value : '';
const optionColor = (col, value) => {
  const colors = col && col.optionColors;
  const legacyStatusColors = colors && Object.keys(colors).length > 0 &&
    Object.keys(colors).every((key) => safeColor(colors[key]) === STATUS_COLORS[key]);
  const customColor = !legacyStatusColors && safeColor(colors && colors[value]);
  if (customColor) return customColor;
  const key = String(col && (col.id || col.name) || 'List');
  const hash = Math.abs(key.split('').reduce((total, char) => total + char.charCodeAt(0), 0));
  return COLOR_PALETTE[hash % COLOR_PALETTE.length];
};
const websiteUrl = (value) => {
  const text = String(value == null ? '' : value).trim();
  if (!text) return '';
  const candidate = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(candidate);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
};
function parseMoneyText(value) {
  const text = String(value == null ? '' : value).trim();
  if (!text) return null;
  const currency = '(?:NZD\\s*)?(?:NZ\\$|\\$)?\\s*';
  const amount = '(\\d[\\d,]*(?:\\.\\d+)?)';
  const upTo = text.match(new RegExp(`^up to\\s+${currency}${amount}(?:\\s+(.*))?$`, 'i'));
  if (upTo) {
    const max = Number(upTo[1].replace(/,/g, ''));
    return Number.isFinite(max) ? { min: null, max, note: String(upTo[2] || '').trim() } : null;
  }
  const range = text.match(new RegExp(`^${currency}${amount}\\s*(?:[-–]\\s*${currency}${amount})?\\s*(.*)$`, 'i'));
  if (!range) return null;
  const min = Number(range[1].replace(/,/g, ''));
  const max = range[2] == null ? min : Number(range[2].replace(/,/g, ''));
  let note = String(range[3] || '').trim();
  if (range[2] == null && note === '+') return { min, max: null, note: '' };
  if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) return null;
  return { min, max, note };
}
const moneyBounds = (value) => {
  const range = value && typeof value === 'object' ? value : parseMoneyText(value) || { min: value, max: value };
  const amount = (part) => part == null || String(part).trim() === '' ? null : Number(part);
  const min = amount(range.min), max = amount(range.max);
  return {
    min: min != null && Number.isFinite(min) ? min : null,
    max: max != null && Number.isFinite(max) ? max : null,
    note: typeof range.note === 'string' ? range.note.trim() : '',
  };
};
const moneyIsEmpty = (value) => {
  const { min, max, note } = moneyBounds(value);
  return min == null && max == null && !note;
};
const moneySortValue = (value) => {
  const { min, max } = moneyBounds(value);
  return min == null ? max : min;
};
const formatMoney = (value) => new Intl.NumberFormat('en-NZ', {
  style: 'currency',
  currency: 'NZD',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
}).format(value);
const moneyText = (value) => {
  const { min, max, note } = moneyBounds(value);
  let amount = '';
  if (min == null && max != null) amount = `Up to ${formatMoney(max)}`;
  else if (min != null && max == null) amount = `${formatMoney(min)}+`;
  else if (min != null && max != null) amount = `${formatMoney(min)} - ${formatMoney(max)}`;
  return [amount, note].filter(Boolean).join(' ');
};

/* ------------------------------------------------------------------ helpers */

const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
const isWebsiteColumn = (col) => col && col.type === 'url' && col.name.trim().toLowerCase() === 'website';
function paginateRows(rows, page, pageSize) {
  const size = PAGE_SIZE_OPTIONS.includes(Number(pageSize)) ? Number(pageSize) : DEFAULT_PAGE_SIZE;
  const pageCount = Math.max(1, Math.ceil(rows.length / size));
  const currentPage = Math.max(0, Math.min(pageCount - 1, Math.floor(Number(page) || 0)));
  const startIndex = currentPage * size;
  return {
    rows: rows.slice(startIndex, startIndex + size),
    page: currentPage,
    pageSize: size,
    pageCount,
    startIndex,
    endIndex: Math.min(startIndex + size, rows.length),
    total: rows.length,
  };
}
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const isEmpty = (v) => v == null || v === '' || (Array.isArray(v) && v.length === 0);
const asList = (v) => (Array.isArray(v) ? v : isEmpty(v) ? [] : [String(v)]);
// const linkLabel = (p) => String(p).split('/').pop().replace(/\.md$/i, '');
const LINK_DISPLAY_MARKER = '|@display:';
const parseDisplaySuffix = (value) => {
  const marker = value.lastIndexOf(LINK_DISPLAY_MARKER);
  if (marker < 0) return { base: value, displayLabel: '' };
  const encoded = value.slice(marker + LINK_DISPLAY_MARKER.length);
  let displayLabel = encoded;
  try { displayLabel = decodeURIComponent(encoded); } catch (_) { /* keep legacy text intact */ }
  return { base: value.slice(0, marker), displayLabel };
};
const splitLink = (v) => {
  const s = String(v), h = s.indexOf('#');
  if (h < 0) {
    const parsed = parseDisplaySuffix(s);
    return { path: parsed.base, nodeId: null, label: '', displayLabel: parsed.displayLabel };
  }
  const rest = s.slice(h + 1), bar = rest.indexOf('|');
  const parsed = parseDisplaySuffix(bar < 0 ? '' : rest.slice(bar + 1));
  return {
    path: s.slice(0, h),
    nodeId: bar < 0 ? rest : rest.slice(0, bar),
    label: parsed.base,
    displayLabel: parsed.displayLabel,
  };
};
const makeLink = (path, nodeId, label, displayLabel) => {
  const nodeLabel = String(label || '').replace(/\s+/g, ' ').slice(0, 60);
  const base = nodeId ? `${path}#${nodeId}${nodeLabel || displayLabel ? `|${nodeLabel}` : ''}` : path;
  const display = String(displayLabel || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return display ? `${base}${LINK_DISPLAY_MARKER}${encodeURIComponent(display)}` : base;
};
const linkLabel = (v) => {
  const l = splitLink(v);
  if (l.displayLabel) return l.displayLabel;
  const base = l.path.split('/').pop().replace(/\.(md|canvas)$/i, '');
  return l.nodeId ? `${base} › ${l.label || l.nodeId}` : base;
};
const on = (el, ev, fn) => { el.addEventListener(ev, fn); return el; };

function parseDate(s) {
  s = String(s == null ? '' : s).trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const t = Date.parse(s);
  return Number.isNaN(t) ? '' : ymd(new Date(t));
}

function interviewDateTimeLabel(value, includeDate) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return includeDate
    ? date.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

function buildCsvImportData(records, hasHeader) {
  const nonBlank = records.filter((row) => row.some((value) => value !== ''));
  if (!nonBlank.length) throw new Error('CSV file is empty.');

  const rawHeaders = hasHeader ? nonBlank.shift() : [];
  const width = nonBlank.reduce((max, row) => Math.max(max, row.length), rawHeaders.length);
  const headers = [], used = new Set();
  for (let i = 0; i < width; i++) {
    const base = String(rawHeaders[i] || '').trim() || `Column ${i + 1}`;
    let name = base, suffix = 2;
    while (used.has(name.toLowerCase())) name = `${base} (${suffix++})`;
    used.add(name.toLowerCase());
    headers.push(name);
  }
  return {
    headers,
    rows: nonBlank.map((row) => headers.map((_, index) => row[index] || '')),
    hasHeader,
    rawRecords: records,
  };
}

function parseCsvText(text, hasHeader) {
  const source = String(text || '').replace(/^\uFEFF/, '');
  const records = [];
  let record = [], field = '', quoted = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && !field) quoted = true;
    else if (ch === ',') { record.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i++;
      record.push(field);
      records.push(record);
      record = [];
      field = '';
    } else field += ch;
  }
  if (quoted) throw new Error('CSV contains an unclosed quoted field.');
  if (field || record.length) {
    record.push(field);
    records.push(record);
  }
  return buildCsvImportData(records, hasHeader !== false);
}

function encodeCsvList(values) {
  return asList(values).map((value) => String(value).replace(/\\/g, '\\\\').replace(/;/g, '\\;')).join('; ');
}

function decodeCsvList(value) {
  const items = [];
  let item = '';
  const text = String(value || '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\' && ['\\', ';'].includes(text[i + 1])) item += text[++i];
    else if (ch === ';') { if (item.trim()) items.push(item.trim()); item = ''; }
    else item += ch;
  }
  if (item.trim()) items.push(item.trim());
  return items;
}

function csvCellText(col, value) {
  if (isEmpty(value)) return '';
  if (col.type === 'list') return encodeCsvList(value);
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function serializeCsv(sheet) {
  const escape = (value) => {
    const text = String(value == null ? '' : value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lines = [sheet.columns.map((col) => escape(col.name)).join(',')];
  sheet.rows.forEach((row) => {
    lines.push(sheet.columns.map((col) => escape(csvCellText(col, row.cells[col.id]))).join(','));
  });
  return lines.join('\r\n');
}

function csvDateValue(value) {
  const text = String(value == null ? '' : value).trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/);
  if (match && text.includes('T') && !Number.isFinite(Date.parse(text))) return '';
  if (match) {
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    return date.getUTCFullYear() === Number(match[1]) &&
      date.getUTCMonth() === Number(match[2]) - 1 &&
      date.getUTCDate() === Number(match[3]) ? text : '';
  }
  return parseDate(text);
}

function inferCsvType(name, values) {
  const nonEmpty = values.filter((value) => String(value).trim() !== '');
  if (!nonEmpty.length) return 'text';
  const label = String(name).trim().toLowerCase();
  const isoDates = nonEmpty.every((value) =>
    /^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(String(value).trim()) && !!csvDateValue(value));
  if (isoDates || (/\bdate\b/.test(label) && nonEmpty.every((value) => !!csvDateValue(value)))) return 'date';
  if (/\b(salary|compensation|pay|wage)\b/.test(label) && nonEmpty.every((value) => !!parseMoneyText(value))) return 'money';
  if (['url', 'website', 'web address'].includes(label) ||
      nonEmpty.every((value) => /^https?:\/\//i.test(String(value).trim()) && !!websiteUrl(value))) return 'url';
  if (nonEmpty.some((value) => decodeCsvList(value).length > 1)) return 'list';
  return 'text';
}

function convertCsvValue(raw, col) {
  if (raw === '') return { empty: true };
  if (col.type === 'list') return { value: decodeCsvList(raw), conversion: 'List (multiple)' };
  if (col.type === 'date') {
    const date = csvDateValue(raw);
    return date
      ? { value: date, conversion: 'Date' }
      : { value: raw, warning: `“${col.name}” value “${raw}” is not a valid date; kept unchanged.` };
  }
  if (col.type === 'url' && !websiteUrl(raw)) {
    return { value: raw, warning: `“${col.name}” value “${raw}” is not a valid URL; kept unchanged.` };
  }
  if (col.type === 'money') {
    let value = null;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' &&
          (parsed.min == null || Number.isFinite(Number(parsed.min))) &&
          (parsed.max == null || Number.isFinite(Number(parsed.max))) &&
          (parsed.note == null || typeof parsed.note === 'string')) {
        value = { min: parsed.min == null ? null : Number(parsed.min), max: parsed.max == null ? null : Number(parsed.max), note: parsed.note || '' };
      }
    } catch (_) { /* try the existing money text conversion below */ }
    if (!value) {
      const converted = Logic.convert(raw, 'text', 'money');
      if (converted && typeof converted === 'object') value = converted;
    }
    return value
      ? { value, conversion: 'Money range' }
      : { value: raw, warning: `“${col.name}” value “${raw}” could not be converted to a money range; kept unchanged.` };
  }
  return { value: raw };
}

function validateCsvMappings(parsed, targetSheet, mappings) {
  const existing = targetSheet ? targetSheet.columns : [];
  const destinations = new Set();
  let included = 0;
  for (let index = 0; index < parsed.headers.length; index++) {
    const mapping = mappings && mappings[index] || { mode: 'auto' };
    if (mapping.mode === 'exclude') continue;
    included++;
    let destination;
    if (mapping.mode === 'existing') {
      const column = existing.find((item) => item.id === mapping.columnId);
      if (!column) return `The selected existing column for “${parsed.headers[index]}” is unavailable.`;
      destination = `existing:${column.id}`;
    } else if (mapping.mode === 'new') {
      const name = String(mapping.name || parsed.headers[index]).trim();
      if (!name) return `Enter a name for the new “${parsed.headers[index]}” column.`;
      if (existing.some((item) => item.name.trim().toLowerCase() === name.toLowerCase())) {
        return `“${name}” already exists. Map the source to that existing column or choose a different name.`;
      }
      destination = `new:${name.toLowerCase()}`;
    } else {
      const column = existing.find((item) => item.name.trim().toLowerCase() === parsed.headers[index].toLowerCase());
      destination = column ? `existing:${column.id}` : `new:${parsed.headers[index].trim().toLowerCase()}`;
    }
    if (destinations.has(destination)) return 'Each source column must map to a different destination.';
    destinations.add(destination);
  }
  return included ? '' : 'Choose at least one source column to import.';
}

function prepareCsvImport(parsed, targetSheet, mappings) {
  const existing = targetSheet ? targetSheet.columns : [];
  const mappingError = validateCsvMappings(parsed, targetSheet, mappings);
  if (mappingError) throw new Error(mappingError);
  const mappedColumns = parsed.headers.map((name, index) => {
    const mapping = mappings && mappings[index] || { mode: 'auto' };
    const values = parsed.rows.map((row) => row[index] || '');
    if (mapping.mode === 'exclude') return { sourceIndex: index, excluded: true };
    const match = mapping.mode === 'existing'
      ? existing.find((col) => col.id === mapping.columnId)
      : mapping.mode === 'auto'
        ? existing.find((col) => col.name.trim().toLowerCase() === name.toLowerCase())
        : null;
    const column = match || {
      id: uid(),
      name: mapping.mode === 'new' ? String(mapping.name || name).trim() : name,
      type: inferCsvType(name, values),
    };
    if (!match && column.type === 'list') column.options = [];
    return { sourceIndex: index, column, isNew: !match };
  });
  const warnings = [], conversions = {};
  let warningCount = 0;
  const rows = parsed.rows.map((values, rowIndex) => {
    const cells = {};
    mappedColumns.filter((item) => !item.excluded).forEach(({ sourceIndex, column }) => {
      const raw = values[sourceIndex] || '';
      if (raw === '') return;
      const result = convertCsvValue(raw, column);
      if (result.conversion) conversions[result.conversion] = (conversions[result.conversion] || 0) + 1;
      if (result.warning) {
        warningCount++;
        if (warnings.length < 5) warnings.push(`Row ${rowIndex + (parsed.hasHeader === false ? 1 : 2)}: ${result.warning}`);
      }
      if (!result.empty) cells[column.id] = result.value;
    });
    return { id: uid(), cells };
  });
  return {
    columns: mappedColumns.filter((item) => !item.excluded && (!targetSheet || item.isNew)).map((item) => item.column),
    rows,
    mappedColumnCount: mappedColumns.filter((item) => !item.excluded).length,
    conversions,
    warnings,
    warningCount,
  };
}

function defaultColumns() {
  return [
    { id: uid(), name: 'Category', type: 'select', options: DEFAULT_CATEGORIES.slice() },
    { id: uid(), name: 'Date Applied', type: 'date' },
    { id: uid(), name: 'Status', type: 'select', options: DEFAULT_STATUSES.slice(), optionColors: Object.assign({}, STATUS_COLORS) },
    { id: uid(), name: 'Priority', type: 'select', options: DEFAULT_PRIORITIES.slice() },
    { id: uid(), name: 'Gaps', type: 'list', options: DEFAULT_GAPS.slice() },
    { id: uid(), name: 'Date Posted', type: 'date' },
    { id: uid(), name: 'Website', type: 'url' },
    { id: uid(), name: 'Role', type: 'text' },
    { id: uid(), name: 'Company', type: 'text' },
    { id: uid(), name: 'Address', type: 'text' },
    { id: uid(), name: 'Location', type: 'select', options: DEFAULT_LOCATIONS.slice() },
    { id: uid(), name: 'Job Type', type: 'select', options: DEFAULT_JOB_TYPES.slice() },
    { id: uid(), name: 'Mode', type: 'select', options: DEFAULT_MODES.slice() },
    { id: uid(), name: 'Salary', type: 'money' },
    { id: uid(), name: 'Contacts', type: 'text' },
    { id: uid(), name: 'Tech Stack', type: 'list', options: [] },
    { id: uid(), name: 'Note', type: 'link' },
  ];
}

function blankSheet() {
  const columns = defaultColumns();
  const role = columns.find((col) => col.name === 'Role');
  const status = columns.find((col) => col.name === 'Status');
  const dateApplied = columns.find((col) => col.name === 'Date Applied');
  return {
    version: 1,
    defaultColumnsVersion: 1,
    columns,
    rows: [{ id: uid(), cells: { [role.id]: 'Example row', [status.id]: 'Applied' } }],
    view: { type: 'table', filters: [], sort: null, sortStale: false, kanbanCol: status.id, calendarCol: dateApplied.id, config: {} },
  };
}

/* -------------------------------------------------------------------- logic */

const Logic = {
  uid,
  parseDate,
  blank: blankSheet,

  parse(text) {
    if (!text || !text.trim()) return blankSheet();
    return Logic.normalize(JSON.parse(text));
  },

  normalize(d) {
    if (!d || typeof d !== 'object') throw new Error('Not a sheet file');
    d.version = 1;
    if (!Array.isArray(d.columns)) d.columns = [];
    if (!Array.isArray(d.rows)) d.rows = [];
    d.columns.forEach((c) => {
      c.id = c.id || uid();
      c.name = c.name || 'Column';
      if (!TYPE_LABEL[c.type]) c.type = 'text';
      if (c.width != null) {
        const width = Number(c.width);
        if (Number.isFinite(width)) c.width = Math.max(80, Math.min(1200, width));
        else delete c.width;
      } else {
        delete c.width;
      }
      if ((c.type === 'list' || c.type === 'select') && !Array.isArray(c.options)) c.options = [];
      if (c.type === 'select') {
        if (c.name.toLowerCase() === 'status' && !c.options.length) c.options = DEFAULT_STATUSES.slice();
        if (!c.optionColors || typeof c.optionColors !== 'object') c.optionColors = {};
        Object.keys(c.optionColors).forEach((key) => { if (!safeColor(c.optionColors[key])) delete c.optionColors[key]; });
      } else {
        delete c.optionColors;
      }
    });
    d.rows.forEach((r) => {
      r.id = r.id || uid();
      if (!r.cells || typeof r.cells !== 'object') r.cells = {};
      if (r.interviews != null) {
        if (!Array.isArray(r.interviews)) r.interviews = [];
        r.interviews = r.interviews.filter((interview) => interview && typeof interview === 'object' && !Array.isArray(interview));
        r.interviews.forEach((interview) => {
          if (typeof interview.id !== 'string' || !interview.id) interview.id = uid();
          if (typeof interview.type !== 'string') interview.type = 'Other';
          if (typeof interview.displayName !== 'string') interview.displayName = '';
          if (typeof interview.dateTime !== 'string') interview.dateTime = '';
          if (typeof interview.interviewers !== 'string') interview.interviewers = '';
          if (typeof interview.prepNotes !== 'string') interview.prepNotes = '';
        });
      }
    });
    d.view = Object.assign({ type: 'table', filters: [], sort: null, sortStale: false, kanbanCol: null, calendarCol: null, galleryCol: null, config: {} }, d.view || {});
    const pageSize = Number(d.view.pageSize);
    d.view.pageSize = PAGE_SIZE_OPTIONS.includes(pageSize) ? pageSize : DEFAULT_PAGE_SIZE;
    if (!VIEWS.some((v) => v[0] === d.view.type)) d.view.type = 'table';
    if (!Array.isArray(d.view.filters)) d.view.filters = [];
    d.view.filters = d.view.filters.filter((f) => d.columns.some((c) => c.id === f.colId));
    d.view.filters.forEach((f) => {
      const col = d.columns.find((c) => c.id === f.colId);
      const ops = Logic.opsFor(col.type);
      if (!ops.some((o) => o[0] === f.op)) { f.op = ops[0][0]; f.value = ''; }
    });
    if (d.view.sort && !d.columns.some((c) => c.id === d.view.sort.colId)) d.view.sort = null;
    if (!d.view.sort || typeof d.view.sortStale !== 'boolean') d.view.sortStale = false;
    if (!d.view.config || typeof d.view.config !== 'object' || Array.isArray(d.view.config)) d.view.config = {};
    Object.keys(d.view.config).forEach((viewName) => {
      const config = d.view.config[viewName];
      if (!config || typeof config !== 'object' || Array.isArray(config)) {
        delete d.view.config[viewName];
        return;
      }
      if (viewName === 'website') {
        if (config.displayColumnId != null && !d.columns.some((col) => col.id === config.displayColumnId)) config.displayColumnId = null;
        if (typeof config.roleCompanyLabel !== 'boolean') config.roleCompanyLabel = true;
        return;
      }
      ['visibleFields', 'fieldOrder', 'datePriority'].forEach((key) => {
        if (!Array.isArray(config[key])) return;
        const valid = config[key].filter((id) => d.columns.some((col) => col.id === id) &&
          (key !== 'datePriority' || d.columns.some((col) => col.id === id && col.type === 'date')));
        config[key] = [...new Set(valid)];
      });
      if (config.titleField != null && !d.columns.some((col) => col.id === config.titleField)) config.titleField = null;
      if (typeof config.titleTemplate !== 'string') config.titleTemplate = '';
      if (viewName === 'metrics') {
        ['statusColumnId', 'contactsColumnId', 'interviewColumnId', 'sourceColumnId'].forEach((key) => {
          if (config[key] != null && !d.columns.some((col) => col.id === config[key])) config[key] = null;
        });
      }
    });
    if (!d.columns.some((c) => c.id === d.view.galleryCol)) {
      const company = d.columns.find((c) => c.name.toLowerCase() === 'company');
      d.view.galleryCol = company ? company.id : null;
    }
    return d;
  },

  ensureDefaultColumns(sheet) {
    if (sheet.defaultColumnsVersion >= 1) return false;
    const existing = sheet.columns.slice();
    const existingByName = new Map();
    existing.forEach((col) => {
      const key = col.name.trim().toLowerCase();
      if (!existingByName.has(key)) existingByName.set(key, col);
    });
    let changed = false;
    const requested = defaultColumns().map((template) => {
      const col = existingByName.get(template.name.toLowerCase());
      if (!col) return template;
      if (template.name === 'Status' && col.type === 'select') {
        const options = col.options || [];
        const merged = DEFAULT_STATUSES.concat(options.filter((option) => !DEFAULT_STATUSES.includes(option)));
        if (merged.length !== options.length || merged.some((option, index) => option !== options[index])) {
          col.options = merged;
          changed = true;
        }
      }
      return col;
    });
    const requestedSet = new Set(requested.filter((col) => existing.includes(col)));
    const columns = requested.concat(existing.filter((col) => !requestedSet.has(col)));
    if (columns.length !== existing.length || columns.some((col, index) => col !== existing[index])) changed = true;
    sheet.columns = columns;
    const status = requested.find((col) => col.name === 'Status');
    const dateApplied = requested.find((col) => col.name === 'Date Applied');
    if (!sheet.view.kanbanCol || !columns.some((col) => col.id === sheet.view.kanbanCol)) {
      sheet.view.kanbanCol = status.id;
      changed = true;
    }
    if (!sheet.view.calendarCol || !columns.some((col) => col.id === sheet.view.calendarCol)) {
      sheet.view.calendarCol = dateApplied.id;
      changed = true;
    }
    sheet.defaultColumnsVersion = 1;
    changed = true;
    return changed;
  },

  cellText(col, v) {
    if (isEmpty(v)) return '';
    if (col.type === 'list') return asList(v).join(', ');
    if (col.type === 'link') return linkLabel(v);
    if (col.type === 'money') return moneyText(v);
    return String(v);
  },

  opsFor(type) {
    const E = [['empty', 'Is empty'], ['not_empty', 'Is not empty']];
    switch (type) {
      case 'list': return [['has', 'Has'], ['not_has', 'Does not have'], ...E];
      case 'select': return [['is', 'Is'], ['is_not', 'Is not'], ...E];
      case 'date': return [['on', 'Is on'], ['before', 'Is before'], ['after', 'Is after'], ...E];
      default: return [['contains', 'Contains'], ['not_contains', 'Does not contain'], ['equals', 'Equals'], ...E];
    }
  },

  matches(row, col, f) {
    const v = row.cells[col.id];
    const empty = col.type === 'money' ? moneyIsEmpty(v) : isEmpty(v);
    if (f.op === 'empty') return empty;
    if (f.op === 'not_empty') return !empty;
    const q = String(f.value == null ? '' : f.value).trim().toLowerCase();
    if (!q) return true; // incomplete filter: ignore
    const items = asList(v).map((x) => String(x).toLowerCase());
    const text = Logic.cellText(col, v).toLowerCase();
    switch (f.op) {
      case 'contains': return text.includes(q) || (col.type === 'link' && String(v || '').toLowerCase().includes(q));
      case 'not_contains': return !text.includes(q);
      case 'equals': return text === q;
      case 'has': case 'is': return items.includes(q);
      case 'not_has': case 'is_not': return !items.includes(q);
      case 'on': return !empty && String(v) === String(f.value);
      case 'before': return !empty && String(v) < String(f.value);
      case 'after': return !empty && String(v) > String(f.value);
      default: return true;
    }
  },

  sortRows(rows, cols, sort) {
    if (!sort) return rows.slice();
    const col = cols.find((c) => c.id === sort.colId);
    if (!col) return rows.slice();
    const dir = sort.dir === 'desc' ? -1 : 1;
    return rows
      .map((r, i) => [r, i])
      .sort((a, b) => {
        const va = a[0].cells[col.id], vb = b[0].cells[col.id];
        const ea = col.type === 'money' ? moneySortValue(va) == null : isEmpty(va);
        const eb = col.type === 'money' ? moneySortValue(vb) == null : isEmpty(vb);
        if (ea && eb) return a[1] - b[1];
        if (ea) return 1; // empty values always last
        if (eb) return -1;
        const ta = Logic.cellText(col, va), tb = Logic.cellText(col, vb);
        const c = col.type === 'date'
          ? (ta < tb ? -1 : ta > tb ? 1 : 0)
          : col.type === 'money'
            ? moneySortValue(va) - moneySortValue(vb)
            : ta.localeCompare(tb, undefined, { numeric: true, sensitivity: 'base' });
        return c * dir || a[1] - b[1];
      })
      .map((x) => x[0]);
  },

  visibleRows(sheet) {
    const { columns, rows, view } = sheet;
    const out = rows.filter((r) => view.filters.every((f) => {
      const c = columns.find((x) => x.id === f.colId);
      return c ? Logic.matches(r, c, f) : true;
    }));
    return view.sort && !view.sortStale ? Logic.sortRows(out, columns, view.sort) : out;
  },

  convert(v, from, to, resolve) {
    if (isEmpty(v)) return to === 'list' ? [] : '';
    if (from === to) return v;
    const asText = from === 'link' ? linkLabel(v) : from === 'money' ? moneyText(v) : Array.isArray(v) ? v.join(', ') : String(v);
    switch (to) {
      case 'list': return Array.isArray(v) ? v : asText.split(',').map((s) => s.trim()).filter(Boolean);
      case 'select': return Array.isArray(v) ? String(v[0] || '') : asText;
      case 'date': return parseDate(asText);
      case 'money': {
        return parseMoneyText(asText) || '';
      }
      case 'url': return websiteUrl(asText) || asText;
      case 'link': {
        const hit = resolve ? resolve(asText) : null;
        return hit || asText;
      }
      default: return asText;
    }
  },

  remapLinks(sheet, fn) {
    let changed = false;
    sheet.columns.filter((c) => c.type === 'link').forEach((c) => {
      sheet.rows.forEach((r) => {
        const v = r.cells[c.id];
        if (typeof v === 'string' && v) {
          const { path } = splitLink(v);
          const np = fn(path);
          if (np !== path) { r.cells[c.id] = np + v.slice(path.length); changed = true; }
        }
      });
    });
    return changed;
  },
};

function defaultViewConfig(sheet, viewName) {
  const fieldOrder = sheet.columns.map((col) => col.id);
  if (viewName === 'gallery') {
    const title = sheet.columns.find((col) => col.name.toLowerCase() === 'role') ||
      sheet.columns.find((col) => col.id === sheet.view.galleryCol) || sheet.columns[0];
    return { titleField: title ? title.id : null, visibleFields: fieldOrder.slice(), fieldOrder };
  }
  if (viewName === 'kanban') {
    const group = sheet.columns.find((col) => col.id === sheet.view.kanbanCol && col.type === 'select') ||
      sheet.columns.find((col) => col.type === 'select');
    return { visibleFields: fieldOrder.filter((id) => !group || id !== group.id), fieldOrder };
  }
  if (viewName === 'list') return { visibleFields: fieldOrder.slice(), fieldOrder };
  const dates = sheet.columns.filter((col) => col.type === 'date').map((col) => col.id);
  const primaryDate = dates.indexOf(sheet.view.calendarCol);
  if (primaryDate > 0) dates.unshift(dates.splice(primaryDate, 1)[0]);
  return { titleTemplate: '', visibleFields: [], fieldOrder, datePriority: dates };
}

function metricsColumn(sheet, key) {
  const config = sheet.view.config && sheet.view.config.metrics;
  const mappedId = config && config[key];
  const mapped = mappedId && sheet.columns.find((col) => col.id === mappedId);
  if (mapped) return mapped;
  const name = (col) => col.name.trim().toLowerCase();
  if (key === 'statusColumnId') {
    const named = sheet.columns.find((col) => name(col) === 'status');
    if (named) return named;
    const statusLike = sheet.columns.map((col) => ({
      col,
      score: (col.options || []).filter((value) => !['none', 'other'].includes(metricStatusKind(value))).length,
    })).filter((item) => item.score > 0).sort((a, b) => b.score - a.score);
    return statusLike.length ? statusLike[0].col : null;
  }
  if (key === 'contactsColumnId') {
    return sheet.columns.find((col) => /\bcontacts?\b/.test(name(col))) || null;
  }
  if (key === 'interviewColumnId') {
    return sheet.columns.find((col) => /\binterview\b/.test(name(col)) &&
      /\b(completed|status|outcome)\b/.test(name(col)) && !/\b(date|notes?|prep|panel|interviewers?)\b/.test(name(col))) || null;
  }
  if (key === 'sourceColumnId') return sheet.columns.find((col) => name(col) === 'source') || null;
  return null;
}

function metricStatusKind(value) {
  const status = String(value == null ? '' : value).toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!status) return 'none';
  if (/\baccepted\b/.test(status)) return 'accepted';
  if (/\b(rejected|declined)\b/.test(status)) return 'rejected';
  if (/\b(withdrawn|withdrew)\b/.test(status)) return 'withdrawn';
  if (/\bghosted\b/.test(status)) return 'ghosted';
  if (/\bblocked\b/.test(status)) return 'blocked';
  if (/\boffers?\b/.test(status)) return 'offer';
  if (/\b(interview|interviewing|interviewed)\b/.test(status)) return 'interviewing';
  if (/\b(screen|screening)\b/.test(status)) return 'screening';
  if (/\b(applied|submitted)\b/.test(status)) return 'applied';
  if (/\bin progress\b/.test(status)) return 'inProgress';
  if (/\btodo\b/.test(status)) return 'todo';
  return 'other';
}

function configuredFieldColumns(sheet, viewName) {
  const config = sheet.view.config && sheet.view.config[viewName];
  const defaults = defaultViewConfig(sheet, viewName);
  const allIds = sheet.columns.map((col) => col.id);
  const savedOrder = config && Array.isArray(config.fieldOrder) ? config.fieldOrder : defaults.fieldOrder;
  const known = new Set(savedOrder);
  const order = [...new Set(savedOrder.filter((id) => allIds.includes(id))), ...allIds.filter((id) => !known.has(id))];
  const visible = new Set(config && Array.isArray(config.visibleFields) ? config.visibleFields : defaults.visibleFields);
  return order
    .filter((id) => visible.has(id) || !known.has(id))
    .map((id) => sheet.columns.find((col) => col.id === id))
    .filter(Boolean);
}

function configuredDatePriority(sheet) {
  const config = sheet.view.config && sheet.view.config.calendar;
  const defaults = defaultViewConfig(sheet, 'calendar');
  const preferred = config && Array.isArray(config.datePriority) ? config.datePriority : defaults.datePriority;
  const dateIds = sheet.columns.filter((col) => col.type === 'date').map((col) => col.id);
  const valid = preferred.filter((id) => dateIds.includes(id));
  return [...new Set([...valid, ...dateIds.filter((id) => !valid.includes(id))])]
    .map((id) => sheet.columns.find((col) => col.id === id));
}

/* ------------------------------------------------------------------- modals */

class PromptModal extends Modal {
  constructor(app, titleText, initial, onSubmit) {
    super(app);
    this.titleText = titleText; this.initial = initial || ''; this.onSubmit = onSubmit;
  }
  onOpen() {
    this.titleEl.setText(this.titleText);
    const inp = this.contentEl.createEl('input', { type: 'text', cls: 'osheet-prompt-input', value: this.initial });
    const submit = () => { const v = inp.value; this.close(); this.onSubmit(v); };
    on(inp, 'keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    const foot = this.contentEl.createDiv('osheet-modal-foot');
    on(foot.createEl('button', { text: 'Cancel' }), 'click', () => this.close());
    on(foot.createEl('button', { text: 'Save', cls: 'mod-cta' }), 'click', submit);
    inp.focus();
    if (inp.select) inp.select();
  }
  onClose() { this.contentEl.empty(); }
}

class ConfirmModal extends Modal {
  constructor(app, message, cta, onConfirm) {
    super(app);
    this.message = message; this.cta = cta; this.onConfirm = onConfirm;
  }
  onOpen() {
    this.contentEl.createEl('p', { text: this.message });
    const foot = this.contentEl.createDiv('osheet-modal-foot');
    on(foot.createEl('button', { text: 'Cancel' }), 'click', () => this.close());
    on(foot.createEl('button', { text: this.cta, cls: 'mod-warning' }), 'click', () => { this.close(); this.onConfirm(); });
  }
  onClose() { this.contentEl.empty(); }
}

class CsvImportModal extends Modal {
  constructor(view, parsed, filename) {
    super(view.app);
    this.view = view;
    this.parsed = parsed;
    this.filename = filename || 'import.csv';
  }
  onOpen() {
    this.titleEl.setText('Import CSV');
    this.contentEl.createDiv({
      cls: 'osheet-muted',
      text: 'Review the import summary before applying. Existing rows are never overwritten; imports into the open sheet append rows.',
    });
    this.mappings = this.parsed.headers.map(() => ({ mode: 'auto' }));
    const headerRow = this.contentEl.createDiv('osheet-csv-header');
    this.headerToggle = headerRow.createEl('input', {
      type: 'checkbox',
      attr: { 'aria-label': 'First row contains column names' },
    });
    this.headerToggle.checked = this.parsed.hasHeader !== false;
    headerRow.createEl('span', { text: 'First row contains column names' });
    on(this.headerToggle, 'change', () => {
      this.parsed = buildCsvImportData(this.parsed.rawRecords, this.headerToggle.checked);
      this.mappings = this.parsed.headers.map(() => ({ mode: 'auto' }));
      this.renderMappingControls();
      this.updateSummary();
    });

    const targetRow = this.contentEl.createDiv('osheet-csv-target');
    targetRow.createEl('label', { text: 'Import destination' });
    this.target = targetRow.createEl('select', {
      cls: 'osheet-select',
      attr: { 'aria-label': 'Import destination' },
    });
    this.target.createEl('option', { text: 'Currently open sheet (append rows)', value: 'current' });
    this.target.createEl('option', { text: 'Create a new sheet', value: 'new' });
    this.mappingHost = this.contentEl.createDiv('osheet-csv-mappings');
    this.summary = this.contentEl.createDiv('osheet-csv-summary');
    this.importButton = null;
    on(this.target, 'change', () => {
      if (this.target.value === 'new') {
        this.mappings = this.mappings.map((mapping) => mapping.mode === 'existing' ? { mode: 'auto' } : mapping);
      }
      this.renderMappingControls();
      this.updateSummary();
    });

    const foot = this.contentEl.createDiv('osheet-modal-foot');
    on(foot.createEl('button', { text: 'Cancel' }), 'click', () => this.close());
    this.importButton = foot.createEl('button', { text: 'Append rows', cls: 'mod-cta' });
    on(this.importButton, 'click', () => this.applyImport());
    this.renderMappingControls();
    this.updateSummary();
  }
  renderMappingControls() {
    this.mappingHost.empty();
    const current = this.target.value !== 'new';
    const existing = current ? this.view.sheet.columns : [];
    this.parsed.headers.forEach((name, index) => {
      const row = this.mappingHost.createDiv('osheet-csv-map-row');
      row.createEl('span', { cls: 'osheet-csv-map-label', text: name });
      const select = row.createEl('select', {
        cls: 'osheet-select osheet-csv-map-select',
        attr: { 'aria-label': `Map CSV column ${name}` },
      });
      select.createEl('option', { text: 'Create new column', value: 'new' });
      existing.forEach((column) => {
        select.createEl('option', { text: `Use existing: ${column.name}`, value: `existing:${column.id}` });
      });
      select.createEl('option', { text: 'Exclude column', value: 'exclude' });

      const mapping = this.mappings[index] || { mode: 'auto' };
      const match = mapping.mode === 'auto'
        ? existing.find((column) => column.name.trim().toLowerCase() === name.toLowerCase())
        : null;
      const mode = mapping.mode === 'auto' ? (match ? `existing:${match.id}` : 'new') :
        mapping.mode === 'existing' ? `existing:${mapping.columnId}` : mapping.mode;
      select.value = mode;
      on(select, 'change', () => {
        if (select.value === 'exclude') this.mappings[index] = { mode: 'exclude' };
        else if (select.value === 'new') {
          this.mappings[index] = {
            mode: 'new',
            name: mapping.mode === 'new' ? mapping.name : name,
          };
        } else {
          this.mappings[index] = { mode: 'existing', columnId: select.value.slice('existing:'.length) };
        }
        this.renderMappingControls();
        this.updateSummary();
      });

      if (mode === 'new') {
        const nameInput = row.createEl('input', {
          type: 'text',
          cls: 'osheet-input osheet-csv-map-name',
          value: mapping.mode === 'new' ? mapping.name : name,
          attr: { 'aria-label': `New column name for ${name}` },
        });
        on(nameInput, 'input', () => {
          this.mappings[index] = { mode: 'new', name: nameInput.value };
          this.updateSummary();
        });
      }
    });
  }
  updateSummary() {
    this.summary.empty();
    const current = this.target.value !== 'new';
    const targetSheet = current ? this.view.sheet : null;
    this.mappingError = validateCsvMappings(this.parsed, targetSheet, this.mappings);
    this.plan = this.mappingError ? null : prepareCsvImport(this.parsed, targetSheet, this.mappings);
    this.summary.createDiv({ cls: 'osheet-csv-summary-count', text: `Rows: ${this.parsed.rows.length}` });
    this.summary.createDiv({ cls: 'osheet-csv-summary-count', text: `CSV columns: ${this.parsed.headers.length}` });
    if (this.plan) {
      this.summary.createDiv({
        cls: 'osheet-csv-summary-count',
        text: `Columns to import: ${this.plan.mappedColumnCount}`,
      });
      this.summary.createDiv({
        cls: 'osheet-csv-summary-count',
        text: current ? `New columns to add: ${this.plan.columns.length}` : `New sheet columns: ${this.plan.columns.length}`,
      });
      const conversions = Object.entries(this.plan.conversions).map(([name, count]) => `${name}: ${count}`).join(' · ');
      this.summary.createDiv({
        cls: 'osheet-csv-summary-count',
        text: conversions ? `Type conversions: ${conversions}` : 'Type conversions: none',
      });
    }
    if (this.mappingError) {
      this.summary.createDiv({ cls: 'osheet-csv-warning', text: this.mappingError });
    } else if (this.plan.warningCount) {
      this.summary.createDiv({
        cls: 'osheet-csv-warning',
        text: `${this.plan.warningCount} value(s) could not be converted and will be kept unchanged:`,
      });
      this.plan.warnings.forEach((warning) => {
        this.summary.createDiv({ cls: 'osheet-csv-warning-item', text: warning });
      });
      if (this.plan.warningCount > this.plan.warnings.length) {
        this.summary.createDiv({ cls: 'osheet-muted', text: `And ${this.plan.warningCount - this.plan.warnings.length} more warning(s).` });
      }
    }
    this.summary.createDiv({
      cls: 'osheet-muted',
      text: 'List (multiple) values use semicolons as separators. Existing filters and sorting remain unchanged.',
    });
    if (this.importButton) {
      this.importButton.textContent = current ? 'Append rows' : 'Create new sheet';
      this.importButton.disabled = !!this.mappingError;
    }
  }
  async applyImport() {
    this.updateSummary();
    if (this.mappingError) {
      new Notice(this.mappingError);
      return;
    }
    this.importButton.disabled = true;
    try {
      if (this.target.value !== 'new') {
        this.view.sheet.columns.push(...this.plan.columns);
        this.view.sheet.rows.push(...this.plan.rows);
        this.view.changed();
        this.close();
        new Notice(`Imported ${this.plan.rows.length} row(s) and added ${this.plan.columns.length} column(s).`);
        return;
      }
      const sheet = Logic.normalize({
        version: 1,
        columns: this.plan.columns,
        rows: this.plan.rows,
        view: { type: 'table', filters: [], sort: null, sortStale: false, config: {} },
      });
      const stem = this.filename.replace(/\.csv$/i, '').replace(/[<>:"/\\|?*\x00-\x1f#^]/g, '-').replace(/[. ]+$/g, '').trim() || 'CSV Import';
      const base = `Imported - ${stem}`;
      let path = `${base}.osheet`, suffix = 2;
      while (this.view.app.vault.getAbstractFileByPath(path)) path = `${base} (${suffix++}).osheet`;
      const file = await this.view.app.vault.create(path, JSON.stringify(sheet, null, 2));
      this.close();
      try {
        await this.view.app.workspace.getLeaf(true).openFile(file);
      } catch (error) {
        new Notice(`Created ${path}, but could not open it: ${error.message}`);
        return;
      }
      new Notice(`Created ${path} with ${this.plan.rows.length} row(s).`);
    } catch (error) {
      this.importButton.disabled = false;
      new Notice(`CSV import failed: ${error.message}`);
    }
  }
  onClose() { this.contentEl.empty(); }
}

class OptionsModal extends Modal {
  constructor(app, col, onSave) { super(app); this.col = col; this.onSave = onSave; }
  onOpen() {
    this.titleEl.setText(`Options for “${this.col.name}”`);
    const colorEnabled = this.col.type === 'select';
    this.contentEl.createEl('p', { cls: 'osheet-muted', text: colorEnabled ? 'Edit options and choose a colour for each one.' : 'One option per row.' });
    const list = this.contentEl.createDiv('osheet-option-list');
    const options = (this.col.options || []).map((name) => ({
      name,
      color: optionColor(this.col, name),
    }));
    const draw = () => {
      list.empty();
      if (!options.length) list.createDiv({ cls: 'osheet-muted', text: 'No options yet.' });
      options.forEach((option, index) => {
        const row = list.createDiv('osheet-option-row');
        const name = row.createEl('input', { type: 'text', cls: 'osheet-input', value: option.name, placeholder: 'Option name' });
        on(name, 'input', () => { option.name = name.value; });
        if (colorEnabled) {
          const color = row.createEl('input', { type: 'color', cls: 'osheet-option-color', value: option.color });
          on(color, 'input', () => { option.color = color.value; });
        }
        on(row.createEl('button', { text: '×', cls: 'osheet-icon-btn', attr: { 'aria-label': 'Remove option' } }), 'click', () => {
          options.splice(index, 1);
          draw();
        });
      });
      on(list.createEl('button', { text: '+ Add option', cls: 'osheet-btn' }), 'click', () => {
        options.push({ name: '', color: COLOR_PALETTE[options.length % COLOR_PALETTE.length] });
        draw();
        list.querySelector('.osheet-option-row:last-child input[type="text"]')?.focus();
      });
    };
    draw();
    const foot = this.contentEl.createDiv('osheet-modal-foot');
    on(foot.createEl('button', { text: 'Cancel' }), 'click', () => this.close());
    on(foot.createEl('button', { text: 'Save', cls: 'mod-cta' }), 'click', () => {
      const seen = new Set();
      const clean = options.map((option) => ({ name: option.name.trim(), color: safeColor(option.color) }))
        .filter((option) => option.name && !seen.has(option.name) && seen.add(option.name));
      const opts = clean.map((option) => option.name);
      if (colorEnabled) this.col.optionColors = Object.fromEntries(clean.map((option) => [option.name, option.color || optionColor(this.col, option.name)]));
      this.close();
      this.onSave(opts);
    });
  }
  onClose() { this.contentEl.empty(); }
}

class ListModal extends Modal {
  constructor(app, col, selected, onSubmit) {
    super(app);
    this.col = col; this.opts = (col.options || []).slice(); this.sel = new Set(selected); this.onSubmit = onSubmit;
    // Values already on the row but missing from the column's options must still be shown (and removable).
    selected.forEach((x) => { if (!this.opts.includes(x)) this.opts.push(x); });
  }
  onOpen() {
    this.titleEl.setText(this.col.name);
    this.chipHost = this.contentEl.createDiv('osheet-chips osheet-chips-pick');
    this.drawChips();
    const row = this.contentEl.createDiv('osheet-add-option');
    const inp = row.createEl('input', { type: 'text', cls: 'osheet-prompt-input', placeholder: 'Add an option and press Enter' });
    const add = () => {
      const name = inp.value.trim();
      if (!name) return;
      if (!this.opts.includes(name)) this.opts.push(name);
      this.sel.add(name);
      inp.value = '';
      this.drawChips();
    };
    on(inp, 'keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    const foot = this.contentEl.createDiv('osheet-modal-foot');
    on(foot.createEl('button', { text: 'Cancel' }), 'click', () => this.close());
    on(foot.createEl('button', { text: 'Done', cls: 'mod-cta' }), 'click', () => {
      if (inp.value.trim()) add();
      const values = this.opts.filter((o) => this.sel.has(o));
      this.col.options = this.opts;
      this.close();
      this.onSubmit(values);
    });
    inp.focus();
  }
  drawChips() {
    this.chipHost.empty();
    if (!this.opts.length) this.chipHost.createSpan({ cls: 'osheet-placeholder', text: 'No options yet.' });
    this.opts.forEach((o) => {
      const c = this.chipHost.createSpan({ cls: 'osheet-chip osheet-chip-pick' + (this.sel.has(o) ? ' is-selected' : ''), text: o });
      c.style.setProperty('--osheet-option-color', optionColor(this.col, o));
      on(c, 'click', () => { if (this.sel.has(o)) this.sel.delete(o); else this.sel.add(o); this.drawChips(); });
    });
  }
  onClose() { this.contentEl.empty(); }
}

async function readCanvasNodes(app, file) {
  const data = JSON.parse(await app.vault.read(file));
  return (data.nodes || []).map((n) => {
    const raw = n.type === 'group' ? (n.label || 'Group') : n.type === 'text' ? n.text : n.type === 'file' ? n.file : n.type === 'link' ? n.url : n.type;
    return { id: n.id, type: n.type, label: String(raw || n.id).replace(/\s+/g, ' ').trim().slice(0, 60) };
  });
}

class CanvasNodeModal extends FuzzySuggestModal {
  constructor(app, nodes, onChoose) {
    super(app);
    this.nodes = [{ id: null, type: 'canvas', label: 'Entire canvas' }, ...nodes];
    this.onChoose = onChoose;
    this.setPlaceholder('Pick a card or group…');
  }
  getItems() { return this.nodes; }
  getItemText(n) { return n.id ? `${n.type} · ${n.label}` : n.label; }
  onChooseItem(n) { this.onChoose(n); }
}

class LinkDisplayModal extends Modal {
  constructor(app, link, initialLabel, onSubmit) {
    super(app);
    this.link = link;
    this.initialLabel = initialLabel || '';
    this.onSubmit = onSubmit;
  }
  onOpen() {
    this.titleEl.setText('Link display text');
    const input = this.contentEl.createEl('input', {
      type: 'text',
      cls: 'osheet-input',
      value: this.initialLabel,
      placeholder: 'Optional; leave blank for the original name',
      attr: { 'aria-label': 'Custom link display text' },
    });
    const foot = this.contentEl.createDiv('osheet-modal-foot');
    on(foot.createEl('button', { text: 'Cancel' }), 'click', () => this.close());
    const save = foot.createEl('button', { text: 'Save link', cls: 'mod-cta' });
    on(save, 'click', () => {
      const target = splitLink(this.link);
      this.close();
      this.onSubmit(makeLink(target.path, target.nodeId, target.label, input.value));
    });
    on(input, 'keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        save.click();
      }
    });
    input.focus();
  }
  onClose() { this.contentEl.empty(); }
}

class ViewConfigModal extends Modal {
  constructor(view, viewName) {
    super(view.app);
    this.view = view;
    this.viewName = viewName;
    this.columns = view.sheet.columns;
    this.resetRequested = false;
    this.loadDefaults();
  }
  loadDefaults(useSaved) {
    const config = useSaved === false ? {} : this.view.sheet.view.config[this.viewName] || {};
    const defaults = defaultViewConfig(this.view.sheet, this.viewName);
    const savedOrder = Array.isArray(config.fieldOrder) ? config.fieldOrder : defaults.fieldOrder;
    const validOrder = savedOrder.filter((id) => this.columns.some((col) => col.id === id));
    this.fieldOrder = [...new Set([...validOrder, ...this.columns.map((col) => col.id).filter((id) => !validOrder.includes(id))])];
    this.visibleFields = new Set(Array.isArray(config.visibleFields) ? config.visibleFields : defaults.visibleFields);
    this.columns.forEach((col) => { if (!validOrder.includes(col.id)) this.visibleFields.add(col.id); });
    this.titleField = this.columns.some((col) => col.id === config.titleField) ? config.titleField : defaults.titleField;
    this.titleTemplate = typeof config.titleTemplate === 'string' ? config.titleTemplate : defaults.titleTemplate;
    const datePriority = useSaved === false
      ? defaults.datePriority
      : configuredDatePriority(this.view.sheet).map((col) => col.id);
    this.datePriority = Array.isArray(datePriority) ? datePriority.slice() : [];
  }
  onOpen() {
    this.titleEl.setText(`${this.viewName[0].toUpperCase()}${this.viewName.slice(1)} view settings`);
    this.renderForm();
  }
  renderForm() {
    const content = this.contentEl;
    content.empty();
    if (this.viewName === 'gallery') {
      const titleRow = content.createDiv('osheet-view-config-setting');
      titleRow.createEl('label', { text: 'Card title field' });
      const title = titleRow.createEl('select', { cls: 'osheet-select', attr: { 'aria-label': 'Gallery card title field' } });
      title.createEl('option', { text: 'First visible field', value: '' });
      this.columns.forEach((col) => title.createEl('option', { text: col.name, value: col.id }));
      title.value = this.titleField || '';
      on(title, 'change', () => { this.resetRequested = false; this.titleField = title.value || null; });
    }
    if (this.viewName === 'calendar') {
      const titleRow = content.createDiv('osheet-view-config-setting');
      titleRow.createEl('label', { text: 'Calendar title template' });
      const template = titleRow.createEl('input', {
        type: 'text',
        cls: 'osheet-input',
        value: this.titleTemplate,
        placeholder: '[Field name] - [Another field]',
        attr: { 'aria-label': 'Calendar title template' },
      });
      on(template, 'input', () => { this.resetRequested = false; this.titleTemplate = template.value; });
      content.createDiv({ cls: 'osheet-muted', text: 'Use [Column name] placeholders. Missing or empty fields are omitted.' });
    }

    content.createEl('h3', { text: 'Visible fields and order' });
    content.createDiv({ cls: 'osheet-muted', text: 'Toggle fields and use the arrows to change their display order.' });
    const fieldList = content.createDiv('osheet-view-config-list');
    this.fieldOrder.forEach((id, index) => {
      const col = this.columns.find((item) => item.id === id);
      if (!col) return;
      const item = fieldList.createDiv('osheet-view-config-field');
      const toggle = item.createEl('input', {
        type: 'checkbox',
        attr: { 'aria-label': `Show ${col.name}` },
      });
      toggle.checked = this.visibleFields.has(id);
      on(toggle, 'change', () => {
        this.resetRequested = false;
        if (toggle.checked) this.visibleFields.add(id);
        else this.visibleFields.delete(id);
      });
      item.createSpan({ text: col.name, cls: 'osheet-view-config-name' });
      const up = item.createEl('button', { text: '↑', cls: 'osheet-icon-btn', attr: { 'aria-label': `Move ${col.name} up` } });
      const down = item.createEl('button', { text: '↓', cls: 'osheet-icon-btn', attr: { 'aria-label': `Move ${col.name} down` } });
      up.disabled = index === 0;
      down.disabled = index === this.fieldOrder.length - 1;
      on(up, 'click', () => { this.moveField(index, -1); this.renderForm(); });
      on(down, 'click', () => { this.moveField(index, 1); this.renderForm(); });
    });

    if (this.viewName === 'calendar') {
      content.createEl('h3', { text: 'Date field priority' });
      content.createDiv({ cls: 'osheet-muted', text: 'For each row, the first non-empty date is used.' });
      const dateList = content.createDiv('osheet-view-config-list');
      this.datePriority.forEach((id, index) => {
        const col = this.columns.find((item) => item.id === id && item.type === 'date');
        if (!col) return;
        const item = dateList.createDiv('osheet-view-config-field osheet-view-config-date-field');
        item.createSpan({ text: `${index + 1}. ${col.name}`, cls: 'osheet-view-config-name' });
        const up = item.createEl('button', { text: '↑', cls: 'osheet-icon-btn', attr: { 'aria-label': `Move ${col.name} higher in date priority` } });
        const down = item.createEl('button', { text: '↓', cls: 'osheet-icon-btn', attr: { 'aria-label': `Move ${col.name} lower in date priority` } });
        up.disabled = index === 0;
        down.disabled = index === this.datePriority.length - 1;
        on(up, 'click', () => { this.moveDate(index, -1); this.renderForm(); });
        on(down, 'click', () => { this.moveDate(index, 1); this.renderForm(); });
      });
      if (!this.datePriority.length) dateList.createDiv({ cls: 'osheet-muted', text: 'Add a date column to configure date priority.' });
    }

    const foot = content.createDiv('osheet-modal-foot');
    on(foot.createEl('button', { text: 'Reset to defaults' }), 'click', () => this.resetView());
    on(foot.createEl('button', { text: 'Cancel' }), 'click', () => this.close());
    on(foot.createEl('button', { text: 'Save', cls: 'mod-cta' }), 'click', () => this.save());
  }
  moveField(index, delta) {
    const target = index + delta;
    if (target < 0 || target >= this.fieldOrder.length) return;
    this.resetRequested = false;
    [this.fieldOrder[index], this.fieldOrder[target]] = [this.fieldOrder[target], this.fieldOrder[index]];
  }
  moveDate(index, delta) {
    const target = index + delta;
    if (target < 0 || target >= this.datePriority.length) return;
    this.resetRequested = false;
    [this.datePriority[index], this.datePriority[target]] = [this.datePriority[target], this.datePriority[index]];
  }
  resetView() {
    this.resetRequested = true;
    this.loadDefaults(false);
    this.renderForm();
  }
  save() {
    const settings = this.view.sheet.view.config;
    const current = settings[this.viewName] || {};
    const next = Object.assign({}, current, {
      fieldOrder: this.fieldOrder.slice(),
      visibleFields: this.fieldOrder.filter((id) => this.visibleFields.has(id)),
    });
    if (this.viewName === 'gallery') next.titleField = this.titleField;
    if (this.viewName === 'calendar' && !this.resetRequested) {
      next.titleTemplate = this.titleTemplate.trim();
      next.datePriority = this.datePriority.slice();
      this.view.sheet.view.calendarCol = this.datePriority[0] || null;
    }
    if (this.resetRequested) delete settings[this.viewName];
    else settings[this.viewName] = next;
    this.close();
    this.view.changed();
  }
  onClose() { this.contentEl.empty(); }
}

class MetricsConfigModal extends Modal {
  constructor(view) {
    super(view.app);
    this.view = view;
    this.columns = view.sheet.columns;
    this.mapping = Object.assign({}, view.sheet.view.config.metrics || {});
  }
  onOpen() {
    this.titleEl.setText('Metrics field mapping');
    this.contentEl.addClass('osheet-modal');
    this.contentEl.createDiv({
      cls: 'osheet-muted',
      text: 'Map sheet columns to dashboard metrics. Auto-detect follows common field names; saved mappings keep working if a column is renamed.',
    });
    [
      ['statusColumnId', 'Status field', 'Used for submitted, pipeline, response, offer, and status breakdown metrics.'],
      ['contactsColumnId', 'Contacts field', 'Each non-empty cell counts once; list values count each item.'],
      ['interviewColumnId', 'Interview completion field', 'Count values marked Completed or Complete.'],
      ['sourceColumnId', 'Source field', 'Used as the source in the application flow chart.'],
    ].forEach(([key, label, description]) => {
      const row = this.contentEl.createDiv('osheet-view-config-setting');
      const text = row.createDiv();
      text.createEl('label', { text: label });
      text.createDiv({ cls: 'osheet-muted', text: description });
      const select = row.createEl('select', {
        cls: 'osheet-select',
        attr: { 'aria-label': label },
      });
      select.createEl('option', { text: 'Auto-detect', value: '__auto__' });
      this.columns.forEach((col) => select.createEl('option', { text: `${col.name} (${TYPE_LABEL[col.type] || col.type})`, value: col.id }));
      const mapped = this.mapping[key];
      select.value = this.columns.some((col) => col.id === mapped) ? mapped : '__auto__';
      on(select, 'change', () => { this.mapping[key] = select.value === '__auto__' ? null : select.value; });
    });
    const foot = this.contentEl.createDiv('osheet-modal-foot');
    on(foot.createEl('button', { text: 'Reset to defaults' }), 'click', () => {
      delete this.view.sheet.view.config.metrics;
      this.close();
      this.view.changed();
    });
    on(foot.createEl('button', { text: 'Cancel' }), 'click', () => this.close());
    on(foot.createEl('button', { text: 'Save', cls: 'mod-cta' }), 'click', () => {
      this.view.sheet.view.config.metrics = Object.assign({}, this.view.sheet.view.config.metrics || {}, this.mapping);
      this.close();
      this.view.changed();
    });
  }
  onClose() { this.contentEl.empty(); }
}

class NoteSuggestModal extends FuzzySuggestModal {
  constructor(app, onChoose) {
    super(app);
    this.onChoose = onChoose;
    this.setPlaceholder('Search notes and canvases…');
  }
  getItems() { return this.app.vault.getFiles().filter((f) => f.extension === 'md' || f.extension === 'canvas'); }
  getItemText(f) { return f.path; }
  renderSuggestion(match, el) {
    const f = match.item;
    el.createDiv({ text: f.basename });
    el.createEl('small', { cls: 'osheet-muted', text: f.path });
  }
  // onChooseItem(f) { this.onChoose(f.path); }
  async onChooseItem(f) {
    if (f.extension === 'canvas') {
      try {
        const nodes = await readCanvasNodes(this.app, f);
        new CanvasNodeModal(this.app, nodes, (n) => this.onChoose(makeLink(f.path, n.id, n.label))).open();
        return;
      } catch (e) { /* unreadable canvas: fall back to the whole file */ }
    }
    this.onChoose(f.path);
  }
}

class InterviewModal extends Modal {
  constructor(view, row) {
    super(view.app);
    this.view = view;
    this.row = row;
  }
  onOpen() {
    this.contentEl.empty();
    this.contentEl.addClass('osheet-modal osheet-interview-modal');
    this.titleEl.setText(`Add Interview: ${this.view.applicationTitle(this.row)}`);
    const form = this.contentEl.createDiv('osheet-form osheet-interview-form');
    const addField = (label, input) => {
      const field = form.createDiv('osheet-field');
      field.createDiv({ cls: 'osheet-field-label', text: label });
      field.createDiv('osheet-field-input').appendChild(input);
      return input;
    };

    this.typeInput = document.createElement('select');
    this.typeInput.className = 'osheet-input osheet-select';
    INTERVIEW_TYPES.forEach((type) => {
      const option = document.createElement('option');
      option.value = type;
      option.textContent = type;
      this.typeInput.appendChild(option);
    });
    addField('Interview Type', this.typeInput);

    this.displayNameInput = document.createElement('input');
    this.displayNameInput.type = 'text';
    this.displayNameInput.className = 'osheet-input';
    this.displayNameInput.placeholder = 'e.g. Recruiter Screen · Round 1';
    addField('Round Display Name', this.displayNameInput);

    this.dateTimeInput = document.createElement('input');
    this.dateTimeInput.type = 'datetime-local';
    this.dateTimeInput.className = 'osheet-input';
    this.dateTimeInput.required = true;
    addField('Interview Date & Time', this.dateTimeInput);
    form.createDiv({ cls: 'osheet-muted', text: 'Enter the interview time in your local time zone.' });

    this.interviewersInput = document.createElement('input');
    this.interviewersInput.type = 'text';
    this.interviewersInput.className = 'osheet-input';
    this.interviewersInput.placeholder = 'Names or panel details';
    addField('Interviewers / Panel', this.interviewersInput);

    const prepField = form.createDiv('osheet-field');
    prepField.createDiv({ cls: 'osheet-field-label', text: 'Prep Notes (Obsidian Note/URI)' });
    const prepRow = prepField.createDiv('osheet-interview-prep-row');
    this.prepNotesInput = prepRow.createEl('input', {
      type: 'text',
      cls: 'osheet-input',
      placeholder: 'Vault path or obsidian:// URI',
      attr: { 'aria-label': 'Prep Notes (Obsidian Note or URI)' },
    });
    on(prepRow.createEl('button', { text: 'Choose note', cls: 'osheet-btn' }), 'click', () => {
      new NoteSuggestModal(this.app, (path) => { this.prepNotesInput.value = path; }).open();
    });

    const statusCol = metricsColumn(this.view.sheet, 'statusColumnId');
    const canUpdateStatus = statusCol && ['select', 'text'].includes(statusCol.type);
    const toggleRow = form.createDiv('osheet-interview-toggle');
    this.updateStatusInput = toggleRow.createEl('input', {
      type: 'checkbox',
      attr: { 'aria-label': 'Update Status To Interviewing' },
    });
    this.updateStatusInput.checked = !!canUpdateStatus;
    this.updateStatusInput.disabled = !canUpdateStatus;
    const toggleLabel = toggleRow.createDiv();
    toggleLabel.createEl('label', { text: 'Update Status To Interviewing' });
    toggleLabel.createDiv({
      cls: 'osheet-muted',
      text: canUpdateStatus ? `Update ${statusCol.name} when scheduling.` : 'Map a single-select or text status field to enable this.',
    });

    this.error = form.createDiv({
      cls: 'osheet-form-error',
      attr: { role: 'alert' },
    });
    this.error.style.display = 'none';
    const foot = this.contentEl.createDiv('osheet-modal-foot');
    on(foot.createEl('button', { text: 'Cancel' }), 'click', () => this.close());
    on(foot.createEl('button', { text: 'Schedule Interview', cls: 'mod-cta' }), 'click', () => this.schedule());
  }
  schedule() {
    const dateTime = new Date(this.dateTimeInput.value);
    if (!this.dateTimeInput.value || !Number.isFinite(dateTime.getTime())) {
      this.error.setText('Choose a valid interview date and time.');
      this.error.style.display = '';
      this.dateTimeInput.focus();
      return;
    }
    const type = this.typeInput.value;
    const interview = {
      id: uid(),
      type,
      displayName: this.displayNameInput.value.trim() || type,
      dateTime: dateTime.toISOString(),
      interviewers: this.interviewersInput.value.trim(),
      prepNotes: this.prepNotesInput.value.trim(),
    };
    if (!Array.isArray(this.row.interviews)) this.row.interviews = [];
    this.row.interviews.push(interview);
    if (this.updateStatusInput.checked) {
      const statusCol = metricsColumn(this.view.sheet, 'statusColumnId');
      if (statusCol.type === 'select') {
        if (!Array.isArray(statusCol.options)) statusCol.options = [];
        let value = statusCol.options.find((option) => metricStatusKind(option) === 'interviewing');
        if (!value) {
          value = 'Interviewing';
          statusCol.options.push(value);
        }
        this.row.cells[statusCol.id] = value;
      } else {
        this.row.cells[statusCol.id] = 'Interviewing';
      }
    }
    this.view.changed();
    this.close();
  }
  onClose() { this.contentEl.empty(); }
}

class RowModal extends Modal {
  constructor(view, row) { super(view.app); this.view = view; this.row = row; this.armed = false; }
  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass('osheet-modal');
    this.titleEl.setText(this.view.rowTitle(this.row) || 'Edit row');
    const form = contentEl.createDiv('osheet-form');
    this.view.sheet.columns.forEach((col) => {
      const f = form.createDiv('osheet-field');
      f.createDiv({ cls: 'osheet-field-label', text: col.name });
      const host = f.createDiv('osheet-field-input');
      this.view.cellEditor(host, this.row, col, { onChange: () => this.view.requestSave() });
    });
    const interviews = Array.isArray(this.row.interviews) ? this.row.interviews : [];
    if (interviews.length) {
      const section = contentEl.createDiv('osheet-interview-list');
      section.createEl('h3', { text: `Scheduled interviews (${interviews.length})` });
      interviews.forEach((interview) => {
        const item = section.createDiv('osheet-interview-row');
        item.createDiv({ cls: 'osheet-interview-row-title', text: interview.displayName || interview.type || 'Interview' });
        item.createDiv({ cls: 'osheet-muted', text: interviewDateTimeLabel(interview.dateTime, true) || 'Date and time unavailable' });
        if (interview.interviewers) item.createDiv({ cls: 'osheet-muted', text: interview.interviewers });
        if (interview.prepNotes) {
          const prep = item.createEl('a', { cls: 'osheet-link', text: 'Open prep notes', attr: { href: '#' } });
          on(prep, 'click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.view.openInterviewPrep(interview.prepNotes, e);
          });
        }
      });
    }
    const foot = contentEl.createDiv('osheet-modal-foot');
    const del = foot.createEl('button', { text: 'Delete row', cls: 'mod-warning' });
    on(del, 'click', () => {
      if (!this.armed) { this.armed = true; del.setText('Click again to delete'); return; }
      this.view.deleteRow(this.row);
      this.close();
    });
    on(foot.createEl('button', { text: 'Done', cls: 'mod-cta' }), 'click', () => this.close());
  }
  onClose() { this.contentEl.empty(); this.view.render(); }
}

/* --------------------------------------------------------------------- view */

class SheetView extends TextFileView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.sheet = null;
    this.raw = '';
    this.error = null;
    this.showFilters = false;
    this.calMonth = null;
    this.currentPage = 0;
    this.needsRefresh = false;
    this.dragId = null;
    this.bodyHost = null;
    this.paginationHost = null;
  }

  getViewType() { return VIEW_TYPE; }
  getIcon() { return 'table'; }

  // If the file could not be parsed we hand back the raw text so it is never overwritten.
  getViewData() { return this.sheet ? JSON.stringify(this.sheet, null, 2) : this.raw; }

  setViewData(data, clear) {
    this.raw = data;
    let updatedDefaults = false;
    try {
      this.sheet = Logic.parse(data);
      this.error = null;
      if (this.file && this.file.path === SINGLETON_SHEET_PATH) updatedDefaults = Logic.ensureDefaultColumns(this.sheet);
    } catch (e) { this.sheet = null; this.error = e; }
    if (clear) { this.showFilters = false; this.calMonth = null; this.currentPage = 0; }
    if (updatedDefaults) this.requestSave();
    this.render();
  }

  clear() {
    this.sheet = null;
    this.raw = '';
    this.bodyHost = null;
    this.paginationHost = null;
    this.currentPage = 0;
    this.contentEl.empty();
  }

  changed() { this.requestSave(); this.render(); }

  exportCsv() {
    try {
      const csv = serializeCsv(this.sheet);
      const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      const base = this.file && this.file.path ? this.file.path.split('/').pop().replace(/\.osheet$/i, '') : 'Sheet';
      anchor.href = url;
      anchor.download = `${base || 'Sheet'}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      new Notice(`CSV export failed: ${error.message}`);
    }
  }

  importCsvFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseCsvText(String(reader.result || ''));
        new CsvImportModal(this, parsed, file.name).open();
      } catch (error) {
        new Notice(`CSV import failed: ${error.message}`);
      }
    };
    reader.onerror = () => new Notice(`Could not read CSV file “${file.name}”.`);
    try { reader.readAsText(file); }
    catch (error) { new Notice(`Could not read CSV file “${file.name}”: ${error.message}`); }
  }

  // Save without re-rendering (keeps focus while typing in table cells).
  lite() {
    this.requestSave();
    const v = this.sheet.view;
    if (v.filters.length || v.sort) this.needsRefresh = true;
  }

  /* ---- shell */

  render() {
    const root = this.contentEl;
    const keep = this.bodyHost ? { t: this.bodyHost.scrollTop, l: this.bodyHost.scrollLeft } : null;
    root.empty();
    root.addClass('osheet');
    this.needsRefresh = false;
    if (!this.sheet) {
      root.createDiv({ cls: 'osheet-error', text: `This sheet file could not be read${this.error ? ': ' + this.error.message : ''}. The file has not been changed.` });
      this.bodyHost = null;
      this.paginationHost = null;
      return;
    }
    this.renderToolbar(root);
    if (this.showFilters) this.renderFilters(root);
    this.bodyHost = root.createDiv('osheet-body');
    this.paginationHost = root.createDiv('osheet-pagination-host');
    this.renderBody();
    if (keep) { this.bodyHost.scrollTop = keep.t; this.bodyHost.scrollLeft = keep.l; }
  }

  renderBody() {
    const host = this.bodyHost;
    if (!host) return;
    const keep = { t: host.scrollTop, l: host.scrollLeft };
    host.empty();
    if (this.paginationHost) this.paginationHost.empty();
    let allRows = Logic.visibleRows(this.sheet);
    if (this.sheet.view.type === 'metrics') {
      this.renderMetrics(host, allRows);
      host.scrollTop = keep.t;
      host.scrollLeft = keep.l;
      return;
    }
    if (this.sheet.view.type === 'calendar') allRows = this.calendarEligibleRows(allRows);
    const page = paginateRows(allRows, this.currentPage, this.sheet.view.pageSize);
    this.currentPage = page.page;
    switch (this.sheet.view.type) {
      case 'gallery': this.renderGallery(host, page.rows); break;
      case 'kanban': this.renderKanban(host, page.rows); break;
      case 'list': this.renderList(host, page.rows); break;
      case 'calendar': this.renderCalendar(host, page.rows); break;
      default: this.renderTable(host, page.rows, page.startIndex);
    }
    if (page.total && this.paginationHost) this.renderPagination(this.paginationHost, page);
    host.scrollTop = keep.t; host.scrollLeft = keep.l;
  }

  renderPagination(host, page) {
    const controls = host.createDiv('osheet-pagination');
    controls.createSpan({
      cls: 'osheet-pagination-count',
      text: `Showing ${page.startIndex + 1}–${page.endIndex} of ${page.total}`,
    });
    const sizeLabel = controls.createEl('label', { cls: 'osheet-pagination-size-label', text: 'Rows per page' });
    const sizeSelect = sizeLabel.createEl('select', {
      cls: 'osheet-select osheet-pagination-size',
      attr: { 'aria-label': 'Rows per page' },
    });
    PAGE_SIZE_OPTIONS.forEach((size) => sizeSelect.createEl('option', { text: String(size), value: String(size) }));
    sizeSelect.value = String(page.pageSize);
    on(sizeSelect, 'change', () => {
      this.sheet.view.pageSize = Number(sizeSelect.value);
      this.currentPage = 0;
      if (this.bodyHost) this.bodyHost.scrollTop = 0;
      this.changed();
    });
    const goToPage = (nextPage) => {
      this.currentPage = nextPage;
      if (this.bodyHost) this.bodyHost.scrollTop = 0;
      this.renderBody();
    };
    const previous = controls.createEl('button', {
      text: 'Previous',
      cls: 'osheet-btn',
      attr: { type: 'button', 'aria-label': 'Previous page' },
    });
    previous.disabled = page.page === 0;
    on(previous, 'click', () => goToPage(page.page - 1));
    controls.createSpan({
      cls: 'osheet-pagination-page',
      text: `Page ${page.page + 1} of ${page.pageCount}`,
    });
    const next = controls.createEl('button', {
      text: 'Next',
      cls: 'osheet-btn',
      attr: { type: 'button', 'aria-label': 'Next page' },
    });
    next.disabled = page.page >= page.pageCount - 1;
    on(next, 'click', () => goToPage(page.page + 1));
  }

  renderToolbar(root) {
    const s = this.sheet, v = s.view;
    const bar = root.createDiv('osheet-toolbar');
    const tabs = bar.createDiv('osheet-tabs');
    VIEWS.forEach(([k, label]) => {
      const b = tabs.createEl('button', {
        cls: 'osheet-tab' + (v.type === k ? ' is-active' : ''),
        attr: { type: 'button', 'aria-label': label, 'aria-pressed': String(v.type === k), title: label },
      });
      setIcon(b, VIEW_ICON[k]);
      on(b, 'click', () => { v.type = k; this.currentPage = 0; this.changed(); });
    });

    const tools = bar.createDiv('osheet-tools');
    const iconButton = (icon, label, action, active) => {
      const button = tools.createEl('button', {
        cls: `osheet-icon-btn osheet-toolbar-icon${active ? ' is-active' : ''}`,
        attr: { type: 'button', 'aria-label': label, title: label },
      });
      setIcon(button, icon);
      on(button, 'click', action);
      return button;
    };
    const groupColumns = v.type === 'kanban'
      ? s.columns.filter((col) => col.type === 'select')
      : v.type === 'list' || v.type === 'gallery' ? s.columns : [];
    if (groupColumns.length || v.type === 'gallery') {
      const groupKey = v.type === 'kanban' ? 'kanbanCol' : v.type === 'list' ? 'listCol' : 'galleryCol';
      if (v.type === 'gallery' && !v.galleryCol) {
        const company = s.columns.find((col) => col.name.toLowerCase() === 'company');
        if (company) v.galleryCol = company.id;
      }
      const selected = v[groupKey] || '';
      const selectedColumn = s.columns.find((col) => col.id === selected);
      const label = selectedColumn ? `Group by ${selectedColumn.name}` : 'Group by';
      iconButton('layers', label, (e) => {
        const menu = new Menu();
        if (v.type === 'gallery' || v.type === 'list') {
          menu.addItem((item) => item.setTitle('No grouping').setChecked(!selected).onClick(() => {
            v[groupKey] = null;
            this.changed();
          }));
        }
        groupColumns.forEach((col) => menu.addItem((item) => item
          .setTitle(col.name)
          .setChecked(selected === col.id)
          .onClick(() => { v[groupKey] = col.id; this.changed(); })));
        menu.showAtMouseEvent(e);
      }, !!selected);
    }
    if (['gallery', 'kanban', 'list'].includes(v.type)) {
      iconButton('settings-2', `Configure ${v.type} view`, () => new ViewConfigModal(this, v.type).open());
    }
    if (v.type === 'metrics') {
      iconButton('settings-2', 'Configure metrics field mappings', () => new MetricsConfigModal(this).open());
    }

    const sortColumn = s.columns.find((col) => v.sort && col.id === v.sort.colId);
    iconButton('arrow-down-wide-narrow', sortColumn ? `Sort by ${sortColumn.name}` : 'Sort rows', (e) => {
      const menu = new Menu();
      menu.addItem((item) => item.setTitle('No sort').setChecked(!v.sort).onClick(() => {
        v.sort = null;
        v.sortStale = false;
        this.changed();
      }));
      s.columns.forEach((col) => menu.addItem((item) => item
        .setTitle(col.name)
        .setChecked(!!v.sort && v.sort.colId === col.id)
        .onClick(() => {
          v.sort = { colId: col.id, dir: v.sort && v.sort.colId === col.id ? v.sort.dir : 'asc' };
          v.sortStale = false;
          this.changed();
        })));
      menu.showAtMouseEvent(e);
    }, !!sortColumn);
    if (v.sort) {
      iconButton(v.sort.dir === 'desc' ? 'arrow-down' : 'arrow-up', `Sort ${v.sort.dir === 'desc' ? 'descending' : 'ascending'}; toggle direction`, () => {
        v.sort.dir = v.sort.dir === 'desc' ? 'asc' : 'desc';
        v.sortStale = false;
        this.changed();
      });
      if (v.sortStale) {
        const refresh = iconButton('refresh-cw', 'Reapply stale sort', () => this.reapplySort());
        refresh.addClass('osheet-sort-stale');
        refresh.setAttribute('title', 'Manual row order differs from the active sort. Reapply sort.');
      }
    }

    iconButton('filter', v.filters.length ? `Filters (${v.filters.length})` : 'Filter rows', () => {
      this.showFilters = !this.showFilters;
      this.render();
    }, this.showFilters || v.filters.length > 0);

    const nb = tools.createEl('button', { text: '+ New', cls: 'osheet-btn mod-cta' });
    on(nb, 'click', () => this.addRow({}, v.type !== 'table'));

    const exportButton = tools.createEl('button', { text: 'Export CSV', cls: 'osheet-btn' });
    on(exportButton, 'click', () => this.exportCsv());
    const csvInput = tools.createEl('input', {
      type: 'file',
      cls: 'osheet-csv-input',
      attr: { accept: '.csv,text/csv', 'aria-label': 'Choose CSV file to import' },
    });
    on(csvInput, 'change', () => {
      const file = csvInput.files && csvInput.files[0];
      csvInput.value = '';
      if (file) this.importCsvFile(file);
    });
    const importButton = tools.createEl('button', { text: 'Import CSV', cls: 'osheet-btn' });
    on(importButton, 'click', () => csvInput.click());
  }

  renderFilters(root) {
    const s = this.sheet, v = s.view;
    const panel = root.createDiv('osheet-filters');
    if (!v.filters.length) panel.createDiv({ cls: 'osheet-muted', text: 'No filters. Rows must match every filter to be shown.' });
    v.filters.forEach((f, i) => {
      const col = s.columns.find((c) => c.id === f.colId);
      if (!col) return;
      const row = panel.createDiv('osheet-filter-row');

      const cs = row.createEl('select', { cls: 'osheet-select' });
      s.columns.forEach((c) => cs.createEl('option', { text: c.name, value: c.id }));
      cs.value = f.colId;
      on(cs, 'change', () => {
        const nc = s.columns.find((c) => c.id === cs.value);
        f.colId = nc.id; f.op = Logic.opsFor(nc.type)[0][0]; f.value = '';
        this.changed();
      });

      const os = row.createEl('select', { cls: 'osheet-select' });
      Logic.opsFor(col.type).forEach(([k, l]) => os.createEl('option', { text: l, value: k }));
      os.value = f.op;
      on(os, 'change', () => { f.op = os.value; this.changed(); });

      if (f.op !== 'empty' && f.op !== 'not_empty') {
        let inp;
        if (col.type === 'select' || col.type === 'list') {
          inp = row.createEl('select', { cls: 'osheet-select' });
          inp.createEl('option', { text: '—', value: '' });
          (col.options || []).forEach((o) => inp.createEl('option', { text: o, value: o }));
          inp.value = f.value || '';
          on(inp, 'change', () => { f.value = inp.value; this.changed(); });
        } else if (col.type === 'date') {
          inp = row.createEl('input', { type: 'date', cls: 'osheet-input', value: f.value || '' });
          on(inp, 'change', () => { f.value = inp.value; this.changed(); });
        } else {
          inp = row.createEl('input', { type: 'text', cls: 'osheet-input', value: f.value || '', placeholder: 'Value' });
          on(inp, 'input', () => { f.value = inp.value; this.requestSave(); this.renderBody(); });
        }
      }
      const rm = row.createEl('button', { text: '×', cls: 'osheet-icon-btn', attr: { 'aria-label': 'Remove filter' } });
      on(rm, 'click', () => { v.filters.splice(i, 1); this.changed(); });
    });
    on(panel.createEl('button', { text: '+ Add filter', cls: 'osheet-btn' }), 'click', () => this.addFilter());
  }

  /* ---- data operations */

  addFilter(colId) {
    const s = this.sheet;
    const col = s.columns.find((c) => c.id === colId) || s.columns[0];
    if (!col) return;
    s.view.filters.push({ colId: col.id, op: Logic.opsFor(col.type)[0][0], value: '' });
    this.showFilters = true;
    this.changed();
  }

  addRow(init, openModal) {
    const row = { id: uid(), cells: Object.assign({}, init || {}) };
    this.sheet.rows.push(row);
    this.changed();
    if (openModal) new RowModal(this, row).open();
    return row;
  }

  addContact(row) {
    const col = this.sheet.columns.find((item) => /\bcontacts?\b/i.test(item.name));
    if (!col) {
      new Notice('Add a Contacts column before adding a contact.');
      return;
    }
    if (!['text', 'list'].includes(col.type)) {
      new Notice('The Contacts column must be Text or List (multiple) to add a contact.');
      return;
    }
    new PromptModal(this.app, `Add contact to ${this.applicationTitle(row)}`, '', (value) => {
      const contact = value.trim();
      if (!contact) return;
      if (col.type === 'list') {
        const contacts = asList(row.cells[col.id]);
        if (!contacts.includes(contact)) contacts.push(contact);
        row.cells[col.id] = contacts;
      } else {
        const existing = String(row.cells[col.id] || '').trim();
        row.cells[col.id] = existing ? `${existing}; ${contact}` : contact;
      }
      this.changed();
    }).open();
  }

  insertRowAt(index) {
    const sheet = this.sheet, view = sheet.view;
    let visible = Logic.visibleRows(sheet);
    if (view.sort && !view.sortStale) {
      const visibleIds = new Set(visible.map((row) => row.id));
      let next = 0;
      sheet.rows = sheet.rows.map((row) => visibleIds.has(row.id) ? visible[next++] : row);
      visible = Logic.visibleRows(sheet);
    }

    const requestedPosition = Number.isFinite(index) ? Math.trunc(index) : visible.length;
    const position = Math.max(0, Math.min(visible.length, requestedPosition));
    const nextRow = visible[position];
    const lastRow = visible[visible.length - 1];
    const insertAt = nextRow
      ? sheet.rows.findIndex((row) => row.id === nextRow.id)
      : lastRow
        ? sheet.rows.findIndex((row) => row.id === lastRow.id) + 1
        : sheet.rows.length;
    const row = { id: uid(), cells: {} };
    sheet.rows.splice(insertAt, 0, row);
    if (view.sort) view.sortStale = true;
    this.changed();
    return row;
  }

  reapplySort() {
    if (!this.sheet.view.sort || !this.sheet.view.sortStale) return;
    this.sheet.view.sortStale = false;
    this.changed();
  }

  deleteRow(row) {
    this.sheet.rows = this.sheet.rows.filter((r) => r.id !== row.id);
    this.changed();
  }

  addColumn() {
    const s = this.sheet;
    let n = s.columns.length + 1;
    while (s.columns.some((c) => c.name === 'Column ' + n)) n++;
    s.columns.push({ id: uid(), name: 'Column ' + n, type: 'text' });
    this.changed();
  }

  deleteColumn(col) {
    const s = this.sheet, v = s.view;
    s.columns = s.columns.filter((c) => c.id !== col.id);
    s.rows.forEach((r) => { delete r.cells[col.id]; });
    v.filters = v.filters.filter((f) => f.colId !== col.id);
    if (v.sort && v.sort.colId === col.id) { v.sort = null; v.sortStale = false; }
    if (v.kanbanCol === col.id) v.kanbanCol = null;
    if (v.calendarCol === col.id) v.calendarCol = null;
    this.changed();
  }

  moveColumn(col, delta) {
    const cols = this.sheet.columns;
    const i = cols.findIndex((c) => c.id === col.id), j = i + delta;
    if (j < 0 || j >= cols.length) return;
    [cols[i], cols[j]] = [cols[j], cols[i]];
    this.changed();
  }

  moveColumnTo(sourceId, targetId, after) {
    const cols = this.sheet.columns;
    const from = cols.findIndex((c) => c.id === sourceId);
    const to = cols.findIndex((c) => c.id === targetId);
    if (from < 0 || to < 0 || from === to) return;
    const [column] = cols.splice(from, 1);
    let insertAt = to + (after ? 1 : 0);
    if (from < insertAt) insertAt--;
    cols.splice(insertAt, 0, column);
    this.changed();
  }

  reorderRows(sourceId, targetId, after) {
    const view = this.sheet.view;
    if (view.sort && !view.sortStale) return;
    const visible = Logic.visibleRows(this.sheet);
    const from = visible.findIndex((row) => row.id === sourceId);
    const to = visible.findIndex((row) => row.id === targetId);
    if (from < 0 || to < 0 || from === to) return;
    const ordered = visible.slice();
    const [row] = ordered.splice(from, 1);
    let insertAt = to + (after ? 1 : 0);
    if (from < insertAt) insertAt--;
    ordered.splice(insertAt, 0, row);
    const visibleIds = new Set(visible.map((item) => item.id));
    let index = 0;
    this.sheet.rows = this.sheet.rows.map((item) => visibleIds.has(item.id) ? ordered[index++] : item);
    if (view.sort) view.sortStale = true;
    this.changed();
  }

  changeType(col, nt) {
    if (col.type === nt) return;
    const s = this.sheet, v = s.view, old = col.type;
    const resolve = (t) => {
      const mc = this.app.metadataCache;
      const f = mc && mc.getFirstLinkpathDest ? mc.getFirstLinkpathDest(t, '') : null;
      return f ? f.path : null;
    };
    let lost = 0;
    s.rows.forEach((r) => {
      const before = r.cells[col.id];
      const nv = Logic.convert(before, old, nt, resolve);
      if (!isEmpty(before) && isEmpty(nv)) lost++;
      if (isEmpty(nv)) delete r.cells[col.id]; else r.cells[col.id] = nv;
    });
    col.type = nt;
    if (nt === 'select' || nt === 'list') {
      const set = new Set(col.options || []);
      s.rows.forEach((r) => asList(r.cells[col.id]).forEach((x) => set.add(x)));
      col.options = [...set];
      if (nt === 'select' && col.name.toLowerCase() === 'status' && !col.options.length) {
        col.options = DEFAULT_STATUSES.slice();
        col.optionColors = Object.assign({}, STATUS_COLORS);
      }
    } else {
      delete col.options;
    }
    v.filters = v.filters.filter((f) => f.colId !== col.id);
    if (v.kanbanCol === col.id && nt !== 'select') v.kanbanCol = null;
    if (v.calendarCol === col.id && nt !== 'date') v.calendarCol = null;
    if (lost) new Notice(`${lost} value(s) could not be converted to ${TYPE_LABEL[nt]} and were cleared.`);
    this.changed();
  }

  // openLink(path, e) {
  //   const mc = this.app.metadataCache;
  //   const f = this.app.vault.getAbstractFileByPath(path) || (mc && mc.getFirstLinkpathDest ? mc.getFirstLinkpathDest(path, '') : null);
  //   if (!f || !(f instanceof TFile)) { new Notice(`Note not found: ${path}`); return; }
  //   const mod = e && (e.ctrlKey || e.metaKey);
  //   this.app.workspace.getLeaf(mod ? 'split' : 'tab').openFile(f);
  // }

  async openLink(value, e) {
    const { path, nodeId } = splitLink(value);
    const mc = this.app.metadataCache;
    const f = this.app.vault.getAbstractFileByPath(path) || (mc && mc.getFirstLinkpathDest ? mc.getFirstLinkpathDest(path, '') : null);
    if (!f || !(f instanceof TFile)) { new Notice(`Note not found: ${path}`); return; }
    const leaf = this.app.workspace.getLeaf(e && (e.ctrlKey || e.metaKey) ? 'split' : 'tab');
    await leaf.openFile(f);
    if (nodeId && f.extension === 'canvas') this.focusCanvasNode(leaf, nodeId);
  }

  openInterviewPrep(value, e) {
    const target = String(value || '').trim();
    if (!target) return;
    const scheme = target.match(/^([a-z][a-z\d+.-]*):/i);
    if (scheme) {
      if (['obsidian', 'http', 'https'].includes(scheme[1].toLowerCase())) openExternal(target);
      else new Notice('Prep notes must be a vault path or an Obsidian/http(s) URI.');
      return;
    }
    this.openLink(target, e);
  }

  // Uses undocumented canvas internals. Check these names in the dev console after Obsidian updates.
  focusCanvasNode(leaf, nodeId, tries = 10) {
    const canvas = leaf.view && leaf.view.canvas;
    const node = canvas && canvas.nodes && canvas.nodes.get(nodeId);
    if (!node) {
      if (tries > 0) setTimeout(() => this.focusCanvasNode(leaf, nodeId, tries - 1), 150);
      else new Notice('Canvas card not found. It may have been deleted.');
      return;
    }
    try { canvas.selectOnly(node); canvas.zoomToSelection(); }
    catch (_) { try { canvas.zoomToBbox(node.bounds); } catch (__) { /* canvas still opens */ } }
  }

  rowTitle(row, skipId) {
    const c = this.titleCol(skipId);
    return c ? Logic.cellText(c, row.cells[c.id]) : '';
  }

  websiteDisplayText(row, value) {
    const config = this.sheet.view.config.website;
    if (config && config.roleCompanyLabel === false) return String(value == null ? '' : value);
    const fieldValue = (name) => {
      const col = this.sheet.columns.find((item) => item.name.trim().toLowerCase() === name);
      return col ? Logic.cellText(col, row.cells[col.id]).trim() : '';
    };
    const label = [fieldValue('role'), fieldValue('company')].filter(Boolean).join(' - ');
    return label || String(value == null ? '' : value);
  }

  renderWebsiteCell(host, value, onEdit, displayText) {
    const rawText = String(value == null ? '' : value);
    const url = websiteUrl(value);
    const text = url && displayText ? displayText : rawText;
    const cell = host.createDiv('osheet-website-cell');
    const icon = cell.createSpan('osheet-website-icon');
    setIcon(icon, 'globe');
    const control = url
      ? cell.createEl('a', {
        cls: 'osheet-website-url',
        text: text,
        attr: { href: url, target: '_blank', rel: 'noopener noreferrer', title: text },
      })
      : cell.createEl('button', {
        cls: 'osheet-website-url osheet-website-edit',
        text: text || 'Add URL',
        attr: { type: 'button', 'aria-label': text ? 'Edit invalid Website URL' : 'Add Website URL' },
      });
    on(control, 'click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (url) openExternal(url);
      else onEdit();
    });
    on(control, 'contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onEdit();
    });
    return cell;
  }

  renderCanvasLink(host, row, col, value, onSave) {
    const exists = !!(this.app && this.app.vault && this.app.vault.getAbstractFileByPath(splitLink(value).path));
    const link = host.createEl('a', {
      cls: `osheet-link osheet-canvas-link${exists ? '' : ' is-unresolved'}`,
      attr: { title: String(value) },
    });
    setIcon(link.createSpan('osheet-canvas-icon'), 'file-text');
    link.createSpan({ cls: 'osheet-link-label', text: linkLabel(value) });
    on(link, 'click', (e) => { e.preventDefault(); e.stopPropagation(); this.openLink(value, e); });
    on(link, 'contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.editNoteLink(row, col, value, onSave);
    });
    return link;
  }

  editNoteLink(row, col, value, onSave) {
    new NoteSuggestModal(this.app, (target) => {
      const current = splitLink(value), selected = splitLink(target);
      const initialLabel = current.path === selected.path && current.nodeId === selected.nodeId ? current.displayLabel : '';
      new LinkDisplayModal(this.app, target, initialLabel, onSave).open();
    }).open();
  }

  applicationTitle(row) {
    const valueFor = (name) => {
      const col = this.sheet.columns.find((item) => item.name.trim().toLowerCase() === name);
      return col ? Logic.cellText(col, row.cells[col.id]).trim() : '';
    };
    const role = valueFor('role'), company = valueFor('company');
    return [role, company].filter(Boolean).join(' - ') || this.rowTitle(row) || 'Application';
  }

  calendarTitle(row, dateColumnId) {
    const config = this.sheet.view.config.calendar;
    const template = config && typeof config.titleTemplate === 'string' ? config.titleTemplate.trim() : '';
    const fallback = this.rowTitle(row, dateColumnId) || 'Untitled';
    if (!template) return fallback;
    const title = template.replace(/\[([^\]]+)\]/g, (match, field) => {
      const key = field.trim().toLowerCase();
      const col = this.sheet.columns.find((item) => item.id === field.trim() || item.name.toLowerCase() === key);
      return col && !isEmpty(row.cells[col.id]) ? Logic.cellText(col, row.cells[col.id]) : '';
    }).replace(/\s+/g, ' ').replace(/^[\s\-–—|:]+|[\s\-–—|:]+$/g, '').trim();
    return title || fallback;
  }

  titleCol(skipId) { return this.sheet.columns.find((c) => c.id !== skipId); }

  /* ---- column header menu */

  columnMenu(col, e) {
    const v = this.sheet.view, menu = new Menu();
    menu.addItem((i) => i.setTitle('Rename').setIcon('pencil').onClick(() => {
      new PromptModal(this.app, 'Rename column', col.name, (n) => { n = n.trim(); if (n) { col.name = n; this.changed(); } }).open();
    }));
    menu.addSeparator();
    TYPES.forEach(([k, label]) => menu.addItem((i) => i.setTitle('Type: ' + label).setChecked(col.type === k).onClick(() => this.changeType(col, k))));
    menu.addSeparator();
    const sorted = (dir) => v.sort && v.sort.colId === col.id && v.sort.dir === dir;
    menu.addItem((i) => i.setTitle('Sort ascending').setIcon('arrow-up').setChecked(!!sorted('asc')).onClick(() => { v.sort = { colId: col.id, dir: 'asc' }; v.sortStale = false; this.changed(); }));
    menu.addItem((i) => i.setTitle('Sort descending').setIcon('arrow-down').setChecked(!!sorted('desc')).onClick(() => { v.sort = { colId: col.id, dir: 'desc' }; v.sortStale = false; this.changed(); }));
    if (v.sort && v.sort.colId === col.id) menu.addItem((i) => i.setTitle('Clear sort').onClick(() => { v.sort = null; v.sortStale = false; this.changed(); }));
    menu.addItem((i) => i.setTitle('Filter by this column').setIcon('filter').onClick(() => this.addFilter(col.id)));
    if (isWebsiteColumn(col)) {
      const websiteConfig = v.config.website || {};
      menu.addItem((i) => i.setTitle('Display Role - Company as link text')
        .setChecked(websiteConfig.roleCompanyLabel !== false)
        .onClick(() => {
          v.config.website = Object.assign({}, websiteConfig, {
            roleCompanyLabel: websiteConfig.roleCompanyLabel === false,
          });
          this.changed();
        }));
    }
    if (col.type === 'select' || col.type === 'list') {
      menu.addItem((i) => i.setTitle('Edit options…').setIcon('list').onClick(() => {
        new OptionsModal(this.app, col, (opts) => { col.options = opts; this.changed(); }).open();
      }));
    }
    menu.addSeparator();
    menu.addItem((i) => i.setTitle('Move left').setIcon('arrow-left').onClick(() => this.moveColumn(col, -1)));
    menu.addItem((i) => i.setTitle('Move right').setIcon('arrow-right').onClick(() => this.moveColumn(col, 1)));
    menu.addSeparator();
    menu.addItem((i) => i.setTitle('Delete column').setIcon('trash').onClick(() => {
      new ConfirmModal(this.app, `Delete column “${col.name}” and all its values?`, 'Delete', () => this.deleteColumn(col)).open();
    }));
    menu.showAtMouseEvent(e);
  }

  /* ---- cell editor (used by the table and the row dialog) */

  cellEditor(host, row, col, opts) {
    const commit = (val, lite) => {
      if (isEmpty(val)) delete row.cells[col.id]; else row.cells[col.id] = val;
      opts.onChange(!!lite);
    };
    const draw = () => {
      host.empty();
      const val = row.cells[col.id];
      if (col.type === 'text') {
        const inp = host.createEl('input', { type: 'text', cls: 'osheet-input', value: val == null ? '' : String(val) });
        on(inp, 'change', () => commit(inp.value, true));
      } else if (col.type === 'url') {
        const edit = () => {
          host.empty();
          const box = host.createDiv('osheet-linkcell');
          const inp = box.createEl('input', { type: 'url', cls: 'osheet-input', value: row.cells[col.id] || '', placeholder: 'https://example.com', attr: { 'aria-label': `Website URL for ${col.name}` } });
          const save = () => {
            const entered = inp.value.trim();
            const normalized = websiteUrl(entered);
            if (entered && !normalized) {
              new Notice('Enter a valid website URL using http or https.');
              return;
            }
            commit(normalized, true);
            draw();
          };
          on(inp, 'change', save);
          on(inp, 'keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
          on(box.createEl('button', { text: 'Save', cls: 'osheet-icon-btn' }), 'click', save);
          inp.focus();
        };
        const drawUrl = () => {
          host.empty();
          const value = row.cells[col.id];
          const url = websiteUrl(value);
          if (isWebsiteColumn(col)) {
            if (opts.forceWebsiteEdit) {
              edit();
              return;
            }
            this.renderWebsiteCell(host, value, edit, this.websiteDisplayText(row, value));
            return;
          }
          if (!value) { edit(); return; }
          const box = host.createDiv('osheet-linkcell');
          if (url) {
            const a = box.createEl('a', {
              cls: 'osheet-link',
              text: String(value),
              attr: { href: url, target: '_blank', rel: 'noopener noreferrer', title: String(value) },
            });
            on(a, 'click', (e) => { e.preventDefault(); e.stopPropagation(); openExternal(url); });
          } else {
            box.createSpan({ cls: 'osheet-card-text', text: String(value) });
          }
          on(box.createEl('button', { text: '✎', cls: 'osheet-icon-btn', attr: { 'aria-label': `Edit ${col.name} URL` } }), 'click', edit);
        };
        drawUrl();
      } else if (col.type === 'money') {
        const range = moneyBounds(val);
        const box = host.createDiv('osheet-money-range');
        const min = box.createEl('input', {
          type: 'number',
          cls: 'osheet-input osheet-money-input',
          value: range.min == null ? '' : String(range.min),
          attr: { min: '0', step: '0.01', 'aria-label': `${col.name} minimum NZD`, placeholder: 'Min' },
        });
        box.createSpan({ cls: 'osheet-muted', text: '–' });
        const max = box.createEl('input', {
          type: 'number',
          cls: 'osheet-input osheet-money-input',
          value: range.max == null ? '' : String(range.max),
          attr: { min: '0', step: '0.01', 'aria-label': `${col.name} maximum NZD`, placeholder: 'Max' },
        });
        box.createSpan({ cls: 'osheet-muted osheet-money-currency', text: 'NZD' });
        const note = box.createEl('input', {
          type: 'text',
          cls: 'osheet-input osheet-money-note',
          value: range.note,
          attr: { 'aria-label': `${col.name} note`, placeholder: 'Note' },
        });
        const save = () => {
          const minValue = min.value.trim() ? Number(min.value) : null;
          const maxValue = max.value.trim() ? Number(max.value) : null;
          const noteValue = note.value.trim();
          if ((minValue != null && !Number.isFinite(minValue)) || (maxValue != null && !Number.isFinite(maxValue))) {
            new Notice('Enter valid numeric salary amounts.');
            return;
          }
          if ((minValue != null && minValue < 0) || (maxValue != null && maxValue < 0)) {
            new Notice('Salary amounts must be zero or greater.');
            return;
          }
          if (minValue != null && maxValue != null && minValue > maxValue) {
            new Notice('Minimum salary cannot exceed maximum salary.');
            return;
          }
          commit(minValue == null && maxValue == null && !noteValue
            ? ''
            : { min: minValue, max: maxValue, note: noteValue }, true);
        };
        on(min, 'change', save);
        on(max, 'change', save);
        on(note, 'change', save);
      } else if (col.type === 'date') {
        const inp = host.createEl('input', { type: 'date', cls: 'osheet-input', value: val || '' });
        on(inp, 'change', () => commit(inp.value, true));
      } else if (col.type === 'select') {
        const sel = host.createEl('select', { cls: 'osheet-input osheet-select-cell' });
        sel.createEl('option', { text: '', value: '' });
        const list = (col.options || []).slice();
        if (val && !list.includes(val)) list.push(val);
        list.forEach((o) => {
          const option = sel.createEl('option', { text: o, value: o });
          option.style.color = optionColor(col, o);
        });
        sel.createEl('option', { text: '+ New option…', value: '__new__' });
        sel.value = val || '';
        if (val) sel.style.color = optionColor(col, val);
        on(sel, 'change', () => {
          if (sel.value === '__new__') {
            sel.value = val || '';
            new PromptModal(this.app, 'New option', '', (name) => {
              name = name.trim();
              if (!name) return;
              if (!col.options) col.options = [];
              if (!col.options.includes(name)) col.options.push(name);
              commit(name); draw();
            }).open();
            return;
          }
          commit(sel.value); draw();
        });
      } else if (col.type === 'list') {
        const box = host.createDiv('osheet-chips osheet-clickable');
        const items = asList(val);
        if (!items.length) box.createSpan({ cls: 'osheet-placeholder', text: 'Empty' });
        items.forEach((t) => {
          const chip = box.createSpan({ cls: 'osheet-chip osheet-colored-chip', text: t });
          chip.style.setProperty('--osheet-option-color', optionColor(col, t));
        });
        on(box, 'click', () => new ListModal(this.app, col, items, (vals) => { commit(vals); draw(); }).open());
      } else if (col.type === 'link') {
        const box = host.createDiv('osheet-linkcell');
        if (val) this.renderCanvasLink(box, row, col, val, (link) => { commit(link); draw(); });
        const pick = box.createEl('button', {
          text: val ? '✎' : 'Link…',
          cls: 'osheet-icon-btn',
          attr: { 'aria-label': val ? 'Edit linked note, canvas, or canvas node' : 'Link existing note, canvas, or canvas node' },
        });
        on(pick, 'click', () => this.editNoteLink(row, col, val, (link) => { commit(link); draw(); }));
        if (val) {
          const clr = box.createEl('button', { text: '×', cls: 'osheet-icon-btn', attr: { 'aria-label': 'Clear link' } });
          on(clr, 'click', () => { commit(''); draw(); });
        }
      }
    };
    draw();
  }

  renderValue(host, col, val, row) {
    if (col.type === 'list' || col.type === 'select') {
      asList(val).forEach((t) => {
        const chip = host.createSpan({ cls: 'osheet-chip osheet-colored-chip', text: t });
        chip.style.setProperty('--osheet-option-color', optionColor(col, t));
      });
    } else if (col.type === 'link') {
      this.renderCanvasLink(host, row, col, val, (link) => {
        row.cells[col.id] = link;
        this.changed();
      });
    } else if (col.type === 'url') {
      if (isWebsiteColumn(col)) {
        let websiteCell;
        websiteCell = this.renderWebsiteCell(host, val, () => {
          this.cellEditor(websiteCell, row, col, {
            onChange: (lite) => (lite ? this.lite() : this.changed()),
            forceWebsiteEdit: true,
          });
        }, row ? this.websiteDisplayText(row, val) : '');
        return;
      }
      const url = websiteUrl(val);
      if (!url) {
        host.createSpan({ cls: 'osheet-card-text', text: String(val) });
        return;
      }
      const a = host.createEl('a', { cls: 'osheet-link', text: String(val), attr: { href: url, target: '_blank', rel: 'noopener noreferrer', title: String(val) } });
      on(a, 'click', (e) => { e.preventDefault(); e.stopPropagation(); openExternal(url); });
    } else {
      host.createSpan({ cls: 'osheet-card-text', text: Logic.cellText(col, val) });
    }
  }

  emptyState(host, message, label, fn) {
    const box = host.createDiv('osheet-empty');
    box.createDiv({ text: message });
    on(box.createEl('button', { text: label, cls: 'osheet-btn mod-cta' }), 'click', fn);
  }

  /* ---- table */

  renderTable(host, rows, rowOffset) {
    const s = this.sheet, v = s.view;
    rowOffset = rowOffset || 0;
    const rowReorderingBlocked = !!(v.sort && !v.sortStale);
    const wrap = host.createDiv('osheet-table-wrap');
    const table = wrap.createEl('table', { cls: 'osheet-table' });
    const colgroup = table.createEl('colgroup');
    colgroup.createEl('col').style.width = '56px';
    const columnElements = new Map();
    s.columns.forEach((col) => {
      const el = colgroup.createEl('col');
      el.style.width = `${col.width || (isWebsiteColumn(col) ? 150 : 170)}px`;
      columnElements.set(col.id, el);
    });
    colgroup.createEl('col').style.width = '36px';
    const hr = table.createEl('thead').createEl('tr');
    hr.createEl('th', { cls: 'osheet-rownum' });
    s.columns.forEach((col) => {
      const websiteColumn = isWebsiteColumn(col);
      const minWidth = 80;
      const defaultWidth = websiteColumn ? 150 : 170;
      const th = hr.createEl('th', { cls: `osheet-th${websiteColumn ? ' osheet-th-website' : ''}` });
      th.setAttribute('draggable', 'true');
      const inner = th.createDiv('osheet-th-inner');
      inner.createSpan({ cls: 'osheet-type-icon', text: TYPE_ICON[col.type] });
      inner.createSpan({ cls: 'osheet-th-name', text: col.name });
      if (v.sort && v.sort.colId === col.id) inner.createSpan({ cls: 'osheet-th-flag', text: v.sort.dir === 'desc' ? '↓' : '↑' });
      if (v.sort && v.sortStale && v.sort.colId === col.id) inner.createSpan({ cls: 'osheet-th-flag osheet-sort-stale-flag', text: 'stale' });
      if (v.filters.some((f) => f.colId === col.id)) inner.createSpan({ cls: 'osheet-th-flag', text: 'filtered' });
      on(th, 'click', (e) => {
        if (this.suppressColumnClick) {
          e.preventDefault();
          this.suppressColumnClick = false;
          return;
        }
        this.columnMenu(col, e);
      });
      on(th, 'dragstart', (e) => {
        this.dragColumnId = col.id;
        this.suppressColumnClick = true;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', col.id);
        th.addClass('is-dragging');
      });
      on(th, 'dragover', (e) => {
        if (!this.dragColumnId || this.dragColumnId === col.id) return;
        e.preventDefault();
        const after = e.clientX > th.getBoundingClientRect().left + th.offsetWidth / 2;
        th.toggleClass('is-drop-before', !after);
        th.toggleClass('is-drop-after', after);
      });
      on(th, 'drop', (e) => {
        if (!this.dragColumnId) return;
        e.preventDefault();
        const sourceId = this.dragColumnId;
        const after = e.clientX > th.getBoundingClientRect().left + th.offsetWidth / 2;
        this.dragColumnId = null;
        this.moveColumnTo(sourceId, col.id, after);
      });
      on(th, 'dragend', () => {
        this.dragColumnId = null;
        th.removeClass('is-dragging');
        table.querySelectorAll('.is-drop-before, .is-drop-after').forEach((el) => {
          el.removeClass('is-drop-before');
          el.removeClass('is-drop-after');
        });
        setTimeout(() => { this.suppressColumnClick = false; }, 0);
      });

      const resize = th.createEl('div', {
        cls: 'osheet-resize-handle',
        attr: {
          role: 'separator',
          'aria-orientation': 'vertical',
          'aria-label': `Resize ${col.name} column`,
          'aria-valuemin': String(minWidth),
          'aria-valuemax': '1200',
          'aria-valuenow': String(col.width || defaultWidth),
          tabindex: '0',
          draggable: 'false',
        },
      });
      const setWidth = (width) => {
        col.width = Math.max(minWidth, Math.min(1200, Math.round(width)));
        columnElements.get(col.id).style.width = `${col.width}px`;
        resize.setAttribute('aria-valuenow', String(col.width));
      };
      on(resize, 'dragstart', (e) => { e.preventDefault(); e.stopPropagation(); });
      on(resize, 'pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const startX = e.clientX;
        const startWidth = col.width || defaultWidth;
        resize.setPointerCapture(e.pointerId);
        const move = (event) => setWidth(startWidth + event.clientX - startX);
        const finish = () => {
          resize.removeEventListener('pointermove', move);
          resize.removeEventListener('pointerup', finish);
          resize.removeEventListener('pointercancel', finish);
          this.requestSave();
        };
        resize.addEventListener('pointermove', move);
        resize.addEventListener('pointerup', finish);
        resize.addEventListener('pointercancel', finish);
      });
      on(resize, 'keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        setWidth((col.width || defaultWidth) + (e.key === 'ArrowRight' ? 10 : -10));
        this.requestSave();
      });
    });
    const addTh = hr.createEl('th', { cls: 'osheet-add-col' });
    on(addTh.createEl('button', { text: '+', cls: 'osheet-icon-btn', attr: { 'aria-label': 'Add column' } }), 'click', () => this.addColumn());

    const tb = table.createEl('tbody');
    rows.forEach((row, ri) => {
      const displayIndex = rowOffset + ri;
      const tr = tb.createEl('tr');
      const num = tr.createEl('td', { cls: 'osheet-rownum' });
      num.createSpan({ cls: 'osheet-rownum-n', text: String(displayIndex + 1) });
      const addInsertButton = (index, position, label) => {
        const button = num.createEl('button', {
          text: '+',
          cls: `osheet-icon-btn osheet-row-insert osheet-row-insert-${position}`,
          attr: { 'aria-label': label, title: label, draggable: 'false' },
        });
        on(button, 'click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.insertRowAt(index);
        });
      };
      addInsertButton(displayIndex, 'before', `Insert row before row ${displayIndex + 1}`);
      if (ri === rows.length - 1) addInsertButton(displayIndex + 1, 'after', `Insert row after row ${displayIndex + 1}`);
      const acts = num.createSpan('osheet-row-actions');
      on(acts.createEl('button', { text: '⤢', cls: 'osheet-icon-btn', attr: { 'aria-label': 'Open row' } }), 'click', () => new RowModal(this, row).open());
      const dragHandle = acts.createEl('button', {
        text: '⠿',
        cls: 'osheet-icon-btn osheet-row-drag',
        attr: {
          'aria-label': rowReorderingBlocked ? 'Reapply or clear sorting to reorder rows' : 'Drag to reorder row',
          title: rowReorderingBlocked ? 'Reapply or clear sorting to reorder rows' : 'Drag to reorder row',
          draggable: rowReorderingBlocked ? 'false' : 'true',
        },
      });
      if (rowReorderingBlocked) dragHandle.disabled = true;
      on(dragHandle, 'dragstart', (e) => {
        if (rowReorderingBlocked) { e.preventDefault(); return; }
        this.dragId = row.id;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', row.id);
        tr.addClass('is-dragging');
      });
      on(dragHandle, 'dragend', () => {
        this.dragId = null;
        tr.removeClass('is-dragging');
        tb.querySelectorAll('.is-drop-before, .is-drop-after').forEach((el) => {
          el.removeClass('is-drop-before');
          el.removeClass('is-drop-after');
        });
      });
      on(tr, 'dragover', (e) => {
        if (!this.dragId || rowReorderingBlocked) return;
        e.preventDefault();
        const after = e.clientY > tr.getBoundingClientRect().top + tr.offsetHeight / 2;
        tr.toggleClass('is-drop-before', !after);
        tr.toggleClass('is-drop-after', after);
      });
      on(tr, 'drop', (e) => {
        if (!this.dragId || rowReorderingBlocked) return;
        e.preventDefault();
        const sourceId = this.dragId;
        const after = e.clientY > tr.getBoundingClientRect().top + tr.offsetHeight / 2;
        this.dragId = null;
        this.reorderRows(sourceId, row.id, after);
      });
      on(tr, 'dragleave', (e) => {
        if (!tr.contains(e.relatedTarget)) {
          tr.removeClass('is-drop-before');
          tr.removeClass('is-drop-after');
        }
      });
      on(acts.createEl('button', { text: '×', cls: 'osheet-icon-btn', attr: { 'aria-label': 'Delete row' } }), 'click', () => {
        new ConfirmModal(this.app, 'Delete this row?', 'Delete', () => this.deleteRow(row)).open();
      });
      s.columns.forEach((col) => {
        const td = tr.createEl('td', { cls: `osheet-cell${isWebsiteColumn(col) ? ' osheet-cell-website' : ''}` });
        this.cellEditor(td, row, col, { onChange: (lite) => (lite ? this.lite() : this.changed()) });
      });
      tr.createEl('td', { cls: 'osheet-pad' });
    });
    if (!rows.length) {
      const tr = tb.createEl('tr');
      tr.createEl('td', {
        cls: 'osheet-empty-row',
        attr: { colspan: String(s.columns.length + 2) },
        text: s.rows.length ? 'No rows match the current filters.' : 'No rows yet. Use “+ New” to add one.',
      });
    }
    on(wrap.createEl('button', { text: '+ New row', cls: 'osheet-btn osheet-foot-add' }), 'click', () => this.addRow());

    // Re-apply sort/filter once the user leaves the table, not while tabbing between cells.
    on(wrap, 'focusout', () => {
      if (!this.needsRefresh) return;
      setTimeout(() => {
        if (!this.needsRefresh) return;
        const a = wrap.ownerDocument ? wrap.ownerDocument.activeElement : null;
        if (a && wrap.contains(a)) return;
        this.needsRefresh = false;
        if (this.bodyHost) this.renderBody();
      }, 60);
    });
  }

  /* ---- cards (gallery + kanban) */

  card(host, row, opts) {
    opts = opts || {};
    const s = this.sheet;
    const fields = Array.isArray(opts.fields) ? opts.fields : s.columns;
    const tc = opts.titleCol || (Array.isArray(opts.fields)
      ? fields.find((col) => col.id !== opts.skip)
      : this.titleCol(opts.skip));
    const c = host.createDiv('osheet-card');
    if (opts.draggable) {
      c.setAttribute('draggable', 'true');
      on(c, 'dragstart', (e) => {
        this.dragId = row.id;
        try { e.dataTransfer.setData('text/plain', row.id); } catch (_) { /* ignore */ }
        c.addClass('is-dragging');
      });
      on(c, 'dragend', () => c.removeClass('is-dragging'));
    }
    if (opts.galleryHeader) {
      const header = c.createDiv('osheet-gallery-header');
      if (opts.companyCol) {
        header.createDiv({
          cls: 'osheet-gallery-company',
          text: Logic.cellText(opts.companyCol, row.cells[opts.companyCol.id]) || 'Company not specified',
        });
      }
      if (opts.contactCol && !isEmpty(row.cells[opts.contactCol.id])) {
        const contact = header.createDiv('osheet-gallery-contact');
        contact.createSpan({ cls: 'osheet-card-label', text: opts.contactCol.name + ':' });
        this.renderValue(contact, opts.contactCol, row.cells[opts.contactCol.id], row);
      }
    }
    c.createDiv({ cls: 'osheet-card-title', text: (tc ? Logic.cellText(tc, row.cells[tc.id]) : '') || 'Untitled' });
    fields.forEach((col) => {
      if ((tc && col.id === tc.id) || col.id === opts.skip ||
        (opts.galleryHeader && [opts.companyCol, opts.contactCol].some((headerCol) => headerCol && headerCol.id === col.id))) return;
      const val = row.cells[col.id];
      if (isEmpty(val)) return;
      const line = c.createDiv('osheet-card-field');
      if (opts.labels) line.createSpan({ cls: 'osheet-card-label', text: col.name });
      this.renderValue(line, col, val, row);
    });
    on(c, 'click', () => new RowModal(this, row).open());
    return c;
  }

  renderGallery(host, rows) {
    if (!rows.length) {
      host.createDiv({ cls: 'osheet-empty', text: this.sheet.rows.length ? 'No rows match the current filters.' : 'No rows yet. Use “+ New” to add one.' });
      return;
    }
    const config = this.sheet.view.config.gallery;
    const groupCol = this.sheet.columns.find((c) => c.id === this.sheet.view.galleryCol);
    let galleryCard;
    if (!config) {
      const companyCol = this.sheet.columns.find((col) => col.name.toLowerCase() === 'company');
      const contactCol = this.sheet.columns.find((col) => ['contact', 'contacts'].includes(col.name.toLowerCase()));
      const roleCol = this.sheet.columns.find((col) => col.name.toLowerCase() === 'role');
      galleryCard = { labels: true, titleCol: roleCol, galleryHeader: true, companyCol, contactCol };
    } else {
      const visibleFields = configuredFieldColumns(this.sheet, 'gallery');
      const defaultTitle = defaultViewConfig(this.sheet, 'gallery').titleField;
      const configuredTitle = Object.prototype.hasOwnProperty.call(config, 'titleField') ? config.titleField : defaultTitle;
      const titleCol = this.sheet.columns.find((col) => col.id === configuredTitle) || visibleFields[0];
      const galleryFields = visibleFields.filter((col) => !titleCol || col.id !== titleCol.id);
      galleryCard = { labels: true, titleCol, fields: galleryFields };
    }
    if (!groupCol) {
      const grid = host.createDiv('osheet-gallery');
      rows.forEach((r) => this.card(grid, r, galleryCard));
      return;
    }
    const groups = new Map();
    rows.forEach((row) => {
      const value = Logic.cellText(groupCol, row.cells[groupCol.id]) || 'No value';
      if (!groups.has(value)) groups.set(value, []);
      groups.get(value).push(row);
    });
    groups.forEach((items, title) => {
      const section = host.createDiv('osheet-gallery-group');
      section.createEl('h3', { text: title, cls: 'osheet-gallery-group-title' });
      const grid = section.createDiv('osheet-gallery');
      items.forEach((row) => this.card(grid, row, config ? galleryCard : Object.assign({ skip: groupCol.id }, galleryCard)));
    });
  }

  renderList(host, rows) {
    if (!rows.length) {
      host.createDiv({
        cls: 'osheet-empty',
        text: this.sheet.rows.length ? 'No rows match the current filters.' : 'No rows yet. Use “+ New” to add one.',
      });
      return;
    }

    const renderRows = (parent, items) => {
      const list = parent.createDiv('osheet-list');
      items.forEach((row) => {
        const configured = this.sheet.view.config.list;
        const visibleColumns = configured ? configuredFieldColumns(this.sheet, 'list') : this.sheet.columns;
        const visibleIds = new Set(visibleColumns.map((col) => col.id));
        const card = list.createDiv('osheet-list-row');
        const content = card.createDiv('osheet-list-content');
        const identity = content.createDiv('osheet-list-identity');
        const companyCol = this.sheet.columns.find((col) => col.name.trim().toLowerCase() === 'company' && visibleIds.has(col.id));
        const roleCol = this.sheet.columns.find((col) => col.name.trim().toLowerCase() === 'role' && visibleIds.has(col.id));
        const statusCol = this.sheet.columns.find((col) => col.name.trim().toLowerCase() === 'status' && visibleIds.has(col.id));
        const company = companyCol && Logic.cellText(companyCol, row.cells[companyCol.id]);
        const role = roleCol && Logic.cellText(roleCol, row.cells[roleCol.id]);
        identity.createDiv({ cls: 'osheet-list-company', text: company || role || 'Untitled' });
        if (company && role) {
          identity.createSpan({ cls: 'osheet-list-separator', text: '•' });
          identity.createSpan({ cls: 'osheet-list-role', text: role });
        }
        if (statusCol && !isEmpty(row.cells[statusCol.id])) {
          const status = identity.createDiv('osheet-list-status');
          this.renderValue(status, statusCol, row.cells[statusCol.id], row);
        }

        const details = content.createDiv('osheet-list-details');
        visibleColumns.forEach((col) => {
          if ([companyCol, roleCol, statusCol].some((primary) => primary && primary.id === col.id)) return;
          const value = row.cells[col.id];
          if (isEmpty(value)) return;
          const detail = details.createDiv('osheet-list-detail');
          setIcon(detail.createSpan('osheet-list-detail-icon'), col.type === 'date' ? 'calendar-days' : col.type === 'url' ? 'link' : 'circle');
          detail.createSpan({ cls: 'osheet-list-detail-label', text: `${col.name}:` });
          this.renderValue(detail, col, value, row);
        });
        const actions = card.createDiv('osheet-list-actions');
        const interview = actions.createEl('button', { text: '+ Interview', cls: 'osheet-btn osheet-list-action' });
        on(interview, 'click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          new InterviewModal(this, row).open();
        });
        const contact = actions.createEl('button', { text: '+ Contact', cls: 'osheet-btn osheet-list-action' });
        on(contact, 'click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.addContact(row);
        });
        const more = actions.createEl('button', {
          cls: 'osheet-icon-btn osheet-list-more',
          attr: { type: 'button', 'aria-label': `More actions for ${this.applicationTitle(row)}`, title: 'More actions' },
        });
        setIcon(more, 'more-vertical');
        on(more, 'click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const menu = new Menu();
          menu.addItem((item) => item.setTitle('Open details').setIcon('square-pen').onClick(() => new RowModal(this, row).open()));
          menu.addItem((item) => item.setTitle('Delete row').setIcon('trash').onClick(() => {
            new ConfirmModal(this.app, 'Delete this row?', 'Delete', () => this.deleteRow(row)).open();
          }));
          menu.showAtMouseEvent(e);
        });
        on(card, 'click', () => new RowModal(this, row).open());
        card.setAttribute('tabindex', '0');
        card.setAttribute('role', 'button');
        card.setAttribute('aria-label', `Open ${this.applicationTitle(row)}`);
        on(card, 'keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            new RowModal(this, row).open();
          }
        });
      });
    };

    const groupCol = this.sheet.columns.find((col) => col.id === this.sheet.view.listCol);
    if (!groupCol) {
      renderRows(host, rows);
      return;
    }
    const groups = new Map();
    rows.forEach((row) => {
      const value = Logic.cellText(groupCol, row.cells[groupCol.id]) || 'No value';
      if (!groups.has(value)) groups.set(value, []);
      groups.get(value).push(row);
    });
    groups.forEach((items, title) => {
      const section = host.createDiv('osheet-list-group');
      section.createEl('h3', { cls: 'osheet-list-group-title', text: title });
      renderRows(section, items);
    });
  }

  renderMetrics(host, rows) {
    const sheet = this.sheet;
    const statusCol = metricsColumn(sheet, 'statusColumnId');
    const contactsCol = metricsColumn(sheet, 'contactsColumnId');
    const interviewCol = metricsColumn(sheet, 'interviewColumnId');
    const sourceCol = metricsColumn(sheet, 'sourceColumnId');
    const statusKinds = rows.map((row) => {
      const values = asList(statusCol ? row.cells[statusCol.id] : '');
      return values.map(metricStatusKind).find((kind) => kind !== 'none' && kind !== 'other') || metricStatusKind(values[0]);
    });
    const hasKind = (kind) => statusKinds.filter((value) => value === kind).length;
    const submitted = statusKinds.filter((kind) =>
      ['applied', 'screening', 'interviewing', 'offer', 'accepted', 'rejected', 'withdrawn', 'ghosted'].includes(kind)).length;
    const responses = statusKinds.filter((kind) =>
      ['screening', 'interviewing', 'offer', 'accepted', 'rejected'].includes(kind)).length;
    const activePipeline = statusKinds.filter((kind) =>
      ['inProgress', 'applied', 'screening', 'interviewing', 'offer'].includes(kind)).length;
    const activeOffers = hasKind('offer');
    const acceptedOffers = hasKind('accepted');
    const responseRate = submitted ? Math.round(responses / submitted * 100) : 0;
    const totalContacts = contactsCol ? rows.reduce((total, row) => {
      const value = row.cells[contactsCol.id];
      return total + (contactsCol.type === 'list' ? asList(value).length : (isEmpty(value) ? 0 : 1));
    }, 0) : 0;
    const completedInterviews = interviewCol ? rows.reduce((total, row) => {
      const value = row.cells[interviewCol.id];
      return total + asList(value).filter((entry) => {
        const text = String(entry).trim().toLowerCase();
        return text === 'complete' || text === 'completed';
      }).length;
    }, 0) : null;

    const dashboard = host.createDiv('osheet-metrics-dashboard');
    const heading = dashboard.createDiv('osheet-metrics-heading');
    const intro = heading.createDiv();
    intro.createDiv({ cls: 'osheet-metrics-eyebrow', text: 'SHEET OVERVIEW' });
    intro.createEl('h2', { text: 'Application analytics' });
    intro.createDiv({
      cls: 'osheet-muted',
      text: `${rows.length} of ${sheet.rows.length} applications shown · metrics follow the current filters`,
    });
    const primaryCards = dashboard.createDiv('osheet-metrics-kpis osheet-metrics-primary');
    const secondaryCards = dashboard.createDiv('osheet-metrics-kpis osheet-metrics-secondary');
    const addKpi = (container, label, value, note, icon, tone) => {
      const card = container.createDiv(`osheet-metric-card osheet-metric-card-${tone || 'secondary'}`);
      card.setAttribute('role', 'group');
      card.setAttribute('aria-label', label);
      const top = card.createDiv('osheet-metric-card-top');
      const iconEl = top.createDiv('osheet-metric-icon');
      iconEl.setAttribute('aria-hidden', 'true');
      setIcon(iconEl, icon);
      top.createDiv({ cls: 'osheet-metric-label', text: label });
      card.createDiv({ cls: 'osheet-metric-value', text: String(value) });
      card.createDiv({ cls: 'osheet-metric-note', text: note });
    };
    addKpi(primaryCards, 'Total Applications', rows.length, 'Across the current view', 'briefcase', 'primary');
    addKpi(primaryCards, 'Submitted', submitted, 'Applied or progressed beyond application', 'send', 'primary');
    addKpi(primaryCards, 'Active Pipeline', activePipeline, 'In Progress through active Offer', 'activity', 'primary');
    addKpi(primaryCards, 'Response Rate', `${responseRate}%`, `${responses} responses / ${submitted} submitted`, 'message-circle', 'primary');
    addKpi(secondaryCards, 'ToDo', hasKind('todo'), 'Saved for a future application', 'bookmark', 'secondary');
    addKpi(secondaryCards, 'In Progress', hasKind('inProgress'), 'Preparation not yet submitted', 'clock-3', 'secondary');
    addKpi(secondaryCards, 'Active Offers', activeOffers, 'Applications currently at Offer', 'badge-dollar-sign', 'secondary');
    addKpi(secondaryCards, 'Offers Accepted', acceptedOffers, 'Applications marked Accepted', 'circle-check', 'secondary');
    addKpi(secondaryCards, 'Total Contacts', totalContacts, contactsCol ? `From ${contactsCol.name}` : 'Map a Contacts field to include this metric', 'users', 'secondary');
    addKpi(secondaryCards, 'Interviews Completed', completedInterviews == null ? '—' : completedInterviews,
      interviewCol ? `Completed values in ${interviewCol.name}` : 'Map an interview completion field to include this metric',
      'calendar-check', 'secondary');

    const statusCounts = new Map();
    rows.forEach((row) => {
      const raw = statusCol ? row.cells[statusCol.id] : '';
      const value = asList(raw)[0] || 'No status';
      statusCounts.set(value, (statusCounts.get(value) || 0) + 1);
    });
    const section = dashboard.createDiv('osheet-metrics-section osheet-metrics-status-panel');
    const sectionHead = section.createDiv('osheet-metrics-section-head');
    const sectionTitle = sectionHead.createDiv();
    sectionTitle.createEl('h3', { text: 'Pipeline by status' });
    sectionTitle.createDiv({ cls: 'osheet-muted', text: statusCol ? `Grouped by ${statusCol.name}` : 'Map a status field to summarize your pipeline.' });
    const statusList = section.createDiv('osheet-metric-status-list');
    if (!statusCounts.size) statusList.createDiv({ cls: 'osheet-muted', text: 'No applications match the current filters.' });
    [...statusCounts.entries()].sort((a, b) => b[1] - a[1]).forEach(([status, count]) => {
      const line = statusList.createDiv('osheet-metric-status');
      const label = line.createSpan({ text: status });
      const color = statusCol ? optionColor(statusCol, status) : '#94a3b8';
      label.style.setProperty('--osheet-option-color', color);
      line.createDiv('osheet-metric-track').createDiv('osheet-metric-fill')
        .setCssStyles({ width: `${rows.length ? count / rows.length * 100 : 0}%`, backgroundColor: color });
      line.createSpan({ text: `${count} · ${rows.length ? Math.round(count / rows.length * 100) : 0}%`, cls: 'osheet-muted' });
    });

    const chart = dashboard.createDiv('osheet-metrics-section osheet-metrics-flow-panel');
    const chartHead = chart.createDiv('osheet-metrics-section-head');
    chartHead.createDiv({ cls: 'osheet-metrics-section-title', text: 'Application flow' });
    chartHead.createDiv({ cls: 'osheet-muted', text: `${sourceCol ? sourceCol.name : 'All applications'} → ${statusCol ? statusCol.name : 'Status'}` });
    this.renderSheetSankey(chart, rows, sourceCol, statusCol);
  }

  renderSheetSankey(host, rows, sourceCol, statusCol) {
    if (!rows.length) {
      host.createDiv({ cls: 'osheet-muted', text: 'No application flow data available.' });
      return;
    }
    const counts = new Map();
    rows.forEach((row) => {
      const source = String(sourceCol ? row.cells[sourceCol.id] || '' : '').trim() || 'All applications';
      const status = String(statusCol ? row.cells[statusCol.id] || '' : '').trim() || 'No status';
      const key = `${source}\u0000${status}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    const sourceCounts = new Map(), statusCounts = new Map();
    counts.forEach((count, key) => {
      const [source, status] = key.split('\u0000');
      sourceCounts.set(source, (sourceCounts.get(source) || 0) + count);
      statusCounts.set(status, (statusCounts.get(status) || 0) + count);
    });
    const topSources = [...sourceCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 7).map(([name]) => name);
    const sources = [...topSources];
    const otherCount = [...sourceCounts.entries()].reduce((sum, [name, count]) => sum + (topSources.includes(name) ? 0 : count), 0);
    if (otherCount) sources.push('Other sources');
    const displayedSourceCounts = new Map(topSources.map((name) => [name, sourceCounts.get(name)]));
    if (otherCount) displayedSourceCounts.set('Other sources', otherCount);
    const statuses = [...statusCounts.keys()];
    const height = Math.max(220, Math.max(sources.length, statuses.length) * 42 + 32);
    const width = 900, nodeW = 14, leftX = 12, rightX = width - nodeW - 12;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Sankey diagram from application source to status');
    svg.classList.add('osheet-sankey');
    const sourceY = new Map(sources.map((name, i) => [name, 20 + i * (height - 50) / Math.max(1, sources.length)]));
    const statusY = new Map(statuses.map((name, i) => [name, 20 + i * (height - 50) / Math.max(1, statuses.length)]));
    const maxCount = Math.max(...counts.values());
    counts.forEach((count, key) => {
      const [source, status] = key.split('\u0000');
      const sourceName = topSources.includes(source) ? source : 'Other sources';
      const y1 = sourceY.get(sourceName) + 7, y2 = statusY.get(status) + 7;
      const path = document.createElementNS(svg.namespaceURI, 'path');
      path.setAttribute('d', `M ${leftX + nodeW} ${y1} C ${width * .38} ${y1}, ${width * .62} ${y2}, ${rightX} ${y2}`);
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', statusCol ? optionColor(statusCol, status) : '#64748b');
      path.setAttribute('stroke-opacity', '.38');
      path.setAttribute('stroke-width', String(Math.max(2, count / maxCount * 14)));
      const title = document.createElementNS(svg.namespaceURI, 'title');
      title.textContent = `${source} → ${status}: ${count}`;
      path.appendChild(title);
      svg.appendChild(path);
    });
    const addNodes = (names, positions, x, totals, colors, anchor) => names.forEach((name) => {
      const y = positions.get(name);
      const rect = document.createElementNS(svg.namespaceURI, 'rect');
      rect.setAttribute('x', String(x)); rect.setAttribute('y', String(y)); rect.setAttribute('width', String(nodeW)); rect.setAttribute('height', '14');
      rect.setAttribute('fill', colors(name));
      svg.appendChild(rect);
      const text = document.createElementNS(svg.namespaceURI, 'text');
      text.setAttribute('x', String(anchor === 'start' ? x + nodeW + 7 : x - 7)); text.setAttribute('y', String(y + 11));
      text.setAttribute('text-anchor', anchor); text.textContent = `${name} (${totals.get(name) || 0})`;
      svg.appendChild(text);
    });
    addNodes(sources, sourceY, leftX, displayedSourceCounts, (name) => COLOR_PALETTE[sources.indexOf(name) % COLOR_PALETTE.length], 'start');
    const displayedStatusCounts = new Map(statusCounts);
    addNodes(statuses, statusY, rightX, displayedStatusCounts, (name) => statusCol ? optionColor(statusCol, name) : '#64748b', 'end');
    host.appendChild(svg);
  }

  /* ---- kanban */

  renderKanban(host, rows) {
    const s = this.sheet, v = s.view;
    const selCols = s.columns.filter((c) => c.type === 'select');
    const gc = selCols.find((c) => c.id === v.kanbanCol) || selCols[0];
    if (!gc) {
      this.emptyState(host, 'Kanban groups cards by a “List (single)” column, and there is none yet.', 'Add a Status column', () => {
        const c = { id: uid(), name: 'Status', type: 'select', options: DEFAULT_STATUSES.slice(), optionColors: Object.assign({}, STATUS_COLORS) };
        s.columns.push(c); v.kanbanCol = c.id; this.changed();
      });
      return;
    }
    if (!gc.options) gc.options = [];
    const lanes = gc.options.map((o) => ({ key: o, title: o, rows: [] }));
    const byKey = new Map(lanes.map((l) => [l.key, l]));
    const none = { key: null, title: 'No value', rows: [] };
    rows.forEach((r) => {
      const val = r.cells[gc.id];
      if (isEmpty(val)) { none.rows.push(r); return; }
      let l = byKey.get(val);
      if (!l) { l = { key: val, title: String(val), rows: [] }; lanes.push(l); byKey.set(val, l); }
      l.rows.push(r);
    });
    if (none.rows.length || !lanes.length) lanes.push(none);

    const board = host.createDiv('osheet-board');
    lanes.forEach((l) => {
      const lane = board.createDiv('osheet-lane');
      const head = lane.createDiv('osheet-lane-head');
      head.createSpan({ cls: 'osheet-lane-title', text: l.title });
      if (l.key !== null) head.style.setProperty('--osheet-option-color', optionColor(gc, l.key));
      head.createSpan({ cls: 'osheet-count', text: String(l.rows.length) });
      const list = lane.createDiv('osheet-lane-list');
      on(list, 'dragover', (e) => { e.preventDefault(); list.addClass('is-over'); });
      on(list, 'dragleave', () => list.removeClass('is-over'));
      on(list, 'drop', (e) => {
        e.preventDefault();
        const row = s.rows.find((r) => r.id === this.dragId);
        this.dragId = null;
        if (!row) return;
        if (l.key === null) delete row.cells[gc.id]; else row.cells[gc.id] = l.key;
        this.changed();
      });
      l.rows.forEach((r) => this.card(list, r, { fields: configuredFieldColumns(s, 'kanban'), draggable: true }));
      on(lane.createEl('button', { text: '+ New', cls: 'osheet-lane-add' }), 'click', () => {
        this.addRow(l.key === null ? {} : { [gc.id]: l.key }, true);
      });
    });
    const addLane = board.createDiv('osheet-lane osheet-lane-new');
    on(addLane.createEl('button', { text: '+ Add group', cls: 'osheet-lane-add' }), 'click', () => {
      new PromptModal(this.app, 'New group', '', (name) => {
        name = name.trim();
        if (name && !gc.options.includes(name)) { gc.options.push(name); this.changed(); }
      }).open();
    });
  }

  /* ---- calendar */

  calendarEligibleRows(rows) {
    const statusCol = metricsColumn(this.sheet, 'statusColumnId');
    if (!statusCol) return [];
    return rows.filter((row) => {
      const status = Logic.cellText(statusCol, row.cells[statusCol.id]).trim().toLowerCase();
      return status === 'applied' || status === 'interviewing';
    });
  }

  renderCalendar(host, rows) {
    const s = this.sheet;
    rows = this.calendarEligibleRows(rows);
    const dateAppliedCol = s.columns.find((col) => col.name.trim().toLowerCase() === 'date applied');
    const interviewDateCol = s.columns.find((col) => col.name.trim().toLowerCase() === 'interview date');
    const addressCol = s.columns.find((col) => col.name.trim().toLowerCase() === 'address');
    const roleCol = s.columns.find((col) => col.name.trim().toLowerCase() === 'role');
    const companyCol = s.columns.find((col) => col.name.trim().toLowerCase() === 'company');
    const statusCol = metricsColumn(s, 'statusColumnId');
    const hasInterviewDate = rows.some((row) => {
      const status = statusCol ? Logic.cellText(statusCol, row.cells[statusCol.id]).trim().toLowerCase() : '';
      return status === 'interviewing' && (
        (Array.isArray(row.interviews) && row.interviews.some((interview) => Number.isFinite(new Date(interview.dateTime).getTime()))) ||
        (interviewDateCol && !!parseDate(row.cells[interviewDateCol.id]))
      );
    });
    if (!dateAppliedCol && !interviewDateCol && !hasInterviewDate) {
      host.createDiv({ cls: 'osheet-empty', text: 'Calendar events need Date Applied or Interview Date values.' });
      return;
    }

    const valueFor = (row, col) => col ? Logic.cellText(col, row.cells[col.id]).trim() : '';
    const renderItem = (container, entry) => {
      const { row, interview, kind, timeValue } = entry;
      const isInterview = kind === 'interview';
      const identity = [valueFor(row, roleCol), valueFor(row, companyCol)].filter(Boolean).join(`\n`);
      const address = isInterview
        ? (String(interview && interview.address || '').trim() || valueFor(row, addressCol))
        : '';
      const time = isInterview && timeValue && /T\d{2}:\d{2}/.test(timeValue)
        ? interviewDateTimeLabel(timeValue, false)
        : '';
      const item = container.createDiv('osheet-cal-item' + (isInterview ? ' osheet-cal-interview' : ''));
      item.setAttribute('role', 'group');
      item.setAttribute('tabindex', '0');
      item.setAttribute('aria-label', `${isInterview ? 'Interview' : 'Applied'}: ${identity || 'Application'}${time ? `, ${time}` : ''}${address ? `, ${address}` : ''}`);
      item.createDiv({ cls: 'osheet-cal-event-kind', text: isInterview ? 'Interview' : 'Applied' });
      item.createDiv({ cls: 'osheet-cal-item-title', text: identity });
      if (isInterview && time) item.createDiv({ cls: 'osheet-interview-meta', text: time });
      if (isInterview && address) item.createDiv({ cls: 'osheet-interview-meta', text: address });
      on(item, 'click', () => new RowModal(this, row).open());
      on(item, 'keydown', (e) => {
        if (e.target === item && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          new RowModal(this, row).open();
        }
      });
    };
    if (!this.calMonth) { const n = new Date(); this.calMonth = { y: n.getFullYear(), m: n.getMonth() }; }
    const { y, m } = this.calMonth;
    const go = (delta) => { const d = new Date(y, m + delta, 1); this.calMonth = { y: d.getFullYear(), m: d.getMonth() }; this.renderBody(); };

    const nav = host.createDiv('osheet-cal-nav');
    on(nav.createEl('button', { text: '‹', cls: 'osheet-btn', attr: { 'aria-label': 'Previous month' } }), 'click', () => go(-1));
    on(nav.createEl('button', { text: 'Today', cls: 'osheet-btn' }), 'click', () => { this.calMonth = null; this.renderBody(); });
    on(nav.createEl('button', { text: '›', cls: 'osheet-btn', attr: { 'aria-label': 'Next month' } }), 'click', () => go(1));
    nav.createSpan({ cls: 'osheet-cal-title', text: `${MONTHS[m]} ${y}` });

    const ws = Number(this.plugin.settings.weekStart) || 0;
    const grid = host.createDiv('osheet-cal');
    for (let i = 0; i < 7; i++) grid.createDiv({ cls: 'osheet-cal-dow', text: DAYS[(ws + i) % 7] });

    const offset = (new Date(y, m, 1).getDay() - ws + 7) % 7;
    const dim = new Date(y, m + 1, 0).getDate();
    const weeks = Math.ceil((offset + dim) / 7);

    const byDate = new Map();
    const addToDate = (key, entry) => {
      if (!byDate.has(key)) byDate.set(key, []);
      byDate.get(key).push(entry);
    };
    rows.forEach((r) => {
      const status = statusCol ? Logic.cellText(statusCol, r.cells[statusCol.id]).trim().toLowerCase() : '';
      if (status === 'applied') {
        const appliedDate = dateAppliedCol ? parseDate(r.cells[dateAppliedCol.id]) : '';
        if (appliedDate) addToDate(appliedDate, { row: r, kind: 'applied' });
        return;
      }
      const interviews = (Array.isArray(r.interviews) ? r.interviews : []).filter((interview) =>
        Number.isFinite(new Date(interview.dateTime).getTime()));
      interviews.forEach((interview) => {
        const date = new Date(interview.dateTime);
        addToDate(ymd(date), { row: r, kind: 'interview', interview, timeValue: interview.dateTime });
      });
      if (!interviews.length && interviewDateCol) {
        const interviewDate = parseDate(r.cells[interviewDateCol.id]);
        if (interviewDate) addToDate(interviewDate, {
          row: r,
          kind: 'interview',
          interview: null,
          timeValue: String(r.cells[interviewDateCol.id] || ''),
        });
      }
    });

    const today = ymd(new Date());
    for (let i = 0; i < weeks * 7; i++) {
      const d = new Date(y, m, 1 - offset + i);
      const key = ymd(d);
      const cell = grid.createDiv('osheet-cal-day' + (d.getMonth() !== m ? ' is-other' : '') + (key === today ? ' is-today' : ''));
      const top = cell.createDiv('osheet-cal-daytop');
      top.createSpan({ cls: 'osheet-cal-num', text: String(d.getDate()) });
      if (dateAppliedCol) {
        on(top.createEl('button', { text: '+', cls: 'osheet-icon-btn osheet-cal-add', attr: { 'aria-label': 'Add on this day' } }), 'click', () => {
          const statusCol = metricsColumn(s, 'statusColumnId');
          const values = { [dateAppliedCol.id]: key };
          if (statusCol) values[statusCol.id] = 'Applied';
          this.addRow(values, true);
        });
      }
      (byDate.get(key) || []).forEach((entry) => renderItem(cell, entry));
    }
  }
}

/* ----------------------------------------------------------------- settings */

class SheetSettingTab extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl)
      .setName('Week starts on')
      .setDesc('Used by the calendar view.')
      .addDropdown((d) => d
        .addOption('1', 'Monday')
        .addOption('0', 'Sunday')
        .addOption('6', 'Saturday')
        .setValue(String(this.plugin.settings.weekStart))
        .onChange(async (val) => {
          this.plugin.settings.weekStart = Number(val);
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        }));
  }
}

/* ------------------------------------------------------------------- plugin */

class SheetViewsPlugin extends Plugin {
  async onload() {
    const saved = await this.loadData();
    this.settings = Object.assign({ weekStart: 1 }, saved || {});

    this.registerView(VIEW_TYPE, (leaf) => new SheetView(leaf, this));
    this.registerExtensions([EXT], VIEW_TYPE);

    this.addRibbonIcon('table', 'Open job application tracker', () => this.openSheet());
    this.addCommand({ id: 'open-job-application-tracker', name: 'Open job application tracker', callback: () => this.openSheet() });
    this.registerEvent(this.app.workspace.on('file-menu', (menu, file) => {
      if (file && Array.isArray(file.children)) {
        menu.addItem((i) => i.setTitle('Open job application tracker').setIcon('table').onClick(() => this.openSheet()));
      }
    }));
    this.registerEvent(this.app.vault.on('rename', (file, oldPath) => this.onRename(file, oldPath)));
    this.addSettingTab(new SheetSettingTab(this.app, this));
  }

  async saveSettings() { await this.saveData(this.settings); }

  refreshViews() {
    this.app.workspace.getLeavesOfType(VIEW_TYPE).forEach((l) => { if (l.view && l.view.render) l.view.render(); });
  }

  async openSheet() {
    let file = this.app.vault.getAbstractFileByPath(SINGLETON_SHEET_PATH);
    if (file && !(file instanceof TFile)) {
      new Notice(`Cannot open ${SINGLETON_SHEET_PATH}: a folder already uses that path.`);
      return;
    }
    if (!file) file = await this.app.vault.create(SINGLETON_SHEET_PATH, JSON.stringify(blankSheet(), null, 2));

    const workspace = this.app.workspace;
    const existingLeaf = workspace.getLeavesOfType(VIEW_TYPE).find((leaf) => leaf.view && leaf.view.file && leaf.view.file.path === file.path);
    if (existingLeaf) {
      workspace.setActiveLeaf(existingLeaf, { focus: true });
      return;
    }
    await workspace.getLeaf(true).openFile(file);
  }

  // Keep "Obsidian link" cells pointing at the right file when notes are renamed or moved.
  async onRename(file, oldPath) {
    if (file.extension === EXT) return;
    const remap = (p) => {
      if (p === oldPath) return file.path;
      if (typeof p === 'string' && p.startsWith(oldPath + '/')) return file.path + p.slice(oldPath.length);
      return p;
    };
    const open = new Map();
    this.app.workspace.getLeavesOfType(VIEW_TYPE).forEach((l) => {
      const v = l.view;
      if (v && v.file && v.sheet) open.set(v.file.path, v);
    });
    for (const f of this.app.vault.getFiles()) {
      if (f.extension !== EXT) continue;
      const v = open.get(f.path);
      if (v) {
        if (Logic.remapLinks(v.sheet, remap)) { v.requestSave(); v.render(); }
        continue;
      }
      try {
        const sheet = Logic.parse(await this.app.vault.read(f));
        if (Logic.remapLinks(sheet, remap)) await this.app.vault.modify(f, JSON.stringify(sheet, null, 2));
      } catch (e) {
        console.warn('Sheet Views: could not update links in', f.path, e);
      }
    }
  }
}

module.exports = SheetViewsPlugin;
module.exports._internals = {
  Logic, SheetView, RowModal, InterviewModal, ViewConfigModal, MetricsConfigModal, CsvImportModal, blankSheet, VIEWS, optionColor, splitLink, makeLink,
  parseCsvText, serializeCsv, prepareCsvImport, encodeCsvList, decodeCsvList,
  defaultViewConfig, configuredFieldColumns, configuredDatePriority,
};