const { test } = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function load(file, dependencies = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: id => dependencies[id], console });
  return exports;
}

test('notification taps select an existing tab, with task taking priority over project', () => {
  const { notificationTarget } = load('navigation/notificationTarget.ts');
  assert.equal(notificationTarget({ taskId: 'task', projectId: 'project' }), 'Tasks');
  assert.equal(notificationTarget({ type: 'MAINTENANCE_DUE' }), 'Equipment');
  assert.equal(notificationTarget({ type: 'PROJECT_UPDATED' }), 'Calendar');
  assert.equal(notificationTarget({ url: '/admin/tasks?id=1' }), 'Tasks');
  assert.equal(notificationTarget({ url: 'https://example.com/' }), 'Dashboard');
});

function pushHarness() {
  const storage = new Map();
  const posts = [];
  const api = load('services/notificationService.ts', {
    'expo-notifications': { setNotificationHandler() {} },
    'expo-secure-store': {
      getItemAsync: async key => storage.get(key),
      setItemAsync: async (key, value) => storage.set(key, value),
      deleteItemAsync: async key => storage.delete(key),
    },
    'react-native': { Platform: { OS: 'ios' } },
    '../api/http': { http: { post: async (url, payload) => posts.push([url, payload.endpoint]) } },
  });
  return { api, posts };
}

test('sign-out only unsubscribes the registered device, once', async () => {
  const { api, posts } = pushHarness();
  await api.unregisterPushToken();
  assert.equal(posts.length, 0);
  await api.registerPushToken('ExpoPushToken[example]');
  await api.unregisterPushToken();
  await api.unregisterPushToken();
  assert.deepEqual(posts, [
    ['/push/subscribe', 'ExpoPushToken[example]'],
    ['/push/unsubscribe', 'ExpoPushToken[example]'],
  ]);
});
