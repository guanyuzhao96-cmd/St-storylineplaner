import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBackup, addBackup, findBackup, listBackups, restoreBackup, removeBackup, MAX_BACKUPS } from '../src/backup.js';
import { applyOptimizeEdit, diffFields } from '../src/optimize.js';

const simpleSample = [
  '姓名: 示例', '角色等级: "A"', '身份: 学生', '剧情功能:', '功能类型: "攻略入口/连接"',
  '与主角关系: 示例', '语言: 示例',
].join('\n');

const fullSample = [
  '姓名: 示例', '角色等级: "SS"', '身份: 学生', '动机: 原动机', '剧情钩子: 原钩子', '行为规则: 原规则',
].join('\n');

test('备份：创建、追加、回退取回原内容', () => {
  const b = createBackup(simpleSample, { worldBookId: '11______1.json', characterName: '陈梦瑶', template: 'simple' });
  assert.equal(b.ok, true);
  assert.equal(b.value.originalContent, simpleSample);
  assert.equal(b.value.template, 'simple');
  let list = addBackup([], b.value);
  assert.equal(list.length, 1);
  const r = restoreBackup(list, b.value.id);
  assert.equal(r.ok, true);
  assert.equal(r.value.content, simpleSample);
  assert.equal(r.value.characterName, '陈梦瑶');
  assert.equal(restoreBackup(list, '不存在的id').ok, false);
  assert.equal(findBackup(list, b.value.id).id, b.value.id);
  assert.equal(removeBackup(list, b.value.id).length, 0);
});

test('备份：超过上限时只留最近的', () => {
  let list = [];
  for (let i = 0; i < MAX_BACKUPS + 5; i++) {
    const b = createBackup(`内容${i}`, { worldBookId: '11______1.json', characterName: '陈梦瑶', template: 'simple' });
    list = addBackup(list, { ...b.value, createdAt: `2026-01-${String(i + 1).padStart(2, '0')}T00:00:00.000Z` });
  }
  assert.equal(list.length, MAX_BACKUPS);
  assert.ok(list.every((x) => x.originalContent !== '内容0'));
});

test('备份列表：按时间倒序、可按世界书过滤', () => {
  const a = createBackup('甲', { worldBookId: '11______1.json', characterName: '秦若菲', template: 'full' }).value;
  const b = createBackup('乙', { worldBookId: '02______4.json', characterName: '肖雨欣', template: 'full' }).value;
  const list = addBackup(addBackup([], { ...a, createdAt: '2026-01-01T00:00:00.000Z' }), { ...b, createdAt: '2026-01-02T00:00:00.000Z' });
  assert.equal(listBackups(list)[0].characterName, '肖雨欣');
  assert.equal(listBackups(list, '11______1.json').length, 1);
});

test('模板内优化：简单版改自己的字段可以，改充分版字段拒绝升版', () => {
  const ok = applyOptimizeEdit(simpleSample, 'simple', { '剧情功能': '功能类型: "情报连接"' });
  assert.equal(ok.ok, true);
  assert.ok(ok.value.content.includes('情报连接'));
  assert.ok(!ok.value.content.includes('动机'));
  const bad = applyOptimizeEdit(simpleSample, 'simple', { '动机': '新动机' });
  assert.equal(bad.ok, false);
  assert.match(bad.errors[0], /拒绝升版/);
  const bad2 = applyOptimizeEdit(simpleSample, 'simple', { '剧情钩子': '新钩子', '行为规则': '新规则' });
  assert.equal(bad2.ok, false);
});

test('模板内优化：充分版改动机可以；CWB 拒绝；改前改后对照只列变化字段', () => {
  const r = applyOptimizeEdit(fullSample, 'full', { '动机': '新动机' });
  assert.equal(r.ok, true);
  assert.ok(r.value.content.includes('新动机'));
  assert.ok(r.value.content.includes('原钩子'));
  const changed = r.value.diff.filter((d) => d.changed);
  assert.equal(changed.length, 1);
  assert.equal(changed[0].field, '动机');
  assert.equal(changed[0].before, '原动机');
  assert.equal(changed[0].after, '新动机');
  assert.equal(applyOptimizeEdit('[档案类型] 动态档案', 'cwb', { '动机': 'x' }).ok, false);
  assert.equal(applyOptimizeEdit('姓名: 示例', 'unknown', { '动机': 'x' }).ok, false);
  assert.deepEqual(diffFields(fullSample, fullSample, 'full').filter((d) => d.changed), []);
});
