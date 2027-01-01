const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { next, check, prepare, checkTag } = require('./release.cjs');

const root = path.resolve(__dirname, '..');
const android = 'client/android/app/build.gradle';
const ios = 'client/ios/App/App.xcodeproj/project.pbxproj';
const current = { version: '22.1.4', mobileBuild: 7 };

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skpro-release-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const packages = ['', 'client/', 'server/', 'mobile/'].flatMap(p =>
    [p + 'package.json', p + 'package-lock.json']);
  for (const file of [...packages, 'mobile/app.json', android, ios]) {
    const target = path.join(dir, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(root, file), target);
  }
  return dir;
}

test('all release types advance the store build number once', () => {
  for (const [type, version] of Object.entries({
    major: '23.0.0', minor: '22.2.0', patch: '22.1.5', build: '22.1.4',
  })) assert.deepEqual(next(current, type), { version, mobileBuild: 8 });
  assert.throws(() => next(current, 'unknown'));
  assert.throws(() => next({ ...current, version: '22.02.0' }, 'patch'));
  assert.throws(() => next({ ...current, mobileBuild: 2100000000 }, 'build'));
});

test('a single command updates the real manifests without changing dependencies', t => {
  const dir = fixture(t);
  const read = file => fs.readFileSync(path.join(dir, file), 'utf8');
  const json = file => JSON.parse(read(file));
  const expected = next(check(dir), 'minor');
  const before = json('server/package-lock.json');
  assert.deepEqual(prepare(dir, 'minor'), expected);
  assert.deepEqual(check(dir), expected);
  for (const prefix of ['', 'client/', 'server/', 'mobile/']) {
    assert.equal(json(prefix + 'package.json').version, expected.version);
    assert.equal(json(prefix + 'package-lock.json').version, expected.version);
    assert.equal(json(prefix + 'package-lock.json').packages[''].version, expected.version);
  }
  before.version = before.packages[''].version = expected.version;
  assert.deepEqual(json('server/package-lock.json'), before);
  const expo = json('mobile/app.json').expo;
  assert.equal(expo.version, expected.version);
  assert.equal(expo.ios.buildNumber, String(expected.mobileBuild));
  assert.equal(expo.android.versionCode, expected.mobileBuild);
  assert.ok(read(android).includes('versionName "' + expected.version + '"'));
  assert.ok(read(android).includes('versionCode ' + expected.mobileBuild));
  assert.equal(read(ios).split('MARKETING_VERSION = ' + expected.version + ';').length, 3);
  assert.equal(read(ios).split('CURRENT_PROJECT_VERSION = ' + expected.mobileBuild + ';').length, 3);
  assert.deepEqual(prepare(dir, 'build'), next(expected, 'build'));
});

test('mismatched Expo version and missing native settings stop edits before any write', t => {
  const dir = fixture(t);
  const original = fs.readFileSync(path.join(dir, 'package.json'), 'utf8');
  const expo = path.join(dir, 'mobile/app.json');
  const app = JSON.parse(fs.readFileSync(expo, 'utf8'));
  app.expo.version = '0.0.0';
  fs.writeFileSync(expo, JSON.stringify(app));
  assert.throws(() => prepare(dir, 'patch'), /mobile\/app.json/);
  fs.copyFileSync(path.join(root, 'mobile/app.json'), expo);
  const project = path.join(dir, ios);
  fs.writeFileSync(project, fs.readFileSync(project, 'utf8').replace('MARKETING_VERSION', 'MISSING'));
  assert.throws(() => prepare(dir, 'patch'), /native settings/);
  assert.equal(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'), original);
});

test('desktop publishing only accepts the matching product tag on main', () => {
  const tag = 'refs/tags/v22.1.4';
  checkTag(current.version, tag, 'main-sha', 'main-sha');
  for (const ref of ['refs/heads/develop', 'refs/heads/main', 'refs/tags/v2026.03.25-abc',
    'refs/tags/v22.1.3', tag + '-rc.1', tag + '-android']) {
    assert.throws(() => checkTag(current.version, ref, 'main-sha', 'main-sha'));
  }
  assert.throws(() => checkTag(current.version, tag, 'develop-sha', 'main-sha'));
});
