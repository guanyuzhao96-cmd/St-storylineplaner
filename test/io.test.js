import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportWorldBook, importWorldBook, EXPORT_FORMAT } from '../src/io.js';
import { emptyData } from '../src/store.js';
import { createPoint } from '../src/point.js';
import { createLine } from '../src/lines.js';
import { createCrossover } from '../src/crossover.js';

function sampleData() {
  const data = emptyData();
  const p = createPoint({ worldBookId: '11______1.json', title: '秦若菲线日程', date: '2026-09-01' }).value;
  const l = createLine({ worldBookId: '11______1.json', name: '秦若菲线', description: '主线' }).value;
  const c = createCrossover({
    title: '社团联合活动',
    storylineIds: ['11______1.json', '02______4.json'],
    shared: { date: '2026-09-10', location: '礼堂', outcome: '活动顺利结束', participants: [] },
  }).value;
  data.byWorldBook['11______1.json'] = { points: [p], lines: [l], outlines: [], crossovers: [c] };
  data.directionEntries = { '11______1.json': { mode: 'direct', updatedAt: '2026-01-01T00:00:00.000Z' } };
  return data;
}

test('导入导出往返：导出再合并导入，数据完整', () => {
  const data = sampleData();
  const exp = exportWorldBook(data, '11______1.json');
  assert.equal(exp.ok, true);
  assert.equal(exp.value.format, EXPORT_FORMAT);
  assert.equal(exp.value.points.length, 1);
  assert.equal(exp.value.lines.length, 1);
  assert.equal(exp.value.crossovers.length, 1);
  assert.equal(exp.value.direction.mode, 'direct');
  const fresh = emptyData();
  const imp = importWorldBook(exp.value, fresh, '11______1.json', { mode: 'merge' });
  assert.equal(imp.ok, true);
  assert.equal(imp.value.imported.points, 1);
  assert.equal(imp.value.imported.lines, 1);
  assert.equal(imp.value.data.byWorldBook['11______1.json'].points[0].title, '秦若菲线日程');
  assert.equal(imp.value.data.directionEntries['11______1.json'].mode, 'direct');
});

test('导入导出：重复合并导入时冲突跳过并报告；replace 整体替换', () => {
  const data = sampleData();
  const exp = exportWorldBook(data, '11______1.json').value;
  const twice = importWorldBook(exp, data, '11______1.json', { mode: 'merge' });
  assert.equal(twice.ok, true);
  assert.equal(twice.value.imported.points, 0);
  assert.equal(twice.value.skipped.conflicts.length, 3); // 1 点 + 1 线 + 1 交叉
  assert.equal(twice.value.data.byWorldBook['11______1.json'].points.length, 1);
  const replaced = importWorldBook({ ...exp, points: [] }, data, '11______1.json', { mode: 'replace' });
  assert.equal(replaced.ok, true);
  assert.equal(replaced.value.data.byWorldBook['11______1.json'].points.length, 0);
  assert.equal(replaced.value.data.byWorldBook['11______1.json'].lines.length, 1);
});

test('导入导出：非法 JSON、错格式、错版本、无 worldBookId 都失败', () => {
  const data = sampleData();
  assert.equal(importWorldBook('不是 json', data, '11______1.json').ok, false);
  assert.equal(importWorldBook({ format: '别的格式', version: 1 }, data, '11______1.json').ok, false);
  assert.equal(importWorldBook({ format: EXPORT_FORMAT, version: 99 }, data, '11______1.json').ok, false);
  assert.equal(importWorldBook({ format: EXPORT_FORMAT, version: 1 }, data, '').ok, false);
  assert.equal(exportWorldBook(data, '').ok, false);
});

test('导入导出：非法记录记入 skipped.invalid，不中断整批', () => {
  const data = sampleData();
  const exp = exportWorldBook(data, '11______1.json').value;
  exp.lines.push({ name: '这条线名超过十个字了啊', stage: '起线' }); // 缺 worldBookId、名超长
  const imp = importWorldBook(exp, emptyData(), '11______1.json', { mode: 'merge' });
  assert.equal(imp.ok, true);
  assert.equal(imp.value.imported.lines, 1);
  assert.equal(imp.value.skipped.invalid.length, 1);
});
