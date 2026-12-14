const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');

test('Expo, rimraf and test-exclude share compatible glob implementations', async t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'skpro-glob-'));
  const file = path.join(cwd, 'entry.js');
  t.after(() => { fs.unlinkSync(file); fs.rmdirSync(cwd); });
  fs.writeFileSync(file, '');
  const expoGlob = createRequire(require.resolve('@expo/cli'))('glob');
  assert.deepEqual(await expoGlob.glob('*.js', { cwd }), ['entry.js']);

  for (const load of [require, createRequire(require.resolve('temp'))]) {
    const legacy = createRequire(load.resolve('rimraf'))('glob');
    assert.equal(legacy.hasMagic('*.js'), true);
    assert.deepEqual(legacy.sync('*.js', { cwd }), ['entry.js']);
    assert.deepEqual(await promisify(legacy)('*.js', { cwd }), ['entry.js']);
  }

  const TestExclude = require('test-exclude');
  const filter = new TestExclude({ cwd, include: ['**/*.js'] });
  assert.deepEqual(filter.globSync(), ['entry.js']);
  assert.deepEqual(await filter.glob(), ['entry.js']);
});
