const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('Metro reads dimensions from both a PNG buffer and a file path', t => {
  const fromMetro = createRequire(require.resolve('metro'));
  const size = fromMetro('image-size');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skpro-metro-test-'));
  const filename = path.join(dir, 'test.png');
  t.after(() => { fs.unlinkSync(filename); fs.rmdirSync(dir); });
  fs.writeFileSync(filename, png);
  for (const input of [png, filename]) {
    const { width, height } = size(input);
    assert.deepEqual([width, height], [1, 1]);
  }
});
