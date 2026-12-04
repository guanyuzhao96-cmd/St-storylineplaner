import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCalendar, advanceCalendar, setCalendarDate, detectDates, isSameDay, pointsOnSameDay } from '../src/calendar.js';
import { createTheaterDraft, theaterText, THEATER_INJECT } from '../src/theater.js';
import { createCoordinate, groupCoordinatesByLine, removeCoordinate } from '../src/coords.js';
import { summarizeLine, addKeyPoint } from '../src/memory.js';
import { createAnnotation, grabFromChat, reconcileAnnotations } from '../src/ledger.js';
import { takeSnapshot, addSnapshot, restoreSnapshot, listSnapshots } from '../src/snapshot.js';
import { buildLineGenerationPrompt, buildPointCardPrompt, extractJsonBlock, scopedDataText } from '../src/prompts.js';
import { emptyData } from '../src/store.js';

test('历法：共享校园日历推进、设日期、检测日期、同日点', () => {
  const cal = createCalendar({ startDate: '2026-09-01' });
  assert.equal(cal.currentDate, '2026-09-01');
  assert.equal(advanceCalendar(cal, 1).value.currentDate, '2026-09-02');
  assert.equal(setCalendarDate(cal, '2026-09-10').value.currentDate, '2026-09-10');
  assert.equal(setCalendarDate(cal, '9月10日').ok, false);
  assert.equal(isSameDay('2026-09-10', '2026-09-10'), true);
  assert.equal(isSameDay('2026-09-10', '2026-09-11'), false);
  const found = detectDates('9月10日礼堂见，2026-09-11 排练', 2026);
  assert.deepEqual(found.map((f) => f.iso), ['2026-09-11', '2026-09-10']);
  const pairs = pointsOnSameDay(
    [{ date: '2026-09-10', title: '秦若菲线日程' }],
    [{ date: '2026-09-10', title: '肖雨欣线日程' }, { date: '2026-09-11', title: '另一天' }],
  );
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].date, '2026-09-10');
});

test('棱：小剧场草稿永远不注入主聊天', () => {
  assert.equal(THEATER_INJECT, false);
  const d = createTheaterDraft({ worldBookId: '11______1.json', lineId: 'line-1', lineName: '秦若菲线', title: '雨后', scene: '短场景' });
  assert.equal(d.ok, true);
  assert.equal(d.value.inject, false);
  assert.equal(d.value.status, 'draft');
  assert.ok(theaterText(d.value).includes('雨后'));
  assert.equal(createTheaterDraft({ worldBookId: '11______1.json' }).ok, false);
});

test('坐标：创建、按线分组、删除', () => {
  const a = createCoordinate({ worldBookId: '11______1.json', lineId: 'line-1', floorId: 128, label: '初遇' }).value;
  const b = createCoordinate({ worldBookId: '11______1.json', lineId: 'line-2', floorId: 200, label: '排练' }).value;
  const groups = groupCoordinatesByLine([a, b]);
  assert.equal(groups['line-1'].length, 1);
  assert.equal(groups['line-1'][0].label, '初遇');
  assert.equal(removeCoordinate([a, b], a.id).length, 1);
  assert.equal(createCoordinate({ worldBookId: '11______1.json', lineId: 'line-1' }).ok, false);
});

test('记忆：抽取式摘要只复述已有记录，不编造；要点去重', () => {
  const r = summarizeLine({
    worldBookId: '11______1.json', lineId: 'line-1',
    line: { name: '秦若菲线', stage: '延展' },
    points: [{ date: '2026-09-01', title: '开学日' }],
    outline: { nodes: [{ title: '开局' }, { title: '试探' }], currentNodeIndex: 1 },
    crossovers: [{ title: '社团联合活动' }],
  });
  assert.equal(r.ok, true);
  assert.ok(r.value.summary.includes('秦若菲线'));
  assert.ok(r.value.summary.includes('试探'));
  assert.ok(r.value.summary.includes('开学日'));
  assert.ok(r.value.summary.includes('社团联合活动'));
  const added = addKeyPoint(r.value, '开学日');
  assert.equal(added.value.keyPoints.filter((k) => k === '开学日').length, 1);
  assert.equal(addKeyPoint(r.value, '').ok, false);
});

test('暗账：批注三类、按关键词抓取、对账去重', () => {
  assert.equal(createAnnotation({ worldBookId: '11______1.json', lineId: 'line-1', kind: 'note', text: '批注' }).ok, true);
  assert.equal(createAnnotation({ worldBookId: '11______1.json', lineId: 'line-1', kind: '乱写', text: 'x' }).ok, false);
  const grabbed = grabFromChat(
    [{ mesId: 1, text: '今天秦若菲线推进了' }, { mesId: 2, text: '无关内容' }],
    { worldBookId: '11______1.json', lineId: 'line-1', markers: ['秦若菲线'] },
  );
  assert.equal(grabbed.length, 1);
  assert.equal(grabbed[0].kind, 'grab');
  const rec = reconcileAnnotations([
    { lineId: 'line-1', text: '同一句' }, { lineId: 'line-1', text: '同一句' }, { lineId: 'line-1', text: '另一句' },
  ]);
  assert.equal(rec.kept, 2);
  assert.equal(rec.duplicates, 1);
  assert.equal(rec.annotations.filter((a) => a.status === 'duplicate').length, 1);
});

test('快照：拍、列、恢复到某一张', () => {
  const data = emptyData();
  data.optimizeMode = true;
  const s = takeSnapshot(data, '测试快照');
  assert.equal(s.ok, true);
  const list = addSnapshot([], s.value);
  assert.equal(listSnapshots(list).length, 1);
  const r = restoreSnapshot(list, s.value.id);
  assert.equal(r.ok, true);
  assert.equal(r.value.data.optimizeMode, true);
  assert.equal(restoreSnapshot(list, '没有的id').ok, false);
});

test('提示词：只拼传入的作用域资料；JSON 解析只抠合法块', () => {
  const prompt = buildLineGenerationPrompt({
    lines: [{ name: '秦若菲线', stage: '起线', description: '主线', next: '' }],
    points: [], outlines: [], crossovers: [],
  }, [{ name: '秦若菲', role: '学生', grade: 'SS', template: 'full' }]);
  assert.ok(prompt.includes('秦若菲线'));
  assert.ok(prompt.includes('角色等级'));
  assert.ok(!prompt.includes('肖雨欣'));
  const pointPrompt = buildPointCardPrompt({ lines: [], points: [], outlines: [], crossovers: [] }, '补一个开学日的点');
  assert.ok(pointPrompt.includes('补一个开学日的点'));
  assert.equal(extractJsonBlock('```json\n{"a": 1}\n```').a, 1);
  assert.equal(extractJsonBlock('前面一堆话 {"lines": [{"name": "秦若菲线"}]} 后面一堆话').lines[0].name, '秦若菲线');
  assert.equal(extractJsonBlock('没有 JSON'), null);
  assert.equal(extractJsonBlock('{不是 json'), null);
  assert.equal(scopedDataText({}), '');
});
