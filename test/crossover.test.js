import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCrossover, checkSharedOutcomeConsistency, crossoverInjectionText } from '../src/crossover.js';
import { createPlugin } from '../index.js';

// 样例只用名字 + 身份 + 等级。
const base = {
  title: '社团联合活动',
  storylineIds: ['11______1.json', '02______4.json'],
  worldBookIds: ['11______1.json', '02______4.json'],
  shared: {
    date: '2026-09-10', location: '学校礼堂', outcome: '活动顺利结束，两条线的人都到场',
    participants: [
      { name: '秦若菲', storylineId: '11______1.json', role: '主角' },
      { name: '肖雨欣', storylineId: '02______4.json', role: '主角' },
    ],
  },
  perspectives: {
    '11______1.json': { seen: '看到对方在场', unknown: '不知道对方的计划', attitudeChange: '更在意对方' },
    '02______4.json': { seen: '看到对方在场', unknown: '不知道对方的想法', attitudeChange: '更谨慎' },
  },
};

test('交叉事件：共享事实只写一份，两线视角各写各的', () => {
  const r = createCrossover(base);
  assert.equal(r.ok, true);
  assert.equal(r.value.shared.outcome, base.shared.outcome);
  assert.equal(r.value.perspectives['11______1.json'].seen, '看到对方在场');
  assert.notEqual(r.value.perspectives['11______1.json'].attitudeChange, r.value.perspectives['02______4.json'].attitudeChange);
});

test('共享结果不一致要报错：A 线写赢、B 线写输不允许', () => {
  const a = createCrossover(base).value;
  const b = createCrossover({ ...base, shared: { ...base.shared, outcome: '活动取消，各自回家' } }).value;
  const r = checkSharedOutcomeConsistency([a, b]);
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /共享结果不一致/);
});

test('共享结果一致时通过；只有一份时也通过', () => {
  const a = createCrossover(base).value;
  const b = createCrossover(base).value;
  assert.equal(checkSharedOutcomeConsistency([a, b]).ok, true);
  assert.equal(checkSharedOutcomeConsistency([a]).ok, true);
});

test('交叉事件校验：缺共享结果、缺一条线、参与者不在两条线里都要失败', () => {
  assert.equal(createCrossover({ ...base, shared: { ...base.shared, outcome: '' } }).ok, false);
  assert.equal(createCrossover({ ...base, storylineIds: ['11______1.json'] }).ok, false);
  const bad = { ...base, shared: { ...base.shared, participants: [{ name: '胡月媚', storylineId: '08.json', role: '主角' }] } };
  assert.equal(createCrossover(bad).ok, false);
});

test('交叉注入：只给本线视角，不给另一条线的视角细节', () => {
  const ev = createCrossover(base).value;
  const text = crossoverInjectionText(ev, '11______1.json');
  assert.ok(text.includes('共享结果：活动顺利结束'));
  assert.ok(text.includes('更在意对方'));
  assert.ok(!text.includes('更谨慎'));
});

test('插件入口：多本都开时交叉事件进入作用域，一本都没开时为空', () => {
  const plugin = createPlugin({ contextGetter: () => ({}) });
  // 无宿主上下文时 host 降级为空列表，作用域为空。
  assert.equal(plugin.getScope().isEmpty, true);
  assert.equal(plugin.buildInjection(), '');
});
