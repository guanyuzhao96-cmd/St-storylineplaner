import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCrossover, checkSharedOutcomeConsistency, crossoverInjectionText, setMerge } from '../src/crossover.js';

const base3 = {
  title: '三线同场活动',
  storylineIds: ['11______1.json', '02______4.json', '08.json'],
  worldBookIds: ['11______1.json', '02______4.json', '08.json'],
  shared: {
    date: '2026-09-10', location: '学校礼堂', outcome: '活动顺利结束，三条线的人都到场',
    participants: [
      { name: '秦若菲', storylineId: '11______1.json', role: '主角' },
      { name: '肖雨欣', storylineId: '02______4.json', role: '主角' },
      { name: '胡月媚', storylineId: '08.json', role: '主角' },
    ],
  },
  perspectives: {
    '11______1.json': { seen: '看到另外两条线的人', unknown: '不知道对方的计划', attitudeChange: '更在意对方' },
    '02______4.json': { seen: '看到另外两条线的人', unknown: '', attitudeChange: '更谨慎' },
    '08.json': { seen: '看到另外两条线的人', unknown: '', attitudeChange: '保持距离' },
  },
};

test('交叉事件：3 条线同场可以通过', () => {
  const r = createCrossover(base3);
  assert.equal(r.ok, true);
  assert.equal(r.value.storylineIds.length, 3);
  assert.equal(r.value.perspectives['08.json'].attitudeChange, '保持距离');
  assert.equal(r.value.merge.enabled, false);
});

test('交叉事件：少于两条、重复的线都要失败', () => {
  assert.equal(createCrossover({ ...base3, storylineIds: ['11______1.json'] }).ok, false);
  assert.equal(createCrossover({ ...base3, storylineIds: ['11______1.json', '11______1.json'] }).ok, false);
});

test('合流选项：默认关闭；勾选必须写共享后续；注入含合流后续、不含别线视角', () => {
  const ev = createCrossover(base3).value;
  assert.equal(setMerge(ev, true, '').ok, false);
  const merged = setMerge(ev, true, '三条线一起筹备下一场演出').value;
  assert.equal(merged.merge.enabled, true);
  const text = crossoverInjectionText(merged, '11______1.json');
  assert.ok(text.includes('合流后续（各线共享）：三条线一起筹备下一场演出'));
  assert.ok(text.includes('更在意对方'));
  assert.ok(!text.includes('更谨慎'));
  assert.ok(!text.includes('保持距离'));
  const off = setMerge(merged, false).value;
  assert.equal(off.merge.enabled, false);
});

test('合流直接写在创建里也校验', () => {
  const bad = createCrossover({ ...base3, merge: { enabled: true, continuation: '' } });
  assert.equal(bad.ok, false);
  const good = createCrossover({ ...base3, merge: { enabled: true, continuation: '一起筹备' } });
  assert.equal(good.ok, true);
});

test('三份记录共享结果不一致要报错，一致则通过', () => {
  const a = createCrossover(base3).value;
  const b = createCrossover({ ...base3, shared: { ...base3.shared, outcome: '活动取消' } }).value;
  assert.equal(checkSharedOutcomeConsistency([a, b, a]).ok, false);
  assert.equal(checkSharedOutcomeConsistency([a, a, a]).ok, true);
});
