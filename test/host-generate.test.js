import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHostAdapter } from '../src/host.js';

// 模拟一本世界书的宿主存储；loadWorldInfo 可配置是否过滤 disable 条目。
function mockHost({ filterDisable = false, generate = null } = {}) {
  let book = { entries: {} };
  const ctx = {
    chatMetadata: {},
    loadWorldInfo: async () => {
      const entries = { ...book.entries };
      if (filterDisable) for (const [k, e] of Object.entries(entries)) if (e.disable === true) delete entries[k];
      return { entries };
    },
    saveWorldInfo: async (_name, data) => { book = data; return true; },
    updateWorldInfoList: async () => {},
  };
  if (generate === 'quiet') ctx.generateQuietPrompt = async (prompt) => `回声：${String(prompt).slice(0, 20)}`;
  if (generate === 'raw') ctx.generateRaw = async (prompt) => `raw：${String(prompt).slice(0, 20)}`;
  if (generate === 'throw-then-raw') {
    ctx.generateQuietPrompt = async () => { throw new Error('quiet 坏了'); };
    ctx.generateRaw = async () => 'raw 兜底成功';
  }
  if (generate === 'empty') ctx.generateQuietPrompt = async () => '   ';
  return { host: createHostAdapter({ contextGetter: () => ctx }), getBook: () => book, ctx };
}

test('LLM 生成：generateQuietPrompt 可用时走宿主模型', async () => {
  const { host } = mockHost({ generate: 'quiet' });
  assert.equal(host.getGenerateCapability(), 'quiet-prompt');
  const r = await host.generate('你好');
  assert.equal(r.ok, true);
  assert.equal(r.via, 'generateQuietPrompt');
  assert.ok(r.text.startsWith('回声：'));
});

test('LLM 生成：quiet 抛错时退到 generateRaw；都没有时诚实返回手动草稿模式', async () => {
  const { host } = mockHost({ generate: 'throw-then-raw' });
  const r = await host.generate('你好');
  assert.equal(r.ok, true);
  assert.equal(r.via, 'generateRaw');
  const none = createHostAdapter({ contextGetter: () => ({}) });
  assert.equal(none.getGenerateCapability(), 'none');
  const r2 = await none.generate('你好');
  assert.equal(r2.ok, false);
  assert.equal(r2.error, 'llm-unavailable');
  assert.equal(r2.mode, 'manual-draft');
  const noHost = createHostAdapter({ contextGetter: null });
  const r3 = await noHost.generate('你好');
  assert.equal(r3.mode, 'manual-draft');
});

test('LLM 生成：空输出按失败处理，不冒充已生成', async () => {
  const { host } = mockHost({ generate: 'empty' });
  const r = await host.generate('你好');
  assert.equal(r.ok, false);
  assert.equal(r.error, 'empty-output');
  assert.equal(r.mode, 'manual-draft');
});

test('世界书读取：loadWorldInfo 的对象 / 数组两种 entries 都能读', async () => {
  const { host, ctx } = mockHost();
  ctx.loadWorldInfo = async () => ({ entries: { 0: { comment: '秦若菲', content: '姓名: 秦若菲' }, 1: { comment: '陈梦瑶', content: '姓名: 陈梦瑶' } } });
  assert.equal((await host.loadWorldBookEntries('11______1.json')).length, 2);
  ctx.loadWorldInfo = async () => ({ entries: [{ comment: '秦若菲' }, { comment: '陈梦瑶' }] });
  assert.equal((await host.loadWorldBookEntries('11______1.json')).length, 2);
  ctx.loadWorldInfo = async () => { throw new Error('读失败'); };
  assert.deepEqual(await host.loadWorldBookEntries('11______1.json'), []);
});

test('已开世界书：chatMetadata.world_info 也能识别', () => {
  const host = createHostAdapter({ contextGetter: () => ({ chatMetadata: { world_info: ['11______1.json', '02______4.json'] } }) });
  const books = host.getOpenWorldBooks();
  assert.equal(books.length, 2);
  assert.equal(books[0].id, '11______1.json');
});

test('方向条目：宿主能读到 disable 条目时走标准方案', async () => {
  const { host, getBook } = mockHost({ filterDisable: false });
  const r = await host.ensureDirectionEntry('11______1.json', '11______1.json', { currentNode: '试探' });
  assert.equal(r.ok, true);
  assert.equal(r.mode, 'direct');
  assert.equal(r.state, 'saved');
  const stored = Object.values(getBook().entries);
  assert.equal(stored.length, 1);
  assert.equal(stored[0].disable, true);
  const read = await host.readDirectionEntry('11______1.json', '11______1.json');
  assert.equal(read.found, true);
  assert.equal(read.mode, 'direct');
});

test('方向条目：宿主过滤 disable 条目时自动改用备用方案重写', async () => {
  const { host, getBook } = mockHost({ filterDisable: true });
  const r = await host.ensureDirectionEntry('11______1.json', '11______1.json', { currentNode: '试探' });
  assert.equal(r.ok, true);
  assert.equal(r.mode, 'fallback');
  assert.equal(r.state, 'saved');
  const stored = Object.values(getBook().entries);
  assert.equal(stored.length, 1);
  assert.equal(stored[0].disable, false);
  assert.ok(stored[0].key[0].includes('__slp-direction-'));
  const read = await host.readDirectionEntry('11______1.json', '11______1.json');
  assert.equal(read.found, true);
});
