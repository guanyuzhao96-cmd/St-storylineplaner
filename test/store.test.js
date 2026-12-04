import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHostAdapter } from '../src/host.js';
import { createStore, STORE_KEY } from '../src/store.js';
import { createPoint } from '../src/point.js';
import { createLine } from '../src/lines.js';
import { createOutline } from '../src/outline.js';

test('保存语义诚实命名：applyLocal 只返回 local-applied，不叫 confirmed', async () => {
  const host = createHostAdapter({ contextGetter: null });
  const store = createStore(host);
  const r = store.applyLocal((d) => ({ ...d, optimizeMode: true }));
  assert.equal(r.state, 'local-applied');
  assert.equal(store.read().optimizeMode, true);
  // 宿主不可用时，saveConfirmed 必须诚实返回 host-unavailable，而不是 confirmed。
  const s = await store.saveConfirmed((d) => d);
  assert.equal(s.state, 'host-unavailable');
});

test('宿主可用但未返回成功标记时，不叫 confirmed', async () => {
  const md = {};
  const host = createHostAdapter({
    contextGetter: () => ({ chatMetadata: md, saveMetadata: async () => undefined }),
  });
  const store = createStore(host);
  const s = await store.saveConfirmed((d) => d);
  assert.equal(s.state, 'local-applied');
});

test('宿主明确成功时才叫 confirmed', async () => {
  const md = {};
  const host = createHostAdapter({
    contextGetter: () => ({ chatMetadata: md, saveMetadata: async () => true }),
  });
  const store = createStore(host);
  const s = await store.saveConfirmed((d) => d);
  assert.equal(s.state, 'confirmed');
});

test('按世界书分键存储：两条线的点互不干扰', () => {
  const host = createHostAdapter({ contextGetter: null });
  const store = createStore(host);
  const p1 = createPoint({ worldBookId: '11______1.json', title: '秦若菲线日程', date: '2026-09-01' });
  const p2 = createPoint({ worldBookId: '02______4.json', title: '肖雨欣线日程', date: '2026-09-01' });
  assert.equal(p1.ok, true);
  store.applyWorldBook('11______1.json', { points: [p1.value] });
  store.applyWorldBook('02______4.json', { points: [p2.value] });
  assert.equal(store.readWorldBook('11______1.json').points[0].title, '秦若菲线日程');
  assert.equal(store.readWorldBook('02______4.json').points[0].title, '肖雨欣线日程');
  assert.equal(store.read()[STORE_KEY] ?? store.read().version, 1);
});

test('点/线/面校验：缺 worldBookId、缺标题、线名超长、阶段非法都要失败', () => {
  assert.equal(createPoint({ title: '没有归属' }).ok, false);
  assert.equal(createPoint({ worldBookId: '11______1.json', title: '' }).ok, false);
  assert.equal(createLine({ worldBookId: '11______1.json', name: '这条线名超过十个字了啊' }).ok, false);
  assert.equal(createLine({ worldBookId: '11______1.json', name: '秦若菲线', stage: '不存在的阶段' }).ok, false);
  const o = createOutline({ worldBookId: '11______1.json', title: '秦若菲线大纲', nodes: [{ title: '开局' }], currentNodeIndex: 5 });
  assert.equal(o.ok, false);
});

test('锁线保护：锁住的线不可改名、不可改归属', async () => {
  const { updateLine } = await import('../src/lines.js');
  const line = createLine({ worldBookId: '11______1.json', name: '秦若菲线', locked: true }).value;
  assert.equal(updateLine(line, { name: '改名' }).ok, false);
  assert.equal(updateLine(line, { stage: '延展' }).ok, true);
});
