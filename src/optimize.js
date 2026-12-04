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
