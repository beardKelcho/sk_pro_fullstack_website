const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function validate({ version, mobileBuild }) {
  if (typeof version !== 'string' || !versionPattern.test(version) ||
      version.split('.').some(n => !Number.isSafeInteger(Number(n)))) {
    throw new Error('Expected a numeric major.minor.patch version');
  }
  if (!Number.isInteger(mobileBuild) || mobileBuild < 1 || mobileBuild > 2100000000) {
    throw new Error('Invalid mobileBuild');
  }
}

function next(current, kind) {
  validate(current);
  const [major, minor, patch] = current.version.split('.').map(Number);
  const versions = new Map([
    ['major', [major + 1, 0, 0]], ['minor', [major, minor + 1, 0]],
    ['patch', [major, minor, patch + 1]], ['build', [major, minor, patch]],
  ]);
  if (!versions.has(kind)) throw new Error('Use major, minor, patch or build');
  const result = { version: versions.get(kind).join('.'), mobileBuild: current.mobileBuild + 1 };
  validate(result);
  return result;
}

// Plan every edit before touching files. Subprojects are built independently on Render and Vercel.
function plan(dir, { version, mobileBuild }) {
  validate({ version, mobileBuild });
  const changes = new Map();
  function edit(file, transform) {
    const before = fs.readFileSync(path.join(dir, file), 'utf8');
    const after = transform(before);
    if (after !== before) changes.set(file, after);
  }
  function json(file, update) {
    edit(file, before => {
      const value = JSON.parse(before);
      const original = JSON.stringify(value);
      update(value);
      if (original === JSON.stringify(value)) return before;
      return (JSON.stringify(value, null, 2) + '\n').replaceAll('\n', before.includes('\r\n') ? '\r\n' : '\n');
    });
  }
  for (const prefix of ['', 'client/', 'server/', 'mobile/']) {
    json(prefix + 'package.json', pkg => {
      pkg.version = version;
      if (!prefix) pkg.mobileBuild = mobileBuild;
    });
    json(prefix + 'package-lock.json', lock => {
      lock.version = lock.packages[''].version = version;
    });
  }
  json('mobile/app.json', ({ expo }) => {
    expo.version = version;
    expo.android.versionCode = mobileBuild;
    expo.ios.buildNumber = String(mobileBuild);
  });

  function replace(text, pattern, value, count) {
    if (text.match(pattern)?.length !== count) throw new Error('Unexpected native settings: ' + pattern);
    return text.replace(pattern, (_, prefix, suffix) => prefix + value + suffix);
  }
  edit('client/android/app/build.gradle', text => {
    text = replace(text, /^([ \t]*versionCode +)\d+([ \t]*)$/gm, mobileBuild, 1);
    return replace(text, /^([ \t]*versionName +")[\d.]+("[ \t]*)$/gm, version, 1);
  });
  edit('client/ios/App/App.xcodeproj/project.pbxproj', text => {
    // Both Debug and Release must use the same numbers.
    text = replace(text, /^([ \t]*CURRENT_PROJECT_VERSION = )\d+(;)$/gm, mobileBuild, 2);
    return replace(text, /^([ \t]*MARKETING_VERSION = )[\d.]+(;)$/gm, version, 2);
  });
  return changes;
}

function check(dir) {
  const { version, mobileBuild } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const changes = plan(dir, { version, mobileBuild });
  if (changes.size) throw new Error('Version mismatch: ' + [...changes.keys()].join(', '));
  return { version, mobileBuild };
}

function prepare(dir, kind) {
  const target = next(check(dir), kind);
  for (const [file, content] of plan(dir, target)) fs.writeFileSync(path.join(dir, file), content);
  return check(dir);
}

function checkTag(version, ref, head, main) {
  if (ref !== 'refs/tags/v' + version || !head || head !== main) {
    throw new Error('Desktop publishing requires the exact product tag on the current main commit');
  }
}

function run(args) {
  const [command, kind] = args;
  if (args.length !== (command === 'prepare' ? 2 : 1) || !['prepare', 'check', 'tag'].includes(command)) {
    throw new Error('Usage: release.cjs check | prepare major|minor|patch|build | tag');
  }
  const result = command === 'prepare' ? prepare(root, kind) : check(root);
  if (command === 'tag') {
    const sha = ref => execFileSync('git', ['rev-parse', '--verify', ref], { cwd: root, encoding: 'utf8' }).trim();
    checkTag(result.version, process.env.GITHUB_REF, sha('HEAD'), sha('refs/remotes/origin/main'));
  }
  console.log('SK Production v' + result.version + ' (mobile build ' + result.mobileBuild + ')');
}

module.exports = { check, prepare, next, plan, checkTag };
if (require.main === module) {
  try { run(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
