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

const { Logic, SheetView } = plugin._internals;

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
