const { test } = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(moduleName) {
  const source = fs.readFileSync(path.join(__dirname, '../src', moduleName), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, Date });
  return exports;
}

const { calendarRange, moveCalendar } = load('services/calendarDates.ts');

test('week crossing New Year starts on Monday and ends on Sunday', () => {
  const { start, end } = calendarRange(new Date(2027, 0, 1), 'week');
  assert.equal(+start, +new Date(2026, 11, 28));
  assert.equal(+end, +new Date(2027, 0, 3, 23, 59, 59, 999));
});

test('month navigation clamps leap days and cannot skip February', () => {
  const date = new Date(2024, 0, 31);
  assert.equal(+moveCalendar(date, 'month', 1), +new Date(2024, 1, 29));
  assert.equal(+moveCalendar(new Date(2026, 2, 31), 'month', -1), +new Date(2026, 1, 28));
  assert.equal(+calendarRange(date, 'month').end, +new Date(2024, 0, 31, 23, 59, 59, 999));
});

test('mobile actions honor read-only roles and additional permissions', () => {
  const { canEdit } = load('auth/editPermissions.ts');
  assert.equal(canEdit({ role: 'TEKNISYEN' }, 'task:update'), false);
  assert.equal(canEdit({ role: 'TEKNISYEN', permissions: ['task:update'] }, 'task:update'), true);
  assert.equal(canEdit({ role: 'PROJE_YONETICISI' }, 'equipment:update'), false);
  assert.equal(canEdit({ role: 'DEPO_SORUMLUSU' }, 'equipment:update'), true);
});
