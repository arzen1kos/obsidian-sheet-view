'use strict';

const assert = require('node:assert/strict');
const Module = require('node:module');
const test = require('node:test');

class ObsidianStub {}
class MenuStub {
  constructor() {
    this.items = [];
    obsidian.createdMenus.push(this);
  }
  addItem(callback) {
    const item = {
      setTitle(title) { this.title = title; return this; },
      setIcon() { return this; },
      setChecked(checked) { this.checked = checked; return this; },
      onClick(handler) { this.handler = handler; return this; },
    };
    callback(item);
    this.items.push(item);
    return this;
  }
  addSeparator() {}
  showAtMouseEvent() {}
}
const obsidian = {
  Plugin: ObsidianStub,
  TextFileView: ObsidianStub,
  Modal: ObsidianStub,
  Menu: MenuStub,
  Notice: ObsidianStub,
  FuzzySuggestModal: ObsidianStub,
  PluginSettingTab: ObsidianStub,
  Setting: ObsidianStub,
  TFile: ObsidianStub,
  createdMenus: [],
  setIcon(element, iconId) { element.iconId = iconId; },
  openExternal(url) { obsidian.openedExternal = url; },
};

const originalLoad = Module._load;
let plugin;
Module._load = function (request, parent, isMain) {
  if (request === 'obsidian') return obsidian;
  return originalLoad.call(this, request, parent, isMain);
};
try {
  plugin = require('../main.js');
} finally {
  Module._load = originalLoad;
}

const {
  Logic, SheetView, InterviewModal, CsvImportModal, ViewConfigModal,
  parseCsvText, serializeCsv, prepareCsvImport, encodeCsvList, decodeCsvList, splitLink, makeLink,
} = plugin._internals;

function makeSheet(rows, options) {
  options = options || {};
  return Logic.normalize({
    columns: [{ id: 'name', name: 'Name', type: 'text' }],
    rows,
    view: {
      type: 'table',
      filters: options.filters || [],
      sort: { colId: 'name', dir: 'asc' },
      sortStale: !!options.sortStale,
    },
  });
}

function makeView(sheet) {
  const view = Object.create(SheetView.prototype);
  view.sheet = sheet;
  view.changeCount = 0;
  view.changed = () => { view.changeCount++; };
  return view;
}

function row(id, name) {
  return { id, cells: { name } };
}

class FakeElement {
  constructor(tag, options) {
    options = options || {};
    this.tag = tag;
    this.children = [];
    this.attributes = Object.assign({}, options.attr || {});
    this.className = options.cls || '';
    this.textContent = options.text || '';
    this.listeners = {};
    this.value = options.value || '';
    this.checked = !!options.checked;
    this.style = { setProperty() {} };
  }

  createDiv(options) { return this.createEl('div', typeof options === 'string' ? { cls: options } : options); }
  createSpan(options) { return this.createEl('span', typeof options === 'string' ? { cls: options } : options); }
  empty() { this.children = []; this.textContent = ''; }
  createEl(tag, options) {
    const child = new FakeElement(tag, options);
    this.children.push(child);
    return child;
  }
  addEventListener(event, callback) { this.listeners[event] = callback; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addClass(name) { this.className += ` ${name}`; }
  focus() { this.focused = true; }
  setCssStyles(styles) { Object.assign(this.style, styles); return this; }
  findAll(className) {
    return this.children.flatMap((child) => [
      ...(child.className.split(/\s+/).includes(className) ? [child] : []),
      ...child.findAll(className),
    ]);
  }
  text() { return this.textContent + this.children.map((child) => child.text()).join(''); }
}

test('pagination slices filtered rows and clamps the current page', () => {
  const rows = Array.from({ length: 60 }, (_, index) =>
    row(`row-${index}`, index % 2 === 0 ? `Keep ${index}` : `Skip ${index}`));
  const sheet = Logic.normalize({
    columns: [{ id: 'name', name: 'Name', type: 'text' }],
    rows,
    view: {
      type: 'table',
      filters: [{ colId: 'name', op: 'contains', value: 'Keep' }],
      sort: null,
      pageSize: 10,
    },
  });
  const view = makeView(sheet);
  view.bodyHost = new FakeElement('div');
  view.paginationHost = new FakeElement('div');
  view.currentPage = 100;
  let displayedRows, displayedOffset, pagination;
  view.renderTable = (host, pageRows, offset) => {
    displayedRows = pageRows;
    displayedOffset = offset;
  };
  const renderPagination = view.renderPagination;
  view.renderPagination = (host, page) => {
    pagination = page;
    renderPagination.call(view, host, page);
  };

  view.renderBody();

  assert.equal(pagination.total, 30);
  assert.equal(pagination.page, 2);
  assert.equal(pagination.pageCount, 3);
  assert.equal(displayedOffset, 20);
  assert.deepEqual(displayedRows.map((item) => item.id), Array.from({ length: 10 }, (_, index) => `row-${40 + index * 2}`));
  assert.equal(view.bodyHost.findAll('osheet-pagination').length, 0);
  assert.equal(view.paginationHost.findAll('osheet-pagination').length, 1);
  assert.equal(Logic.normalize({ columns: [], rows: [] }).view.pageSize, 25);
});

test('pagination controls save the selected page size and return to the first page', () => {
  const sheet = Logic.normalize({ columns: [], rows: [] });
  const view = makeView(sheet);
  view.currentPage = 2;
  const host = new FakeElement('div');

  view.renderPagination(host, {
    startIndex: 50,
    endIndex: 60,
    total: 60,
    page: 2,
    pageSize: 25,
    pageCount: 3,
  });

  assert.ok(host.text().includes('Showing 51–60 of 60'));
  const sizeSelect = host.findAll('osheet-pagination-size')[0];
  sizeSelect.value = '50';
  sizeSelect.listeners.change();
  assert.equal(sheet.view.pageSize, 50);
  assert.equal(view.currentPage, 0);
  assert.equal(view.changeCount, 1);
});

test('Website columns use the standard minimum width and remain resizable', () => {
  const sheet = Logic.normalize({
    columns: [
      { id: 'website', name: 'Website', type: 'url', width: 40 },
      { id: 'other-url', name: 'Other URL', type: 'url', width: 40 },
    ],
    rows: [],
  });
  const view = makeView(sheet);
  const host = new FakeElement('div');

  view.renderTable(host, []);

  assert.deepEqual(sheet.columns.map((col) => col.width), [80, 80]);
  assert.deepEqual(host.findAll('osheet-resize-handle').map((handle) => handle.attributes['aria-valuemin']), ['80', '80']);
});

test('inserting between sorted rows materializes the displayed order and marks sort stale', () => {
  const sheet = makeSheet([row('b', 'B'), row('a', 'A')]);
  const view = makeView(sheet);

  const inserted = view.insertRowAt(1);

  assert.deepEqual(sheet.rows.map((item) => item.id), ['a', inserted.id, 'b']);
  assert.equal(sheet.view.sortStale, true);
  assert.deepEqual(Logic.visibleRows(sheet).map((item) => item.id), ['a', inserted.id, 'b']);
});

test('insertion preserves filtered-out rows while placing the new row in the selected visible position', () => {
  const sheet = makeSheet(
    [row('b', 'B'), row('hidden-1', 'Hidden 1'), row('a', 'A'), row('hidden-2', 'Hidden 2')],
    { filters: [{ colId: 'name', op: 'not_contains', value: 'hidden' }] },
  );
  const view = makeView(sheet);

  const inserted = view.insertRowAt(1);

  assert.deepEqual(sheet.rows.map((item) => item.id), ['a', 'hidden-1', inserted.id, 'b', 'hidden-2']);
  assert.deepEqual(Logic.visibleRows(sheet).map((item) => item.id), ['a', inserted.id, 'b']);
});

test('stale sort state and manual row order survive sheet parsing', () => {
  const sheet = makeSheet([row('b', 'B'), row('a', 'A')], { sortStale: true });
  const restored = Logic.parse(JSON.stringify(sheet));

  assert.equal(restored.view.sortStale, true);
  assert.deepEqual(Logic.visibleRows(restored).map((item) => item.id), ['b', 'a']);
});

test('reapplying sort clears stale state and restores sorted display order', () => {
  const sheet = makeSheet([row('b', 'B'), row('a', 'A')], { sortStale: true });
  const view = makeView(sheet);

  view.reapplySort();

  assert.equal(sheet.view.sortStale, false);
  assert.deepEqual(Logic.visibleRows(sheet).map((item) => item.id), ['a', 'b']);
  assert.equal(view.changeCount, 1);
});

test('row reordering is allowed while sort is stale and retains filtered row slots', () => {
  const sheet = makeSheet(
    [row('a', 'A'), row('hidden', 'Hidden'), row('b', 'B')],
    { filters: [{ colId: 'name', op: 'not_contains', value: 'hidden' }], sortStale: true },
  );
  const view = makeView(sheet);

  view.reorderRows('b', 'a', false);

  assert.deepEqual(sheet.rows.map((item) => item.id), ['b', 'hidden', 'a']);
  assert.deepEqual(Logic.visibleRows(sheet).map((item) => item.id), ['b', 'a']);
});

test('view switcher uses icon buttons with accessible labels and selected state', () => {
  const sheet = makeSheet([]);
  const view = makeView(sheet);
  view.showFilters = false;
  const root = new FakeElement('div');

  view.renderToolbar(root);

  const tabs = root.findAll('osheet-tab');
  assert.deepEqual(tabs.map((tab) => tab.attributes['aria-label']), ['Table', 'Gallery', 'Kanban', 'List', 'Calendar', 'Metrics']);
  assert.deepEqual(tabs.map((tab) => tab.attributes['aria-pressed']), ['true', 'false', 'false', 'false', 'false', 'false']);
  assert.deepEqual(tabs.map((tab) => tab.iconId), ['table', 'image', 'columns', 'list', 'calendar', 'bar-chart-3']);
  assert.ok(tabs.every((tab) => tab.attributes.title === tab.attributes['aria-label']));
});

test('Metrics view exposes an accessible field-mapping control', () => {
  const sheet = makeSheet([]);
  sheet.view.type = 'metrics';
  const view = makeView(sheet);
  const host = new FakeElement('div');

  view.renderToolbar(host);

  const configure = host.findAll('osheet-toolbar-icon').find((button) => button.attributes['aria-label'] === 'Configure metrics field mappings');
  assert.ok(configure);
  assert.equal(configure.iconId, 'settings-2');
  assert.equal(configure.text(), '');
});

test('List view has icon toolbar controls and exposes interview/contact actions on rows', () => {
  const sheet = Logic.normalize({
    columns: [
      { id: 'company', name: 'Company', type: 'text' },
      { id: 'role', name: 'Role', type: 'text' },
      { id: 'status', name: 'Status', type: 'select', options: ['Applied'] },
      { id: 'contacts', name: 'Contacts', type: 'text' },
      { id: 'location', name: 'Location', type: 'text' },
    ],
    rows: [{ id: 'application', cells: { company: 'Acme', role: 'Engineer', status: 'Applied', location: 'Auckland' } }],
    view: { type: 'list' },
  });
  const view = makeView(sheet);
  const toolbar = new FakeElement('div');
  view.renderToolbar(toolbar);

  const controls = toolbar.findAll('osheet-toolbar-icon');
  assert.deepEqual(controls.map((button) => button.iconId), ['layers', 'settings-2', 'arrow-down-wide-narrow', 'filter']);
  assert.deepEqual(controls.map((button) => button.attributes['aria-label']), [
    'Group by', 'Configure list view', 'Sort rows', 'Filter rows',
  ]);
  assert.ok(controls.every((button) => button.text() === ''));

  const host = new FakeElement('div');
  view.renderList(host, sheet.rows);
  assert.equal(host.findAll('osheet-list-row').length, 1);
  assert.deepEqual(host.findAll('osheet-list-action').map((button) => button.text()), ['+ Interview', '+ Contact']);
  assert.equal(host.findAll('osheet-list-company')[0].text(), 'Acme');
  assert.equal(host.findAll('osheet-list-role')[0].text(), 'Engineer');
});

test('List view field configuration hides fields only from List rendering', () => {
  const sheet = Logic.normalize({
    columns: [
      { id: 'company', name: 'Company', type: 'text' },
      { id: 'role', name: 'Role', type: 'text' },
      { id: 'location', name: 'Location', type: 'text' },
    ],
    rows: [{ id: 'application', cells: { company: 'Acme', role: 'Engineer', location: 'Auckland' } }],
    view: { type: 'list', config: { list: { fieldOrder: ['company', 'role', 'location'], visibleFields: ['company', 'role'] } } },
  });
  const view = makeView(sheet);
  const host = new FakeElement('div');

  view.renderList(host, sheet.rows);

  assert.equal(host.findAll('osheet-list-detail-label').length, 0);
  assert.equal(sheet.rows[0].cells.location, 'Auckland');
});

test('Website cells display Role - Company by default and open the stored URL', () => {
  const sheet = Logic.normalize({
    columns: [
      { id: 'role', name: 'Role', type: 'text' },
      { id: 'company', name: 'Company', type: 'text' },
      { id: 'website', name: 'Website', type: 'url' },
    ],
    rows: [
      { id: 'with-role', cells: { role: 'Software Engineer', company: 'Acme', website: 'https://careers.company.com/job/123' } },
      { id: 'without-role', cells: { role: '', company: 'Example Co', website: 'https://careers.company.com/job/456' } },
      { id: 'without-role-or-company', cells: { website: 'https://careers.company.com/job/789' } },
    ],
    view: { config: { website: { displayColumnId: 'role' } } },
  });
  const view = makeView(sheet);
  const websiteCol = sheet.columns.find((col) => col.id === 'website');
  view.app = {};

  const rendered = new FakeElement('div');
  view.renderValue(rendered, websiteCol, sheet.rows[0].cells.website, sheet.rows[0]);
  const websiteLink = rendered.findAll('osheet-website-url')[0];
  assert.equal(websiteLink.text(), 'Software Engineer - Acme');
  assert.equal(websiteLink.attributes.href, 'https://careers.company.com/job/123');
  assert.equal(sheet.rows[0].cells.website, 'https://careers.company.com/job/123');
  assert.equal(Logic.parse(JSON.stringify(sheet)).view.config.website.displayColumnId, 'role');
  assert.equal(Logic.parse(JSON.stringify(sheet)).view.config.website.roleCompanyLabel, true);

  const websiteIcon = rendered.findAll('osheet-website-icon')[0];
  assert.equal(websiteIcon.iconId, 'globe');
  let prevented = false;
  websiteLink.listeners.click({
    preventDefault() { prevented = true; },
    stopPropagation() {},
  });
  assert.equal(prevented, true);
  assert.equal(obsidian.openedExternal, 'https://careers.company.com/job/123');

  const cell = new FakeElement('div');
  view.cellEditor(cell, sheet.rows[0], websiteCol, { onChange() {} });
  const websiteControl = cell.findAll('osheet-website-url')[0];
  websiteControl.listeners.contextmenu({
    preventDefault() {},
    stopPropagation() {},
  });
  const urlInput = cell.findAll('osheet-input')[0];
  assert.equal(urlInput.value, 'https://careers.company.com/job/123');
  assert.equal(sheet.rows[0].cells.role, 'Software Engineer');
  assert.equal(sheet.rows[0].cells.website, 'https://careers.company.com/job/123');

  const partial = new FakeElement('div');
  view.renderValue(partial, websiteCol, sheet.rows[1].cells.website, sheet.rows[1]);
  assert.equal(partial.findAll('osheet-website-url')[0].text(), 'Example Co');
  const rawUrlFallback = new FakeElement('div');
  view.renderValue(rawUrlFallback, websiteCol, sheet.rows[2].cells.website, sheet.rows[2]);
  assert.equal(rawUrlFallback.findAll('osheet-website-url')[0].text(), 'https://careers.company.com/job/789');

  const preference = new FakeElement('div');
  view.columnMenu(websiteCol, {});
  const websiteMenu = obsidian.createdMenus.pop();
  const displayToggle = websiteMenu.items.find((item) => item.title === 'Display Role - Company as link text');
  assert.equal(displayToggle.checked, true);
  displayToggle.handler();
  assert.equal(sheet.view.config.website.roleCompanyLabel, false);
  assert.equal(view.changeCount, 1);
  view.renderValue(preference, websiteCol, sheet.rows[0].cells.website, sheet.rows[0]);
  assert.equal(preference.findAll('osheet-website-url')[0].text(), 'https://careers.company.com/job/123');
  view.columnMenu(websiteCol, {});
  const secondWebsiteMenu = obsidian.createdMenus.pop();
  const displayToggleAgain = secondWebsiteMenu.items.find((item) => item.title === 'Display Role - Company as link text');
  assert.equal(displayToggleAgain.checked, false);
  displayToggleAgain.handler();
  assert.equal(sheet.view.config.website.roleCompanyLabel, true);
  assert.equal(view.changeCount, 2);

  sheet.rows[1].cells.website = 'not a URL';
  const invalid = new FakeElement('div');
  view.renderValue(invalid, websiteCol, sheet.rows[1].cells.website, sheet.rows[1]);
  assert.equal(invalid.findAll('osheet-website-url')[0].text(), 'not a URL');
  const invalidControl = invalid.findAll('osheet-website-url')[0];
  invalidControl.listeners.click({ preventDefault() {}, stopPropagation() {} });
  assert.equal(invalid.findAll('osheet-input')[0].value, 'not a URL');

  const empty = new FakeElement('div');
  sheet.rows[1].cells.website = '';
  view.renderValue(empty, websiteCol, '', sheet.rows[1]);
  assert.equal(empty.findAll('osheet-website-url')[0].text(), 'Add URL');
  empty.findAll('osheet-website-url')[0].listeners.click({ preventDefault() {}, stopPropagation() {} });
  assert.equal(empty.findAll('osheet-input')[0].value, '');
});

test('Canvas links show an icon, open on click, and edit on right-click', () => {
  const sheet = Logic.normalize({
    columns: [{ id: 'note', name: 'Note', type: 'link' }],
    rows: [{ id: 'application', cells: { note: makeLink('Hiring.canvas', 'node-1', 'Interview notes', 'Recruiter Notes') } }],
  });
  const view = makeView(sheet);
  const row = sheet.rows[0], col = sheet.columns[0];
  const originalLink = makeLink('Hiring.canvas', 'node-1', 'Interview notes', 'Recruiter Notes');
  view.app = { vault: { getAbstractFileByPath: () => ({}) } };
  let opened;
  view.openLink = (value) => { opened = value; };
  let edited;
  view.editNoteLink = (editRow, editCol, value, onSave) => {
    edited = { editRow, editCol, value };
    onSave(makeLink('Updated.canvas', 'node-2', 'Final round', 'Final Round'));
  };
  const host = new FakeElement('div');

  view.renderValue(host, col, row.cells.note, row);

  assert.equal(host.findAll('osheet-canvas-icon')[0].iconId, 'file-text');
  assert.equal(host.findAll('osheet-link-label')[0].text(), 'Recruiter Notes');
  const link = host.findAll('osheet-canvas-link')[0];
  link.listeners.click({ preventDefault() {}, stopPropagation() {} });
  assert.equal(opened, originalLink);
  link.listeners.contextmenu({ preventDefault() {}, stopPropagation() {} });
  assert.deepEqual(edited, { editRow: row, editCol: col, value: originalLink });
  assert.equal(row.cells.note, makeLink('Updated.canvas', 'node-2', 'Final round', 'Final Round'));
  assert.equal(view.changeCount, 1);
});

test('Salary range parsing, editing, and display preserve a free-form note', () => {
  const raw = '$200,000-$220,000 + super + (significant) ESOP';
  const salary = Logic.convert(raw, 'text', 'money');
  assert.deepEqual(salary, {
    min: 200000,
    max: 220000,
    note: '+ super + (significant) ESOP',
  });
  assert.ok(Logic.cellText({ type: 'money' }, salary).endsWith(' + super + (significant) ESOP'));
  const inferred = prepareCsvImport(parseCsvText(`Salary\n"${raw}"`), null);
  assert.equal(inferred.columns[0].type, 'money');
  assert.deepEqual(inferred.rows[0].cells[inferred.columns[0].id], salary);

  const column = { id: 'salary', name: 'Salary', type: 'money' };
  const row = { id: 'salary-row', cells: { salary } };
  const view = makeView(Logic.normalize({ columns: [column], rows: [row] }));
  const editor = new FakeElement('div');
  view.cellEditor(editor, row, column, { onChange() {} });
  assert.deepEqual(editor.findAll('osheet-money-input').map((input) => input.value), ['200000', '220000']);
  const note = editor.findAll('osheet-money-note')[0];
  assert.equal(note.value, '+ super + (significant) ESOP');
  note.value = '+ super';
  note.listeners.change();
  assert.equal(row.cells.salary.note, '+ super');
});

test('CSV parser and serializer preserve quotes, newlines, URLs, links, dates, and list values', () => {
  const sheet = Logic.normalize({
    columns: [
      { id: 'company', name: 'Company', type: 'text' },
      { id: 'skills', name: 'Skills', type: 'list', options: [] },
      { id: 'website', name: 'Website', type: 'url' },
      { id: 'note', name: 'Note', type: 'link' },
      { id: 'date', name: 'Date', type: 'date' },
      { id: 'salary', name: 'Salary', type: 'money' },
    ],
    rows: [
      {
        id: 'row-1',
        cells: {
          company: 'Acme, Inc.\nNorth',
          skills: ['C++; tools', 'R&D\\Ops'],
          website: 'https://careers.example.com/jobs/1?a=2&b=3',
          note: 'Hiring.canvas#node-1',
          date: '2026-11-30',
          salary: { min: 90000, max: 110000, note: '+ super' },
        },
      },
      { id: 'row-2', cells: { company: 'Filtered row' } },
    ],
  });
  sheet.view.filters.push({ colId: 'company', op: 'contains', value: 'no match' });
  const csv = serializeCsv(sheet);
  const parsed = parseCsvText(`\uFEFF${csv}`);

  assert.deepEqual(parsed.headers, sheet.columns.map((col) => col.name));
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0][0], 'Acme, Inc.\nNorth');
  assert.deepEqual(decodeCsvList(parsed.rows[0][1]), sheet.rows[0].cells.skills);
  assert.equal(parsed.rows[0][2], sheet.rows[0].cells.website);
  assert.equal(parsed.rows[0][3], sheet.rows[0].cells.note);
  assert.equal(parsed.rows[0][4], '2026-11-30');
  assert.deepEqual(JSON.parse(parsed.rows[0][5]), { min: 90000, max: 110000, note: '+ super' });
  assert.equal(encodeCsvList(sheet.rows[0].cells.skills), parsed.rows[0][1]);
  const duplicateHeaders = parseCsvText('Name,Name,\r\nA,B,C');
  assert.deepEqual(duplicateHeaders.headers, ['Name', 'Name (2)', 'Column 3']);
  assert.throws(() => parseCsvText('"unclosed field'), /unclosed quoted field/i);
});

test('CSV import infers clear types and merges by column name without mutating existing rows', () => {
  const parsed = parseCsvText([
    'Company,Date Applied,Skills,Website,New Field',
    'Imported Co,2026-01-02,"C++; Testing",https://careers.example.com/job,extra',
    'Second Co,not-a-date,"AI; Support","http://[",',
  ].join('\r\n'));
  const sheet = Logic.normalize({
    columns: [
      { id: 'company', name: 'Company', type: 'text' },
      { id: 'applied', name: 'Date Applied', type: 'date' },
      { id: 'skills', name: 'Skills', type: 'list', options: [] },
      { id: 'website', name: 'Website', type: 'url' },
    ],
    rows: [{ id: 'existing', cells: { company: 'Existing Co', applied: '2025-12-01' } }],
  });

  const plan = prepareCsvImport(parsed, sheet);

  assert.equal(plan.columns.length, 1);
  assert.equal(plan.columns[0].name, 'New Field');
  assert.equal(plan.columns[0].type, 'text');
  assert.deepEqual(plan.rows[0].cells.skills, ['C++', 'Testing']);
  assert.equal(plan.rows[0].cells.applied, '2026-01-02');
  assert.equal(plan.rows[1].cells.applied, 'not-a-date');
  assert.equal(plan.rows[1].cells.website, 'http://[');
  assert.equal(plan.warningCount, 2);
  assert.equal(sheet.rows.length, 1);
  assert.equal(sheet.rows[0].cells.company, 'Existing Co');
  assert.equal(sheet.columns.length, 4);
  assert.equal(plan.conversions['List (multiple)'], 2);

  const inferred = prepareCsvImport(parseCsvText([
    'Start Date,Portal,Tags,Description,No Header',
    '2026-02-03,https://example.com,"One; Two",Plain text,',
  ].join('\n')), null);
  assert.deepEqual(inferred.columns.map((col) => col.type), ['date', 'url', 'list', 'text', 'text']);
  assert.deepEqual(inferred.rows[0].cells[inferred.columns[2].id], ['One', 'Two']);
});

test('CSV import can map columns, create renamed columns, and exclude sources', () => {
  const parsed = parseCsvText('Organization,Applied On,Unused\nAcme,2026-03-04,ignore');
  const sheet = Logic.normalize({
    columns: [
      { id: 'company', name: 'Company', type: 'text' },
      { id: 'applied', name: 'Date Applied', type: 'date' },
    ],
    rows: [{ id: 'existing', cells: { company: 'Keep me' } }],
  });
  const mappings = [
    { mode: 'existing', columnId: 'company' },
    { mode: 'new', name: 'Imported Date' },
    { mode: 'exclude' },
  ];

  const plan = prepareCsvImport(parsed, sheet, mappings);

  assert.equal(plan.columns.length, 1);
  assert.equal(plan.columns[0].name, 'Imported Date');
  assert.equal(plan.columns[0].type, 'date');
  assert.equal(plan.mappedColumnCount, 2);
  assert.equal(plan.rows[0].cells.company, 'Acme');
  assert.equal(plan.rows[0].cells[plan.columns[0].id], '2026-03-04');
  assert.equal(Object.keys(plan.rows[0].cells).length, 2);
  assert.equal(sheet.rows[0].cells.company, 'Keep me');
  assert.throws(() => prepareCsvImport(parsed, sheet, [
    { mode: 'existing', columnId: 'company' },
    { mode: 'existing', columnId: 'company' },
    { mode: 'exclude' },
  ]), /different destination/i);
});

test('CSV import can treat the first record as data when the file has no header', () => {
  const parsed = parseCsvText('Acme,Engineer\nGlobex,Designer', false);
  assert.deepEqual(parsed.headers, ['Column 1', 'Column 2']);
  assert.deepEqual(parsed.rows, [['Acme', 'Engineer'], ['Globex', 'Designer']]);
  assert.equal(parsed.hasHeader, false);

  const plan = prepareCsvImport(parsed, null);
  assert.equal(plan.rows.length, 2);
  assert.equal(plan.rows[0].cells[plan.columns[0].id], 'Acme');
  const excludedPlan = prepareCsvImport(parsed, null, [
    { mode: 'new', name: 'Employer' },
    { mode: 'exclude' },
  ]);
  assert.equal(excludedPlan.columns.length, 1);
  assert.equal(excludedPlan.columns[0].name, 'Employer');
  assert.equal(Object.keys(excludedPlan.rows[0].cells).length, 1);
});

test('CSV import actions are available in the toolbar and append without overwriting existing rows', async () => {
  const sheet = Logic.normalize({
    columns: [{ id: 'name', name: 'Name', type: 'text' }],
    rows: [{ id: 'existing', cells: { name: 'Keep me' } }],
  });
  const view = makeView(sheet);
  const parsed = parseCsvText('Name,Status\r\nImported,Applied');
  const preview = Object.create(CsvImportModal.prototype);
  preview.view = view;
  preview.parsed = parsed;
  preview.filename = 'applications.csv';
  preview.contentEl = new FakeElement('div');
  preview.titleEl = { setText() {} };
  preview.close = () => {};
  preview.onOpen();
  const target = preview.contentEl.findAll('osheet-csv-target')[0].children[1];
  assert.equal(preview.headerToggle.checked, true);
  preview.headerToggle.checked = false;
  preview.headerToggle.listeners.change();
  assert.equal(preview.parsed.rows.length, 2);
  assert.deepEqual(preview.parsed.headers, ['Column 1', 'Column 2']);
  preview.headerToggle.checked = true;
  preview.headerToggle.listeners.change();
  assert.ok(preview.summary.text().includes('Rows: 1'));
  assert.ok(preview.summary.text().includes('CSV columns: 2'));
  target.value = 'new';
  target.listeners.change();
  assert.ok(preview.summary.text().includes('New sheet columns: 2'));
  assert.equal(preview.importButton.textContent, 'Create new sheet');
  target.value = 'current';
  target.listeners.change();

  const toolbar = new FakeElement('div');
  view.showFilters = false;
  view.renderToolbar(toolbar);
  assert.deepEqual(toolbar.findAll('osheet-btn').map((button) => button.text()).slice(-3), ['+ New', 'Export CSV', 'Import CSV']);

  await preview.applyImport();

  assert.equal(sheet.rows.length, 2);
  assert.equal(sheet.rows[0].cells.name, 'Keep me');
  assert.equal(sheet.rows[1].cells.name, 'Imported');
  assert.equal(sheet.columns.length, 2);
  assert.equal(sheet.columns[1].name, 'Status');
  assert.equal(view.changeCount, 1);
});

test('CSV import into a new sheet creates a unique .osheet file and opens it', async () => {
  const parsed = parseCsvText('Company,Website\r\nAcme,https://example.com');
  const existing = new Set(['Imported - Jobs.osheet']);
  const created = [];
  let openedPath = '';
  const view = {
    sheet: Logic.blank(),
    app: {
      vault: {
        getAbstractFileByPath(path) { return existing.has(path) ? { path } : null; },
        async create(path, data) {
          const file = { path, data };
          existing.add(path);
          created.push(file);
          return file;
        },
      },
      workspace: { getLeaf() { return { async openFile(file) { openedPath = file.path; } }; } },
    },
  };
  const modal = Object.create(CsvImportModal.prototype);
  modal.view = view;
  modal.filename = 'Jobs.csv';
  modal.parsed = parsed;
  modal.contentEl = new FakeElement('div');
  modal.titleEl = { setText() {} };
  modal.close = () => {};
  modal.onOpen();
  modal.target.value = 'new';
  modal.target.listeners.change();

  await modal.applyImport();

  assert.equal(created.length, 1);
  assert.equal(created[0].path, 'Imported - Jobs (2).osheet');
  assert.equal(openedPath, created[0].path);
  const restored = Logic.parse(created[0].data);
  assert.equal(restored.rows[0].cells[restored.columns[0].id], 'Acme');
  assert.equal(restored.columns[1].type, 'url');
});

test('gallery configuration controls title, visible fields, and field order without removing data', () => {
  const sheet = Logic.normalize({
    columns: [
      { id: 'company', name: 'Company', type: 'text' },
      { id: 'contacts', name: 'Contacts', type: 'text' },
      { id: 'role', name: 'Role', type: 'text' },
      { id: 'location', name: 'Location', type: 'text' },
    ],
    rows: [{ id: 'application', cells: { company: 'Acme', contacts: 'Ada Recruiter', role: 'Engineer', location: 'Auckland' } }],
    view: {
      type: 'gallery',
      filters: [],
      sort: null,
      galleryCol: 'company',
      config: { gallery: { titleField: 'company', fieldOrder: ['location', 'role', 'contacts', 'company'], visibleFields: ['location', 'role'] } },
    },
  });
  const view = makeView(sheet);
  const host = new FakeElement('div');

  view.renderGallery(host, sheet.rows);

  assert.equal(host.findAll('osheet-card-title')[0].text(), 'Acme');
  assert.deepEqual(host.findAll('osheet-card-field').map((field) => field.text()), ['LocationAuckland', 'RoleEngineer']);
  assert.equal(sheet.rows[0].cells.contacts, 'Ada Recruiter');
});

test('unconfigured Gallery sheets retain the existing company and contact header layout', () => {
  const sheet = Logic.normalize({
    columns: [
      { id: 'company', name: 'Company', type: 'text' },
      { id: 'contacts', name: 'Contacts', type: 'text' },
      { id: 'role', name: 'Role', type: 'text' },
      { id: 'location', name: 'Location', type: 'text' },
    ],
    rows: [{ id: 'application', cells: { company: 'Acme', contacts: 'Ada Recruiter', role: 'Engineer', location: 'Auckland' } }],
    view: { type: 'gallery', galleryCol: 'company' },
  });
  const view = makeView(sheet);
  const host = new FakeElement('div');

  view.renderGallery(host, sheet.rows);

  assert.equal(host.findAll('osheet-gallery-company')[0].text(), 'Acme');
  assert.equal(host.findAll('osheet-gallery-contact')[0].text(), 'Contacts:Ada Recruiter');
  assert.equal(host.findAll('osheet-card-title')[0].text(), 'Engineer');
  assert.ok(host.findAll('osheet-card-field')[0].text().includes('Auckland'));
});

test('view configuration normalization removes deleted fields and preserves saved settings', () => {
  const sheet = Logic.normalize({
    columns: [
      { id: 'company', name: 'Company', type: 'text' },
      { id: 'role', name: 'Role', type: 'text' },
      { id: 'applied', name: 'Date Applied', type: 'date' },
    ],
    rows: [],
    view: {
      config: {
        gallery: { titleField: 'role', fieldOrder: ['role', 'removed'], visibleFields: ['role', 'removed'] },
        calendar: { datePriority: ['applied', 'removed'], titleTemplate: '[Role] - [Company]' },
        metrics: { statusColumnId: 'role', contactsColumnId: 'removed' },
      },
    },
  });
  const restored = Logic.parse(JSON.stringify(sheet));

  assert.deepEqual(restored.view.config.gallery.fieldOrder, ['role']);
  assert.deepEqual(restored.view.config.gallery.visibleFields, ['role']);
  assert.deepEqual(restored.view.config.calendar.datePriority, ['applied']);
  assert.equal(restored.view.config.calendar.titleTemplate, '[Role] - [Company]');
  assert.equal(restored.view.config.metrics.statusColumnId, 'role');
  assert.equal(restored.view.config.metrics.contactsColumnId, null);
});

test('view configuration reset restores generated defaults instead of saved preferences', () => {
  const sheet = Logic.normalize({
    columns: [
      { id: 'company', name: 'Company', type: 'text' },
      { id: 'role', name: 'Role', type: 'text' },
    ],
    rows: [],
    view: {
      galleryCol: 'company',
      config: { gallery: { titleField: 'role', fieldOrder: ['role', 'company'], visibleFields: ['role'] } },
    },
  });
  const modal = Object.create(ViewConfigModal.prototype);
  modal.view = { sheet, changed() {} };
  modal.viewName = 'gallery';
  modal.columns = sheet.columns;
  modal.renderForm = () => {};
  modal.close = () => {};

  modal.resetView();

  assert.equal(modal.titleField, 'role');
  assert.deepEqual(modal.fieldOrder, ['company', 'role']);
  assert.deepEqual([...modal.visibleFields], ['company', 'role']);
  modal.save();
  assert.equal(sheet.view.config.gallery, undefined);
});

test('new fields remain visible when opening and saving an existing view configuration', () => {
  const sheet = Logic.normalize({
    columns: [
      { id: 'company', name: 'Company', type: 'text' },
      { id: 'role', name: 'Role', type: 'text' },
      { id: 'location', name: 'Location', type: 'text' },
    ],
    rows: [],
    view: {
      config: { gallery: { fieldOrder: ['company', 'role'], visibleFields: ['role'] } },
    },
  });
  const modal = Object.create(ViewConfigModal.prototype);
  modal.view = { sheet };
  modal.viewName = 'gallery';
  modal.columns = sheet.columns;

  modal.loadDefaults();

  assert.deepEqual([...modal.visibleFields], ['role', 'location']);
});

test('kanban configuration changes card fields without changing drag-to-status behavior', () => {
  const sheet = Logic.normalize({
    columns: [
      { id: 'status', name: 'Status', type: 'select', options: ['Applied', 'Interviewing'] },
      { id: 'role', name: 'Role', type: 'text' },
      { id: 'company', name: 'Company', type: 'text' },
    ],
    rows: [{ id: 'application', cells: { status: 'Applied', role: 'Engineer', company: 'Acme' } }],
    view: {
      type: 'kanban',
      kanbanCol: 'status',
      config: { kanban: { fieldOrder: ['company', 'role', 'status'], visibleFields: ['company', 'role'] } },
    },
  });
  const view = makeView(sheet);
  view.dragId = 'application';
  const host = new FakeElement('div');

  view.renderKanban(host, sheet.rows);

  assert.equal(host.findAll('osheet-card-title')[0].text(), 'Acme');
  assert.deepEqual(host.findAll('osheet-card-field').map((field) => field.text()), ['Engineer']);
  const targetLane = host.findAll('osheet-lane').find((lane) => lane.findAll('osheet-lane-title')[0].text() === 'Interviewing');
  targetLane.findAll('osheet-lane-list')[0].listeners.drop({ preventDefault() {} });
  assert.equal(sheet.rows[0].cells.status, 'Interviewing');
});

test('calendar shows Applied and Interviewing events with fixed fields and dates', () => {
  const sheet = Logic.normalize({
    columns: [
      { id: 'applied-date', name: 'Date Applied', type: 'date' },
      { id: 'interview-date', name: 'Interview Date', type: 'date' },
      { id: 'role', name: 'Role', type: 'text' },
      { id: 'company', name: 'Company', type: 'text' },
      { id: 'status', name: 'Status', type: 'select', options: ['Applied', 'Interviewing', 'Accepted'] },
      { id: 'address', name: 'Address', type: 'text' },
      { id: 'notes', name: 'Notes', type: 'text' },
    ],
    rows: [
      {
        id: 'applied',
        cells: {
          'applied-date': '2024-01-05',
          role: 'Engineer',
          company: 'Acme',
          status: 'Applied',
          address: '123 Hiring Street',
          notes: 'Do not show this',
        },
      },
      {
        id: 'interviewing',
        cells: {
          'applied-date': '2024-01-06',
          'interview-date': '2024-01-10',
          role: 'Developer',
          company: 'Northwind',
          status: 'Interviewing',
          address: '45 Interview Road',
          notes: 'Do not show this either',
        },
        interviews: [{
          id: 'round-1',
          type: 'Technical',
          displayName: 'Technical Round',
          dateTime: '2024-01-10T11:30:00.000Z',
          interviewers: 'Do not show interviewer',
          prepNotes: 'Do not show prep link',
        }],
      },
      {
        id: 'excluded',
        cells: {
          'applied-date': '2024-01-10',
          role: 'Rejected Role',
          company: 'Rejected Co',
          status: 'Accepted',
        },
      },
    ],
    view: {
      type: 'calendar',
      config: {
        calendar: {
          datePriority: ['interview-date'],
          titleTemplate: '[Notes]',
          visibleFields: ['notes'],
        },
      },
    },
  });
  const view = makeView(sheet);
  view.calMonth = { y: 2024, m: 0 };
  view.plugin = { settings: { weekStart: 0 } };
  view.renderValue = (host, col, value) => host.createSpan({ text: String(value) });
  const host = new FakeElement('div');

  view.renderCalendar(host, sheet.rows);

  const items = host.findAll('osheet-cal-item');
  assert.equal(items.length, 2);
  const appliedItem = items.find((item) => item.text().includes('Applied'));
  assert.ok(appliedItem);
  assert.ok(appliedItem.text().includes('Engineer - Acme'));
  assert.equal(appliedItem.findAll('osheet-interview-meta').length, 0);
  assert.ok(!appliedItem.text().includes('123 Hiring Street'));
  assert.ok(!appliedItem.text().includes('Do not show'));

  const interviewItem = items.find((item) => item.text().includes('Interview'));
  assert.ok(interviewItem);
  assert.ok(interviewItem.text().includes('Developer - Northwind'));
  assert.ok(interviewItem.findAll('osheet-interview-meta')[0].text());
  assert.ok(interviewItem.text().includes('45 Interview Road'));
  assert.ok(!interviewItem.text().includes('Role:'));
  assert.ok(!interviewItem.text().includes('Company:'));
  assert.ok(!interviewItem.text().includes('Do not show'));
  assert.ok(!items.some((item) => item.text().includes('Rejected Role')));
});

test('scheduling an interview saves its details and updates the mapped status', () => {
  const sheet = Logic.normalize({
    columns: [
      { id: 'phase', name: 'Pipeline Stage', type: 'select', options: ['Applied', 'Interviewing'] },
      { id: 'role', name: 'Role', type: 'text' },
      { id: 'company', name: 'Company', type: 'text' },
    ],
    rows: [{ id: 'application', cells: { phase: 'Applied', role: 'Engineer', company: 'Acme' } }],
    view: { config: { metrics: { statusColumnId: 'phase' } } },
  });
  const view = makeView(sheet);
  const row = sheet.rows[0];
  const modal = Object.create(InterviewModal.prototype);
  modal.view = view;
  modal.row = row;
  modal.typeInput = { value: 'Technical Screen' };
  modal.displayNameInput = { value: 'Technical Round 1' };
  modal.dateTimeInput = { value: '2027-01-20T14:30', focus() {} };
  modal.interviewersInput = { value: 'Alex and Sam' };
  modal.prepNotesInput = { value: 'Interview Prep.md' };
  modal.updateStatusInput = { checked: true };
  modal.error = { style: {}, setText() {} };
  modal.close = () => {};

  modal.schedule();

  assert.equal(row.cells.phase, 'Interviewing');
  assert.equal(row.interviews.length, 1);
  assert.equal(row.interviews[0].type, 'Technical Screen');
  assert.equal(row.interviews[0].displayName, 'Technical Round 1');
  assert.equal(row.interviews[0].dateTime, new Date('2027-01-20T14:30').toISOString());
  assert.equal(row.interviews[0].interviewers, 'Alex and Sam');
  assert.equal(row.interviews[0].prepNotes, 'Interview Prep.md');
  assert.equal(view.changeCount, 1);

  const restored = Logic.parse(JSON.stringify(sheet));
  assert.deepEqual(restored.rows[0].interviews, row.interviews);
});

test('invalid interview date is rejected and legacy rows remain unchanged', () => {
  const sheet = Logic.normalize({
    columns: [{ id: 'phase', name: 'Status', type: 'select', options: ['Applied'] }],
    rows: [{ id: 'application', cells: { phase: 'Applied' } }],
  });
  const row = sheet.rows[0];
  const modal = Object.create(InterviewModal.prototype);
  modal.row = row;
  modal.dateTimeInput = { value: 'not-a-date', focused: false, focus() { this.focused = true; } };
  modal.error = { style: {}, message: '', setText(value) { this.message = value; } };

  modal.schedule();

  assert.equal(modal.error.message, 'Choose a valid interview date and time.');
  assert.equal(modal.dateTimeInput.focused, true);
  assert.equal(row.cells.phase, 'Applied');
  assert.equal(Object.prototype.hasOwnProperty.call(row, 'interviews'), false);
});

test('interview calendar events show label, role, company, time, and address without a Date Applied column', () => {
  const dateTime = new Date(2024, 0, 10, 11, 30).toISOString();
  const sheet = Logic.normalize({
    columns: [
      { id: 'role', name: 'Role', type: 'text' },
      { id: 'company', name: 'Company', type: 'text' },
      { id: 'status', name: 'Status', type: 'select', options: ['Applied', 'Interviewing'] },
      { id: 'address', name: 'Address', type: 'text' },
    ],
    rows: [{
      id: 'application',
      cells: { role: 'Engineer', company: 'Acme', status: 'Interviewing', address: '123 Main Street' },
      interviews: [{
        id: 'interview-1',
        type: 'Recruiter Screen',
        displayName: 'Recruiter Round',
        dateTime,
        interviewers: 'Jordan',
        prepNotes: 'Interview Prep.md',
      }],
    }],
    view: { type: 'calendar' },
  });
  const view = makeView(sheet);
  view.calMonth = { y: 2024, m: 0 };
  view.plugin = { settings: { weekStart: 0 } };
  view.renderValue = (host, col, value) => host.createSpan({ text: String(value) });
  const host = new FakeElement('div');

  view.renderCalendar(host, sheet.rows);

  const event = host.findAll('osheet-cal-interview')[0];
  assert.ok(event);
  assert.equal(event.attributes.role, 'group');
  assert.equal(event.findAll('osheet-cal-event-kind')[0].text(), 'Interview');
  assert.equal(event.findAll('osheet-cal-item-title')[0].text(), 'Engineer - Acme');
  assert.equal(event.findAll('osheet-interview-meta')[0].text().length > 0, true);
  assert.equal(event.findAll('osheet-interview-meta')[1].text(), '123 Main Street');
  assert.ok(!event.text().includes('Recruiter Round'));
  assert.ok(!event.text().includes('Jordan'));
  assert.ok(!event.text().includes('Prep notes'));
  assert.equal(host.findAll('osheet-cal-add').length, 0);
});

test('metrics use mapped fields, count pipeline stages, contacts, and explicit interview completions', () => {
  const sheet = Logic.normalize({
    columns: [
      { id: 'phase', name: 'Pipeline Stage', type: 'select', options: ['Wishlist', 'In Progress', 'Applied', 'Screening', 'Offer', 'Accepted', 'Rejected', 'Withdrawn'] },
      { id: 'people', name: 'People', type: 'list', options: ['Alex', 'Sam'] },
      { id: 'round-result', name: 'Round Result', type: 'list', options: ['Scheduled', 'Completed'] },
      { id: 'channel', name: 'Channel', type: 'text' },
    ],
    rows: [
      { id: 'wishlist', cells: { phase: 'Wishlist' } },
      { id: 'progress', cells: { phase: 'In Progress', 'round-result': ['Completed'] } },
      { id: 'applied', cells: { phase: 'Applied', people: ['Alex'], 'round-result': ['Completed', 'Completed', 'Scheduled'] } },
      { id: 'screening', cells: { phase: 'Screening', people: ['Alex', 'Sam'] } },
      { id: 'offer', cells: { phase: 'Offer', people: ['Sam'] } },
      { id: 'accepted', cells: { phase: 'Accepted' } },
      { id: 'rejected', cells: { phase: 'Rejected' } },
      { id: 'withdrawn', cells: { phase: 'Withdrawn' } },
    ],
    view: {
      type: 'metrics',
      config: {
        metrics: {
          statusColumnId: 'phase',
          contactsColumnId: 'people',
          interviewColumnId: 'round-result',
          sourceColumnId: 'channel',
        },
      },
    },
  });
  const view = makeView(sheet);
  view.renderSheetSankey = () => {};
  const host = new FakeElement('div');

  view.renderMetrics(host, sheet.rows);

  const values = Object.fromEntries(host.findAll('osheet-metric-card').map((card) => [
    card.findAll('osheet-metric-label')[0].text(),
    card.findAll('osheet-metric-value')[0].text(),
  ]));
  assert.deepEqual(values, {
    'Total Applications': '8',
    Submitted: '6',
    'Active Pipeline': '4',
    'Response Rate': '67%',
    Wishlist: '1',
    'In Progress': '1',
    'Active Offers': '1',
    'Offers Accepted': '1',
    'Total Contacts': '4',
    'Interviews Completed': '3',
  });
  assert.ok(host.findAll('osheet-metric-note')[0].text().includes('current view'));

  delete sheet.view.config.metrics.statusColumnId;
  sheet.view.kanbanCol = 'people';
  const autoDetectedHost = new FakeElement('div');
  view.renderMetrics(autoDetectedHost, sheet.rows);
  const autoDetectedSubmitted = autoDetectedHost.findAll('osheet-metric-card')
    .find((card) => card.findAll('osheet-metric-label')[0].text() === 'Submitted');
  assert.equal(autoDetectedSubmitted.findAll('osheet-metric-value')[0].text(), '6');

  delete sheet.view.config.metrics.interviewColumnId;
  const noInterviewMapping = new FakeElement('div');
  view.renderMetrics(noInterviewMapping, sheet.rows);
  const interviewKpi = noInterviewMapping.findAll('osheet-metric-card')
    .find((card) => card.findAll('osheet-metric-label')[0].text() === 'Interviews Completed');
  assert.equal(interviewKpi.findAll('osheet-metric-value')[0].text(), '—');
});

test('custom link display text preserves note paths and canvas node targets', () => {
  const linkColumn = { id: 'note', name: 'Note', type: 'link' };
  const noteLink = makeLink('path/to/note.md', null, '', 'Recruiter Notes');
  const nodeLink = makeLink('path/to/canvas.canvas', 'node-1', 'Interview notes', 'Recruiter Notes');

  assert.deepEqual(splitLink(noteLink), {
    path: 'path/to/note.md', nodeId: null, label: '', displayLabel: 'Recruiter Notes',
  });
  assert.deepEqual(splitLink(nodeLink), {
    path: 'path/to/canvas.canvas', nodeId: 'node-1', label: 'Interview notes', displayLabel: 'Recruiter Notes',
  });
  assert.equal(Logic.cellText(linkColumn, noteLink), 'Recruiter Notes');
  assert.equal(Logic.cellText(linkColumn, nodeLink), 'Recruiter Notes');
});

test('legacy note and canvas node links retain their original display labels', () => {
  const linkColumn = { id: 'note', name: 'Note', type: 'link' };

  assert.equal(Logic.cellText(linkColumn, 'path/to/note.md'), 'note');
  assert.equal(Logic.cellText(linkColumn, 'path/to/canvas.canvas#node-1|Interview notes'), 'canvas › Interview notes');
});
