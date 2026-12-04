import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCharacterEntries, generateLineDrafts, generatePointDrafts, storylineNameFromDirectory, pickMainCharacter } from '../src/autogen.js';
import { buildDirectionEntry } from '../src/optimize.js';

// 只用字段名做测试夹具，不放任何人物描写内容。
const full = (name, grade) => [
  `姓名: ${name}`, `角色等级: "${grade}"`, '身份: 学生', '动机: 示例', '剧情钩子: 示例', '行为规则: 示例',
].join('\n');
const simple = (name, grade, func) => [
  `姓名: ${name}`, `角色等级: "${grade}"`, '身份: 学生', '剧情功能:', func ? `功能类型: "${func}"` : '',
].join('\n');

const qinBook = [
  { uid: 0, comment: '秦若菲', key: ['秦若菲'], content: full('秦若菲', 'SS') },
  { uid: 1, comment: '陈梦瑶', key: ['陈梦瑶'], content: simple('陈梦瑶', 'A', '竞争/情报/攻略入口') },
  { uid: 2, comment: '吴悠', key: ['吴悠'], content: simple('吴悠', 'B', '攻略入口/连接') },
  { uid: 3, comment: 'CWB角色世界书档案目录', key: ['CWB:角色档案目录'], disable: true, content: '目录' },
];

const xiaoBook = [
  { uid: 0, comment: '肖雨欣', key: ['肖雨欣'], content: full('肖雨欣', 'S') },
  { uid: 1, comment: '赵思琪', key: ['赵思琪'], content: full('赵思琪', 'S') },
  { uid: 2, comment: '夏樱', key: ['夏樱'], content: full('夏樱', 'B') },
  { uid: 3, comment: '陆晓晴', key: ['陆晓晴'], content: simple('陆晓晴', 'A', '情报连接/诱惑') },
  { uid: 4, comment: '陈思思', key: ['陈思思'], content: full('陈思思', 'A') },
  { uid: 5, comment: 'CWB目录｜___故事线02 肖雨欣', key: ['CWB:世界书目录'], disable: true, content: '姓名: 肖雨欣\n目录' },
  { uid: 6, comment: '动态-肖雨欣', key: ['动态'], content: '[档案类型] 动态档案\n[已知信息.0] 示例\n[剧情.0] 示例' },
  { uid: 7, comment: '陈默', key: ['陈默'], content: '' },
];

test('主线识别：CWB 目录里的故事线名优先（肖雨欣只是 S 级，仍是主线）', () => {
  assert.equal(storylineNameFromDirectory(xiaoBook)?.name, '肖雨欣');
  const { characters } = parseCharacterEntries(xiaoBook);
  assert.equal(pickMainCharacter(characters, '肖雨欣').name, '肖雨欣');
});

test('主线识别：没有目录名时取第一个 SS/SSS', () => {
  const { characters } = parseCharacterEntries(qinBook);
  assert.equal(pickMainCharacter(characters, null).name, '秦若菲');
});

test('自动生成：主线一条、配角按剧情功能分支、CWB 与方向条目绝不当成线', () => {
  const entries = [...qinBook, buildDirectionEntry('11______1.json', {})];
  const r = generateLineDrafts(entries, { worldBookId: '11______1.json' });
  assert.equal(r.ok, true);
  const names = r.value.drafts.map((d) => d.name);
  assert.ok(names.includes('秦若菲线'));
  assert.ok(names.includes('陈梦瑶线'));
  assert.ok(names.includes('吴悠线'));
  assert.equal(r.value.drafts.find((d) => d.name === '秦若菲线').kind, 'main');
  assert.equal(r.value.drafts.find((d) => d.name === '陈梦瑶线').kind, 'branch');
  assert.ok(r.value.drafts.every((d) => d.status === 'draft'));
  assert.equal(r.value.needsConfirm, true);
  assert.ok(r.value.skipped.some((s) => s.reason === 'cwb'));
  assert.ok(r.value.skipped.some((s) => s.reason === 'direction'));
});

test('自动生成：没有剧情功能的配角不自动成线（可手动建线）', () => {
  const r = generateLineDrafts(xiaoBook, { worldBookId: '02______4.json' });
  assert.equal(r.ok, true);
  const names = r.value.drafts.map((d) => d.name);
  assert.ok(names.includes('肖雨欣线')); // 目录名主线
  assert.ok(names.includes('陆晓晴线')); // 有剧情功能
  assert.ok(!names.includes('陈思思线')); // 充分版配角、无剧情功能
  assert.ok(r.value.skipped.some((s) => s.name === '陈思思' && s.reason === 'no-function'));
  assert.ok(r.value.skipped.some((s) => s.name === '动态-肖雨欣' && s.reason === 'cwb'));
  assert.ok(r.value.skipped.some((s) => s.name === '陈默' && s.reason === 'not-a-character'));
});

test('手动映射覆盖自动结果：改名、跳过、追加显式线', () => {
  const mapping = {
    '11______1.json': {
      rename: { '陈梦瑶线': '陈梦瑶线' },
      ignore: ['吴悠'],
      lines: [{ name: '吴悠线', stage: '延展', description: '手动指定的线', characters: ['吴悠'] }],
    },
  };
  const r = generateLineDrafts(qinBook, { worldBookId: '11______1.json', manualMapping: mapping });
  assert.equal(r.ok, true);
  const wu = r.value.drafts.find((d) => d.name === '吴悠线');
  assert.equal(wu.kind, 'manual');
  assert.equal(wu.stage, '延展');
  assert.equal(r.value.drafts.filter((d) => d.name === '吴悠线').length, 1);
});

test('点草稿：每条线一个开局点，无日期时标 needsDate、不编造日期', () => {
  const r = generateLineDrafts(qinBook, { worldBookId: '11______1.json' });
  const points = generatePointDrafts(r.value.drafts, { worldBookId: '11______1.json' });
  assert.equal(points.length, r.value.drafts.length);
  assert.ok(points.every((p) => p.status === 'draft' && p.needsDate === true && p.date === ''));
});
