const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const React = require('react');
const { act, create } = require('react-test-renderer');
const ts = require('typescript');

// Exercise the actual screen handlers, replacing native views and network calls only.
async function renderScreen(t, name, api, editable = true) {
  const source = fs.readFileSync(path.join(__dirname, '../src/screens', name + '.tsx'), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.React, esModuleInterop: true,
    },
  });
  const native = { StyleSheet: { create: styles => styles } };
  for (const type of ['ActivityIndicator', 'FlatList', 'Modal', 'RefreshControl', 'ScrollView',
    'Text', 'TextInput', 'TouchableOpacity', 'View']) native[type] = type;
  const modules = {
    react: React, 'react-native': native,
    '../auth/AuthContext': { useAuth: () => ({ user: {} }) },
    '../auth/editPermissions': { canEdit: () => editable },
    '../services/offlineService': { isOnline: async () => true },
    '../components/PrimaryButton': { PrimaryButton: 'Button' },
    '../api/equipment': api, '../api/tasks': api,
  };
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: id => modules[id] });
  let view;
  await act(async () => { view = create(React.createElement(exports[name])); });
  t.after(() => act(() => view.unmount()));
  const props = type => view.root.findByType(type).props;
  const button = label => view.root.findByProps({ label }).props;
  const open = index => {
    const list = props('FlatList');
    return list.renderItem({ item: list.data[index] }).props.onPress();
  };
  return { props, button, open };
}

test('paging keeps the submitted search until Ara replaces the results', async t => {
  const calls = [];
  const { props, button } = await renderScreen(t, 'EquipmentScreen', {
    getEquipment: async ({ search, page }) => {
      calls.push([search, page]);
      return { equipment: [{ _id: String(page), name: search }], page, totalPages: 3 };
    },
  });
  await act(async () => props('TextInput').onChangeText(' Lens '));
  await act(async () => button('Ara').onPress());
  await act(async () => props('TextInput').onChangeText('Tripod'));
  await act(async () => props('FlatList').onEndReached());
  await act(async () => props('TextInput').onSubmitEditing());
  assert.deepEqual(calls, [[undefined, 1], ['Lens', 1], ['Lens', 2], ['Tripod', 1]]);
  assert.equal(props('FlatList').data.length, 1);
  assert.equal(props('FlatList').data[0].name, 'Tripod');
});

test('late equipment detail cannot replace the latest selection and Android back closes it', async t => {
  const equipment = [{ _id: 'a', status: 'AVAILABLE' }, { _id: 'b', status: 'MISSING' }];
  let finish;
  const first = new Promise(resolve => { finish = resolve; });
  const { open, props, button } = await renderScreen(t, 'EquipmentScreen', {
    getEquipment: async () => ({ equipment, page: 1, totalPages: 1 }),
    getEquipmentById: id => id === 'a' ? first : Promise.resolve({ equipment: equipment[1] }),
  });
  let pending;
  await act(async () => { pending = open(0); });
  await act(async () => open(1));
  await act(async () => { finish({ equipment: equipment[0] }); await pending; });
  assert.equal(button('Müsait').disabled, false);
  assert.equal(props('Modal').visible, true);
  await act(async () => props('Modal').onRequestClose());
  assert.equal(props('Modal').visible, false);
});

const task = { _id: 'one', title: 'Test', status: 'TODO', priority: 'HIGH' };
const taskApi = {
  getTasks: async () => ({ tasks: [task], page: 1, totalPages: 1 }),
  getTaskById: async () => ({ task }),
};

test('two immediate presses send one task change and close the modal', async t => {
  const sent = [];
  const { props, button, open } = await renderScreen(t, 'TasksScreen', {
    ...taskApi, updateTask: async (id, data) => { sent.push([id, data.status]); },
  });
  await act(async () => open(0));
  const press = button('Tamamlandı').onPress;
  await act(async () => { await Promise.all([press(), press()]); });
  assert.deepEqual(sent, [['one', 'COMPLETED']]);
  assert.equal(props('FlatList').data[0].status, 'COMPLETED');
  assert.equal(props('Modal').visible, false);
});

test('a read-only task has no edit actions and can be dismissed', async t => {
  const { props, button, open } = await renderScreen(t, 'TasksScreen', taskApi, false);
  await act(async () => open(0));
  for (const label of ['Devam ediyor', 'Tamamlandı', 'İptal edildi']) assert.throws(() => button(label));
  await act(async () => button('Kapat').onPress());
  assert.equal(props('Modal').visible, false);
});

test('a fully checked-out stock line is empty and has no warehouse actions', async t => {
  const item = { _id: 'empty', trackingType: 'BULK', quantity: 0, status: 'AVAILABLE' };
  const { open, props, button } = await renderScreen(t, 'EquipmentScreen', {
    getEquipment: async () => ({ equipment: [item], page: 1, totalPages: 1 }),
    getEquipmentById: async () => ({ equipment: item }),
  });
  await act(async () => open(0));
  assert.equal(props('Modal').visible, true);
  assert.throws(() => button('Bakımda'));
  assert.throws(() => button('Kullanım dışı'));
});
