// 优化/规划模式：开关切换；关着只读，开着才能改角色资料并规划当前故事线。
// 模板识别（先识别、再优化，绝不拿充分版标准判简单版）：
//  - cwb：内容含 [档案类型] 或 [已知信息. / [剧情. 标记 → 直接跳过，不优化。
//  - full：含“动机”且含“剧情钩子”且含“行为规则” → 充分版。
//  - simple：含“剧情功能”且不含“动机”/“剧情钩子”/“行为规则” → 简单版。
//  - 其他：unknown，优化前必须人工确认模板，不得自动升版、不得自动补字段。
// 模板内校验：只检查该模板自己的字段是否缺失/冲突；简单版缺“动机”不是问题。
//
// 隐藏方向条目（每本世界书一条）：
//  - 生成的条目对象：{ key: [directionKey], comment, content, disable: true, ... }
//  - key 用永不触发的 token（见 templates.js），同时 disable=true，双重保证
//    不注入主聊天、不被关键词触发；插件只通过 host.getWorldBookEntries 直接读原始条目。
//  - content 只写发展方向：当前节点 / 下一步 / 节奏 / 目标 / 禁区 / 交叉共享事件，
//    不写人物敏感细节，不写主聊天正文。

import {
  TEMPLATE_FULL, TEMPLATE_SIMPLE, TEMPLATE_CWB, TEMPLATE_UNKNOWN,
  FULL_FIELDS, SIMPLE_FIELDS, CWB_MARKERS,
  DIRECTION_KEY_TOKEN, DIRECTION_COMMENT_PREFIX, directionKeyFor,
} from './templates.js';
import { fail, succeed } from './validate.js';

export function detectTemplate(content) {
  const text = String(content ?? '');
  if (!text.trim()) return TEMPLATE_UNKNOWN;
  if (CWB_MARKERS.some((m) => text.includes(m))) return TEMPLATE_CWB;
  const has = (field) => new RegExp(`^${field}:`, 'm').test(text) || text.includes(`\n${field}:`);
  const isFull = has('动机') && has('剧情钩子') && has('行为规则');
  const isSimple = has('剧情功能') && !has('动机') && !has('剧情钩子') && !has('行为规则');
  if (isFull) return TEMPLATE_FULL;
  if (isSimple) return TEMPLATE_SIMPLE;
  return TEMPLATE_UNKNOWN;
}

export function templateFields(template) {
  if (template === TEMPLATE_FULL) return FULL_FIELDS;
  if (template === TEMPLATE_SIMPLE) return SIMPLE_FIELDS;
  return [];
}

// 只按本模板的字段清单检查：返回缺失字段；简单版缺充分版独有字段不计入。
export function checkTemplateFields(content, template) {
  const fields = templateFields(template);
  if (!fields.length) return fail([`模板 ${template} 未知或为 CWB 档案，跳过优化`]);
  const text = String(content ?? '');
  const missing = fields.filter((f) => !new RegExp(`^${f}:`, 'm').test(text) && !text.includes(`\n${f}:`));
  return succeed({ template, fields, missing });
}

// 隐藏方向条目生成器（纯函数，不写世界书；写回由调用方经宿主接口确认后执行）。
export function buildDirectionEntry(storylineId, direction) {
  const d = direction ?? {};
  const lines = [
    `${DIRECTION_COMMENT_PREFIX} ${String(storylineId)}`,
    '',
    `当前节点：${d.currentNode ?? ''}`,
    `下一步：${d.next ?? ''}`,
    `节奏：${d.pace ?? ''}`,
    `目标：${d.goal ?? ''}`,
    `禁区：${d.forbidden ?? ''}`,
    `交叉共享事件：${Array.isArray(d.crossovers) ? d.crossovers.join('；') : (d.crossovers ?? '')}`,
    '',
    '（本条由故事线规划插件管理，平时不注入主聊天、不触发；请勿手动删除或改 key。）',
  ];
  return {
    key: [directionKeyFor(storylineId)],
    keysecondary: [],
    comment: `${DIRECTION_COMMENT_PREFIX} ${String(storylineId)}`,
    content: lines.join('\n'),
    // 双重隐藏：disable=true（宿主不注入）+ key 为永不触发 token（即使被启用也不会被关键词命中）。
    disable: true,
    constant: false,
    selective: true,
    order: 10000,
    position: 0,
    probability: 100,
    useProbability: true,
    depth: 4,
  };
}

export function isDirectionEntry(entry) {
  if (!entry || typeof entry !== 'object') return false;
  const keys = Array.isArray(entry.key) ? entry.key : [entry.key].filter(Boolean);
  return keys.some((k) => String(k).includes(DIRECTION_KEY_TOKEN))
    || String(entry.comment ?? '').startsWith(DIRECTION_COMMENT_PREFIX);
}

// 该条目是否应注入主聊天：方向条目永远不注入；CWB 档案与禁用的条目也不由本插件注入。
export function shouldInjectEntry(entry) {
  if (!entry || typeof entry !== 'object') return false;
  if (entry.disable === true) return false;
  if (isDirectionEntry(entry)) return false;
  return true;
}

// ---- 方向条目读取回退（DESIGN.md §5 收口）----
// resolveDirectionEntryMode(foundEntry)：
//  - 宿主读到了方向条目（无论 disable 是 true 还是 false）-> 'direct'，继续用标准方案；
//  - 没读到 -> 'fallback'：宿主可能过滤了 disable 条目，写回时改用备用方案
//    （disable:false + 永不触发 key）。注意“没读到”也可能是“从未写过”，
//    所以 host.ensureDirectionEntry() 会先按标准方案写一次、立刻重读验证，
//    只有重读仍找不到时才启用备用方案并重写（见 src/host.js）。
export function resolveDirectionEntryMode(foundEntry) {
  return foundEntry ? 'direct' : 'fallback';
}

// 备用方案的方向条目：disable:false（宿主不过滤），但 key 仍是永不触发 token，
// 所以即使被启用也不会被关键词命中；shouldInjectEntry() 对方向条目永远返回 false，
// 插件也不把它拼进注入文本。双重隐藏退化为单重（key），因此 UI 上要标注“备用方案”。
export function buildDirectionEntryFallback(storylineId, direction) {
  const entry = buildDirectionEntry(storylineId, direction);
  return {
    ...entry,
    disable: false,
    comment: `${DIRECTION_COMMENT_PREFIX} ${String(storylineId)}（备用：宿主过滤 disable 条目，改用 key 永不触发）`,
  };
}

// 从方向条目 content 里解析回六个字段（供编辑器回填）。
export function parseDirectionContent(content) {
  const text = String(content ?? '');
  const get = (field) => {
    const m = text.match(new RegExp(`^${field}：(.*)$`, 'm'));
    return m ? m[1].trim() : '';
  };
  return {
    currentNode: get('当前节点'),
    next: get('下一步'),
    pace: get('节奏'),
    goal: get('目标'),
    forbidden: get('禁区'),
    crossovers: get('交叉共享事件') ? get('交叉共享事件').split('；').filter(Boolean) : [],
  };
}

// 按当前点线面生成发展方向草稿（纯函数，不写世界书；用户确认后才写）。
// 不编造：没有大纲时当前节点为空，没有进行中的线时下一步为空，禁区默认空。
export function buildDirectionDraft({ points = [], lines = [], outlines = [], crossovers = [] } = {}) {
  const outline = outlines[0] ?? null;
  const currentNode = outline?.nodes?.[outline.currentNodeIndex ?? 0]?.title ?? '';
  const activeLines = lines.filter((l) => ['起线', '延展'].includes(l.stage));
  const next = activeLines.slice(0, 2).map((l) => l.next || `${l.name}继续推进`).filter(Boolean).join('；');
  return {
    currentNode,
    next,
    pace: '',
    goal: outline?.title ?? '',
    forbidden: '',
    crossovers: crossovers.map((c) => c.title),
  };
}

// ---- 模板内优化：改前改后对照 ----

// 取某字段在原文里的值（字段行起，到下一个“字段:”行或文末止）。
function fieldBlock(content, field) {
  const text = String(content ?? '');
  const lines = text.split('\n');
  const idx = lines.findIndex((l) => new RegExp(`^${field}[:：]`).test(l));
  if (idx === -1) return null;
  let end = idx + 1;
  while (end < lines.length && !/^[^\s:：]+[:：]/.test(lines[end])) end++;
  return { start: idx, end, value: lines.slice(idx, end).join('\n').replace(new RegExp(`^${field}[:：]\\s*`), '') };
}

// 读某字段的完整值（含多行续行）；字段不存在返回 ''。
export function getFieldValue(content, field) {
  return fieldBlock(content, field)?.value?.trim() ?? '';
}

// 改前改后对照：只比较本模板字段，返回 [{ field, before, after, changed }]。
export function diffFields(before, after, template) {
  const fields = templateFields(template);
  return fields.map((f) => {
    const b = fieldBlock(before, f)?.value?.trim() ?? '';
    const a = fieldBlock(after, f)?.value?.trim() ?? '';
    return { field: f, before: b, after: a, changed: b !== a };
  }).filter((d) => d.changed || d.before || d.after);
}

// 按原模板字段改角色资料：edits = { 字段名: 新值 }。
//  - CWB / unknown 模板：拒绝，返回 fail；
//  - 改本模板没有的字段（例如给简单版加“动机”）：拒绝，绝不自动升版；
//  - 字段在原文里不存在但属于本模板：允许追加（模板内补全，不是升版）。
// 返回 { ok, value: { content, diff, template } }，调用方先备份、再确认、再写回。
export function applyOptimizeEdit(originalContent, template, edits) {
  if (template === TEMPLATE_CWB) return fail(['CWB 动态档案直接跳过，不优化']);
  const fields = templateFields(template);
  if (!fields.length) return fail([`模板 ${template} 未知，优化前必须人工确认模板`]);
  const bad = Object.keys(edits ?? {}).filter((f) => !fields.includes(f));
  if (bad.length) return fail([`拒绝升版：${template} 模板不含字段 ${bad.join('、')}，请勿给简单版加充分版字段`]);
  const lines = String(originalContent ?? '').split('\n');
  for (const [field, value] of Object.entries(edits ?? {})) {
    const block = fieldBlock(lines.join('\n'), field);
    if (block) {
      lines.splice(block.start, block.end - block.start, `${field}: ${String(value ?? '')}`);
    } else {
      lines.push(`${field}: ${String(value ?? '')}`);
    }
  }
  const content = lines.join('\n');
  return succeed({ content, diff: diffFields(originalContent, content, template), template });
}
