import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveScope, filterByScope, groupByWorldBook, buildInjectionText } from '../src/scope.js';

// 样例只用名字 + 身份 + 等级，不含任何成人向内容。
const qin = { worldBookId: '11______1.json', storylineId: '11______1.json', title: '秦若菲线日程', date: '2026-09-01', description: '开学日' };
const xiao = { worldBookId: '02______4.json', storylineId: '02______4.json', title: '肖雨欣线日程', date: '2026-09-01', description: '啦啦队训练' };
const hu = { worldBookId: '08.json', storylineId: '08.json', title: '胡月媚线日程', date: '2026-09-02', description: '桃李杯排练' };
const unbound = { title: '未绑定日程', date: '2026-09-03', description: '没有世界书归属' };

test('单本世界书：只显示该本的点线面', () => {
  const scope = resolveScope([{ id: '11______1.json', name: '秦若菲线' }]);
  assert.deepEqual(filterByScope([qin, xiao, hu], scope), [qin]);
  assert.equal(scope.isEmpty, false);
});

test('多本都显示：按世界书分组，互不混淆', () => {
  const scope = resolveScope([{ id: '11______1.json' }, { id: '02______4.json' }]);
  assert.deepEqual(filterByScope([qin, xiao, hu], scope), [qin, xiao]);
  const groups = groupByWorldBook([qin, xiao, hu], scope);
  assert.equal(groups['11______1.json'].items.length, 1);
  assert.equal(groups['02______4.json'].items.length, 1);
  assert.equal(groups['08.json'], undefined);
});

test('一本都没开：显示空作用域，绝不回退到显示全部', () => {
  const scope = resolveScope([]);
  assert.equal(scope.isEmpty, true);
  assert.deepEqual(filterByScope([qin, xiao, hu], scope), []);
  // 注入只接收已过滤的资料：空作用域过滤后为空，注入文本为空。
  assert.equal(buildInjectionText({ points: filterByScope([qin, xiao], scope) }), '');
});

test('未绑定记录一律隐藏', () => {
  const scope = resolveScope([{ id: '11______1.json' }]);
  assert.deepEqual(filterByScope([unbound, qin], scope), [qin]);
});

test('每本世界书可单独开关点/线/面', () => {
  const scope = resolveScope([{ id: '11______1.json' }], { '11______1.json': { point: false, line: true } });
  assert.equal(scope.storylines[0].enabled.point, false);
  assert.equal(scope.storylines[0].enabled.line, true);
  assert.equal(scope.storylines[0].enabled.outline, true);
});
