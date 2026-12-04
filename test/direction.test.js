import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDirectionEntry, buildDirectionEntryFallback, isDirectionEntry,
  shouldInjectEntry, resolveDirectionEntryMode, parseDirectionContent, buildDirectionDraft,
} from '../src/optimize.js';
import { DIRECTION_KEY_TOKEN } from '../src/templates.js';
import { createOutline } from '../src/outline.js';
import { createLine } from '../src/lines.js';

test('方向草稿：按当前点线面生成，不编造没有的字段', () => {
  const outline = createOutline({
    worldBookId: '11______1.json', title: '秦若菲线大纲',
    nodes: [{ title: '开局' }, { title: '试探' }, { title: '收束' }], currentNodeIndex: 1,
  }).value;
  const line = createLine({ worldBookId: '11______1.json', name: '秦若菲线', stage: '延展', next: '下一次偶遇' }).value;
  const d = buildDirectionDraft({ points: [], lines: [line], outlines: [outline], crossovers: [{ title: '社团联合活动' }] });
  assert.equal(d.currentNode, '试探');
  assert.ok(d.next.includes('下一次偶遇'));
  assert.equal(d.goal, '秦若菲线大纲');
  assert.deepEqual(d.crossovers, ['社团联合活动']);
  // 空输入不编造。
  const empty = buildDirectionDraft({});
  assert.equal(empty.currentNode, '');
  assert.equal(empty.next, '');
  assert.equal(empty.forbidden, '');
});

test('方向条目回退方案：disable:false，但 key 仍永不触发、仍不注入', () => {
  const fb = buildDirectionEntryFallback('11______1.json', { currentNode: '试探', next: '偶遇' });
  assert.equal(fb.disable, false);
  assert.ok(fb.key[0].includes(DIRECTION_KEY_TOKEN));
  assert.ok(isDirectionEntry(fb));
  assert.equal(shouldInjectEntry(fb), false);
  assert.ok(fb.comment.includes('备用'));
  const std = buildDirectionEntry('11______1.json', { currentNode: '试探' });
  assert.equal(std.disable, true);
  assert.equal(resolveDirectionEntryMode(std), 'direct');
  assert.equal(resolveDirectionEntryMode(null), 'fallback');
});

test('方向条目解析往返：生成 -> 解析回六个字段', () => {
  const entry = buildDirectionEntry('11______1.json', {
    currentNode: '试探', next: '下一次偶遇', pace: '慢', goal: '重建信任', forbidden: '当众羞辱', crossovers: ['社团活动'],
  });
  const parsed = parseDirectionContent(entry.content);
  assert.equal(parsed.currentNode, '试探');
  assert.equal(parsed.next, '下一次偶遇');
  assert.equal(parsed.pace, '慢');
  assert.equal(parsed.goal, '重建信任');
  assert.equal(parsed.forbidden, '当众羞辱');
  assert.deepEqual(parsed.crossovers, ['社团活动']);
});
