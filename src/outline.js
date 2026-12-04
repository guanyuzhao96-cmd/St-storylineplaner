// 面（大纲）：一条故事线的正式稿。
// 字段：id / worldBookId / storylineId / title / nodes[] / currentNodeIndex / updatedAt
// 节点：{ title, type, relatedLines, result, scene }，type 自由文本（如 伏笔/冲突/转折/收束）。
// 规则：正式稿只有一份；草稿（间里生成的面方案）必须整体替换正式稿，不能只改半份；
// currentNodeIndex 指向当前节点，超出范围即校验失败。

import { fail, succeed, requireString, requireWorldBookId, newId, nowIso } from './validate.js';

export function validateOutline(input) {
  const errors = [];
  const o = { ...(input ?? {}) };
  requireWorldBookId(o, errors);
  requireString(o, 'title', errors);
  if (o.nodes !== undefined && !Array.isArray(o.nodes)) errors.push('nodes 必须是数组');
  const nodes = o.nodes ?? [];
  for (const [i, n] of nodes.entries()) {
    if (!n || typeof n !== 'object' || !String(n.title ?? '').trim()) errors.push(`节点 ${i} 缺少 title`);
  }
  const idx = o.currentNodeIndex ?? 0;
  if (nodes.length && (typeof idx !== 'number' || idx < 0 || idx >= nodes.length)) {
    errors.push('currentNodeIndex 超出节点范围');
  }
  if (errors.length) return fail(errors);
  return succeed({
    id: o.id ?? newId('outline'),
    worldBookId: String(o.worldBookId),
    storylineId: String(o.storylineId ?? o.worldBookId),
    title: o.title.trim(),
    nodes: nodes.map((n) => ({
      title: String(n.title).trim(),
      type: String(n.type ?? ''),
      relatedLines: Array.isArray(n.relatedLines) ? n.relatedLines : [],
      result: String(n.result ?? ''),
      scene: String(n.scene ?? ''),
    })),
    currentNodeIndex: nodes.length ? idx : 0,
    updatedAt: o.updatedAt ?? nowIso(),
  });
}

export function createOutline(input) { return validateOutline(input); }

export function currentNode(outline) {
  if (!outline?.nodes?.length) return null;
  return outline.nodes[outline.currentNodeIndex ?? 0] ?? null;
}

// 面方案整体替换：传入完整的新正式稿（nodes 全量），不是增量补丁。
export function replaceOutline(prev, draft) {
  if (!prev || typeof prev !== 'object') return fail(['原正式稿不存在']);
  return validateOutline({ ...draft, id: prev.id, worldBookId: prev.worldBookId, storylineId: prev.storylineId });
}
