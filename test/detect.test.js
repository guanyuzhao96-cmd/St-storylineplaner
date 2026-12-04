import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectCrossoverCandidates } from '../src/detect.js';

const books = [
  {
    worldBookId: '11______1.json', storylineId: '11______1.json',
    entries: [
      { name: '秦若菲', comment: '秦若菲' },
      { name: '陈梦瑶', comment: '陈梦瑶' },
      { name: '', comment: '社团联合活动' },
    ],
    points: [{ date: '2026-09-10', title: '秦若菲线日程' }],
  },
  {
    worldBookId: '02______4.json', storylineId: '02______4.json',
    entries: [
      { name: '肖雨欣', comment: '肖雨欣' },
      { name: '陈梦瑶', comment: '陈梦瑶' },
      { name: '', comment: '社团联合活动' },
    ],
    points: [{ date: '2026-09-10', title: '肖雨欣线日程' }, { date: '2026-09-11', title: '另一天' }],
  },
  {
    worldBookId: '08.json', storylineId: '08.json',
    entries: [{ name: '胡月媚', comment: '胡月媚' }],
    points: [{ date: '2026-09-12', title: '胡月媚线日程' }],
  },
];

test('自动检测：重名人物、同名事件、同日点都列成候选', () => {
  const c = detectCrossoverCandidates(books);
  const person = c.find((x) => x.type === 'person' && x.name === '陈梦瑶');
  assert.ok(person);
  assert.deepEqual([...person.storylineIds].sort(), ['02______4.json', '11______1.json']);
  const event = c.find((x) => x.type === 'event' && x.name === '社团联合活动');
  assert.ok(event);
  const date = c.find((x) => x.type === 'date' && x.name === '2026-09-10');
  assert.ok(date);
  // 只出现在一本书里的人 / 日期不成候选。
  assert.equal(c.some((x) => x.name === '胡月媚'), false);
  assert.equal(c.some((x) => x.type === 'date' && x.name === '2026-09-12'), false);
});

test('自动检测：CWB 与方向条目不参与，空输入返回空', () => {
  const withJunk = [
    { worldBookId: 'a', storylineId: 'a', entries: [{ name: 'CWB目录', comment: 'CWB目录' }], points: [] },
    { worldBookId: 'b', storylineId: 'b', entries: [{ name: 'CWB目录', comment: 'CWB目录' }], points: [] },
  ];
  assert.deepEqual(detectCrossoverCandidates(withJunk), []);
  assert.deepEqual(detectCrossoverCandidates([]), []);
  assert.deepEqual(detectCrossoverCandidates(null), []);
});
