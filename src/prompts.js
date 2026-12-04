// 提示词构造器（纯函数）：所有 LLM 生成的提示词都从这里拼。
// 规则：
// 1. 只放调用方传进来的“已按世界书过滤”的资料，绝不自己放宽作用域；
// 2. 角色资料只带模板字段名 + 姓名 / 身份 / 等级，不带任何人物描写细节；
// 3. 每个生成提示词都带严格的 JSON 输出合同，模型只返回 JSON，
// 解析失败时调用方按“手动草稿模式”处理，不编造结果；
// 4. 不写死任何模型名 / API key / 密钥，生成走 host.generate()（宿主已配好的模型）。

import { FULL_FIELDS, SIMPLE_FIELDS} from './templates.js';

// 从模型返回文本里抠出 JSON：先找 ```json 代码块，再找第一个 {...}，
// 都找不到返回 null（调用方不猜、不补，按失败处理）。
export function extractJsonBlock(text) {
const raw = String(text?? '');
const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
const candidate = fenced? fenced[1]: raw;
const start = candidate.indexOf('{');
if (start === -1) return null;
let depth = 0;
let inStr = false;
let esc = false;
for (let i = start; i < candidate.length; i++) {
const ch = candidate[i];
if (inStr) {
if (esc) esc = false;
else if (ch === '\\') esc = true;
else if (ch === '"') inStr = false;
continue;
}
if (ch === '"') inStr = true;
else if (ch === '{') depth++;
else if (ch === '}') {
depth--;
if (depth === 0) {
try { return JSON.parse(candidate.slice(start, i + 1));} catch { return null;}
}
}
}
return null;
}

const JSON_CONTRACT = `只返回一个 JSON 对象，不要写任何解释、不要用 Markdown 包裹之外的文字。
字段缺失时用空字符串或空数组，不要编造不存在的人物、日期或事件。`;

// 作用域资料包：点/线/面/交叉只列标题、阶段、日期、结果，不含正文细节。
export function scopedDataText({ points = [], lines = [], outlines = [], crossovers = []} = {}) {
const parts = [];
if (lines.length) parts.push(`[线]\n${lines.map((l) => `- ${l.name}（${l.stage}）：${l.description?? ''}；下一步：${l.next?? ''}`).join('\n')}`);
if (points.length) parts.push(`[点]\n${points.map((p) => `- ${p.date?? ''} ${p.title}：${p.description?? ''}`).join('\n')}`);
if (outlines.length) {
parts.push(`[面]\n${outlines.map((o) => `- ${o.title}：当前节点「${o.nodes?.[o.currentNodeIndex?? 0]?.title?? ''}」；节点：${(o.nodes?? []).map((n) => n.title).join(' / ')}`).join('\n')}`);
}
if (crossovers.length) parts.push(`[交叉事件]\n${crossovers.map((c) => `- ${c.title}（${(c.storylineIds?? []).join(' + ')}）：共享结果 ${c.shared?.outcome?? ''}`).join('\n')}`);
return parts.join('\n\n');
}

// 角色资料包：只列姓名 / 身份 / 等级 / 模板类型 / 本模板字段名，不放描写内容。
export function characterPackText(characters = []) {
return characters.map((c) => {
const fields = c.template === 'full'? FULL_FIELDS: c.template === 'simple'? SIMPLE_FIELDS: [];
return `- ${c.name}（身份：${c.role?? ''}，等级：${c.grade?? ''}，模板：${c.template?? ''}）字段：${fields.join('、')}`;
}).join('\n');
}

export function buildLineGenerationPrompt(scoped, characters = []) {
return [
'你是校园故事线规划助手。只根据下面已开世界书的资料，生成点/线/面卡片。',
'',
scopedDataText(scoped),
characters.length? `\n[角色]（只作身份参考，不改角色资料）\n${characterPackText(characters)}`: '',
'',
'任务：为当前故事线补充 1-3 条尚未出现的事件线（line），每条给 name（不超过 10 字）、stage（起线/延展/成形/收束/淡出之一）、description、next。',
'不要重复已有的线名；不要把 CWB 动态档案当成线；不要编造已开世界书之外的故事线。',
JSON_CONTRACT,
'返回格式：{"lines":[{"name":"","stage":"起线","description":"","next":""}]}',
].filter(Boolean).join('\n');
}

export function buildPointCardPrompt(scoped, userAsk = '') {
return [
'你是校园故事线规划助手。只根据下面已开世界书的资料，生成一个日程点（point）。',
'',
scopedDataText(scoped),
userAsk? `\n用户要求：${userAsk}`: '',
'',
'任务：生成一个点，给 title、date（YYYY-MM-DD 或空）、description、type（main/hidden/bond 之一）。',
JSON_CONTRACT,
'返回格式：{"title":"","date":"","description":"","type":"main"}',
].filter(Boolean).join('\n');
}

export function buildOutlinePrompt(scoped) {
return [
'你是校园故事线规划助手。只根据下面已开世界书的资料，生成一份故事线大纲（outline）。',
'',
scopedDataText(scoped),
'',
'任务：生成大纲，给 title 和 nodes（3-6 个节点），每个节点给 title、type（伏笔/冲突/转折/收束之一）、result。',
'大纲是正式稿的替换草稿，用户确认后才会整体替换，不可只改半份。',
JSON_CONTRACT,
'返回格式：{"title":"","nodes":[{"title":"","type":"","result":""}]}',
].filter(Boolean).join('\n');
}

// 优化模式：让模型按原模板字段改角色资料。只给字段名清单和要改的字段，
// 不给整段原文里的人物描写；模型返回“字段 -> 新值”，由 applyOptimizeEdit 逐字段写回。
export function buildOptimizePrompt(character, edits) {
const fields = character.template === 'full'? FULL_FIELDS: SIMPLE_FIELDS;
return [
'你是角色资料优化助手。按角色原模板的字段改写，不升版、不补其他模板的字段。',
`角色：${character.name}（等级：${character.grade?? ''}，模板：${character.template}）`,
`本模板字段：${fields.join('、')}`,
`要改的字段：${Object.keys(edits?? {}).join('、')}`,
'只返回 JSON：{"edits":{"字段名":"新值"}}；不改的字段不要列出；不要新增本模板没有的字段。',
].join('\n');
}

export function buildDirectionDraftPrompt(scoped, storylineName = '') {
return [
'你是故事线规划助手。根据下面已开世界书的点/线/面，写一份发展方向草稿。',
`故事线：${storylineName}`,
'',
scopedDataText(scoped),
'',
'任务：给出当前节点、下一步、节奏（慢/中/快）、目标、禁区、交叉共享事件（列出标题）。',
JSON_CONTRACT,
'返回格式：{"currentNode":"","next":"","pace":"","goal":"","forbidden":"","crossovers":[""]}',
].filter(Boolean).join('\n');
}

// 棱（小剧场）：只生成短场景草稿，不注入主聊天。
export function buildTheaterPrompt(line, characters = [], contextText = '') {
return [
'你是小剧场编剧。只根据下面这条线的资料，写一段不超过 300 字的短场景草稿。',
`线：${line?.name?? ''}（${line?.stage?? ''}）：${line?.description?? ''}`,
characters.length? `出场：${characters.map((c) => c.name).join('、')}`: '',
contextText? `背景：${contextText}`: '',
'只写场景草稿，不续写主线、不改动任何点/线/面。',
JSON_CONTRACT,
'返回格式：{"title":"","scene":""}',
].filter(Boolean).join('\n');
}
