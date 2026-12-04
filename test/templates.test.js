import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectTemplate, checkTemplateFields, buildDirectionEntry, isDirectionEntry, shouldInjectEntry } from '../src/optimize.js';
import { TEMPLATE_FULL, TEMPLATE_SIMPLE, TEMPLATE_CWB, TEMPLATE_UNKNOWN, DIRECTION_KEY_TOKEN } from '../src/templates.js';

// 只用字段名做模板识别，不放任何人物描写内容。
const fullSample = [
  '姓名: 示例', '年龄: "20"', '身份: 学生', '背景环境: 校园', '角色等级: "SS"',
  '核心设定: 示例', '外貌:', '性格:', '动机:', '背景经历:', '与主角关系:',
  '人际关系:', '社交模式:', '剧情钩子:', '行为规则:', '语言:', '角色扮演规则:',
].join('\n');

const simpleSample = [
  '姓名: 示例', '年龄: "20"', '身份: 学生', '角色等级: "A"',
  '核心设定: 示例', '外貌:', '性格:', '背景经历:', '剧情功能:',
  '欲望状态:', '与主角关系:', '人际关系:', '事后变化:', '语言:', '角色扮演规则:',
].join('\n');

const cwbSample = '[档案类型] 动态档案\n[姓名] 示例\n[已知信息.0] 示例\n[剧情.0] 示例\n';

test('模板识别：充分版 / 简单版 / CWB 三类', () => {
  assert.equal(detectTemplate(fullSample), TEMPLATE_FULL);
  assert.equal(detectTemplate(simpleSample), TEMPLATE_SIMPLE);
  assert.equal(detectTemplate(cwbSample), TEMPLATE_CWB);
  assert.equal(detectTemplate(''), TEMPLATE_UNKNOWN);
  assert.equal(detectTemplate('姓名: 示例\n'), TEMPLATE_UNKNOWN);
});

test('简单版不判为缺充分版字段', () => {
  const r = checkTemplateFields(simpleSample, TEMPLATE_SIMPLE);
  assert.equal(r.ok, true);
  // 简单版的字段清单里根本没有“动机 / 剧情钩子 / 行为规则”，所以不算缺失。
  assert.ok(!r.value.missing.includes('动机'));
  assert.ok(!r.value.missing.includes('剧情钩子'));
  assert.ok(!r.value.missing.includes('行为规则'));
});

test('充分版缺字段时才报缺失', () => {
  const r = checkTemplateFields('姓名: 示例\n动机: 示例\n', TEMPLATE_FULL);
  assert.equal(r.ok, true);
  assert.ok(r.value.missing.includes('剧情钩子'));
  assert.ok(r.value.missing.includes('行为规则'));
});

test('CWB 档案跳过优化', () => {
  const r = checkTemplateFields(cwbSample, TEMPLATE_CWB);
  assert.equal(r.ok, false);
});

test('隐藏方向条目：key 永不触发，且不注入主聊天', () => {
  const entry = buildDirectionEntry('11______1.json', {
    currentNode: '复合试探', next: '下一次偶遇', pace: '慢', goal: '重建信任', forbidden: '当众羞辱', crossovers: ['社团活动'],
  });
  assert.equal(entry.disable, true);
  assert.equal(entry.constant, false);
  assert.ok(entry.key[0].includes(DIRECTION_KEY_TOKEN));
  assert.ok(isDirectionEntry(entry));
  assert.equal(shouldInjectEntry(entry), false);
  // 永不触发：key 是一个带下划线和十六进制的 token，不会出现在正常聊天文本里。
  const chatLines = ['今天去上课', '秦若菲来了', '肖雨欣在训练', '桃李杯排练', '你好', 'direction', '故事线'];
  for (const line of chatLines) assert.ok(!line.includes(entry.key[0]), `key 不应出现在：${line}`);
  assert.ok(!entry.key[0].includes('秦若菲'));
});

test('普通条目可以注入，禁用条目不注入', () => {
  assert.equal(shouldInjectEntry({ disable: false, key: ['秦若菲'] }), true);
  assert.equal(shouldInjectEntry({ disable: true, key: ['秦若菲'] }), false);
  assert.equal(shouldInjectEntry(null), false);
});
