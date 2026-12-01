'use strict';

const assert = require('node:assert/strict');
const Module = require('node:module');
const test = require('node:test');

class ObsidianStub {}
const obsidian = {
  Plugin: ObsidianStub,
  TextFileView: ObsidianStub,
  Modal: ObsidianStub,
  Menu: ObsidianStub,
  Notice: ObsidianStub,
  FuzzySuggestModal: ObsidianStub,
  PluginSettingTab: ObsidianStub,
  Setting: ObsidianStub,
  TFile: ObsidianStub,
  setIcon(element, iconId) { element.iconId = iconId; },
  openExternal() {},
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

const { Logic, SheetView, ViewConfigModal, splitLink, makeLink } = plugin._internals;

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
    this.style = { setProperty() {} };
  }

  createDiv(options) { return this.createEl('div', typeof options === 'string' ? { cls: options } : options); }
  createSpan(options) { return this.createEl('span', typeof options === 'string' ? { cls: options } : options); }
  createEl(tag, options) {
    const child = new FakeElement(tag, options);
    this.children.push(child);
    return child;
  }
  addEventListener(event, callback) { this.listeners[event] = callback; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addClass(name) { this.className += ` ${name}`; }
  setCssStyles(styles) { Object.assign(this.style, styles); return this; }
  findAll(className) {
    return this.children.flatMap((child) => [
      ...(child.className.split(/\s+/).includes(className) ? [child] : []),
      ...child.findAll(className),
    ]);
  }
  text() { return this.textContent + this.children.map((child) => child.text()).join(''); }
}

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
  assert.deepEqual(tabs.map((tab) => tab.attributes['aria-label']), ['Table', 'Gallery', 'Kanban', 'Calendar', 'Metrics']);
  assert.deepEqual(tabs.map((tab) => tab.attributes['aria-pressed']), ['true', 'false', 'false', 'false', 'false']);
  assert.deepEqual(tabs.map((tab) => tab.iconId), ['table', 'image', 'columns', 'calendar', 'bar-chart-3']);
  assert.ok(tabs.every((tab) => tab.attributes.title === tab.attributes['aria-label']));
});

test('Metrics view exposes an accessible field-mapping control', () => {
  const sheet = makeSheet([]);
  sheet.view.type = 'metrics';
  const view = makeView(sheet);
  const host = new FakeElement('div');

  view.renderToolbar(host);

  const configure = host.findAll('osheet-btn').find((button) => button.attributes['aria-label'] === 'Configure metrics field mappings');
  assert.ok(configure);
  assert.equal(configure.text(), 'Configure metrics');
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

test('calendar uses per-row date priority, title templates, and selected visible fields', () => {
  const sheet = Logic.normalize({
    columns: [
      { id: 'posted', name: 'Date Posted', type: 'date' },
      { id: 'interview', name: 'Interview Date', type: 'date' },
      { id: 'role', name: 'Role', type: 'text' },
      { id: 'company', name: 'Company', type: 'text' },
    ],
    rows: [{
      id: 'application',
      cells: { posted: '2024-01-05', interview: '2024-01-10', role: 'Engineer', company: 'Acme' },
    }],
    view: {
      type: 'calendar',
      calendarCol: 'posted',
      config: {
        calendar: {
          datePriority: ['interview', 'posted'],
          titleTemplate: '[Role] - [Company]',
          fieldOrder: ['posted', 'interview', 'role', 'company'],
          visibleFields: ['company'],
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

  const day = host.findAll('osheet-cal-day').find((item) => item.findAll('osheet-cal-item').length);
  const item = host.findAll('osheet-cal-item')[0];
  assert.equal(day.findAll('osheet-cal-num')[0].text(), '10');
  assert.equal(item.findAll('osheet-cal-item-title')[0].text(), 'Engineer - Acme');
  assert.deepEqual(item.findAll('osheet-cal-item-field').map((field) => field.text()), ['Company:Acme']);

  sheet.view.config.calendar.titleTemplate = '[Missing] - [Role]';
  assert.equal(view.calendarTitle(sheet.rows[0], 'interview'), 'Engineer');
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
