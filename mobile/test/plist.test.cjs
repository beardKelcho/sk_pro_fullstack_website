const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

test('Xcode can read and write an iOS property list through simple-plist', () => {
  const fromXcode = createRequire(require.resolve('xcode'));
  const plist = fromXcode('simple-plist');
  const settings = {
    CFBundleDisplayName: 'SK Production',
    UIBackgroundModes: ['remote-notification'],
    UIRequiresFullScreen: false,
    CFBundleVersion: '17',
  };
  assert.deepEqual(plist.parse(plist.stringify(settings)), settings);
});
