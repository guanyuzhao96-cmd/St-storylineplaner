// 记忆（轻量版）：每条线一份简要总结 + 可查的要点。
// 不做原插件那种大记忆库：不存全文、不做向量检索，只从当前点/线/面
// 抽取式生成一份短摘要（纯函数，可离线跑），要点由用户逐条加。
// 摘要生成不接 LLM、不编造，只复述已有记录的标题与阶段。

import { fail, succeed, nowIso } from './validate.js';

// 抽取式摘要：当前节点 + 各线阶段 + 最近 3 个点 + 交叉事件标题。
export function summarizeLine({ worldBookId, lineId, line, points = [], outline = null, crossovers = [] } = {}) {
  if (!worldBookId || !lineId) return fail(['记忆需要 worldBookId 与 lineId']);
  const currentNode = outline?.nodes?.[outline.currentNodeIndex ?? 0]?.title ?? '';
  const recent = [...points].sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? ''))).slice(0, 3);
  const parts = [];
  if (line?.name) parts.push(`线「${line.name}」当前阶段：${line.stage ?? ''}`);
  if (currentNode) parts.push(`大纲当前节点：${currentNode}`);
  if (recent.length) parts.push(`最近的点：${recent.map((p) => `${p.date ?? ''} ${p.title}`).join('；')}`);
  if (crossovers.length) parts.push(`交叉事件：${crossovers.map((c) => c.title).join('、')}`);
  return succeed({
    worldBookId: String(worldBookId),
    lineId: String(lineId),
    summary: parts.join('\n') || '暂无资料',
    keyPoints: recent.map((p) => p.title),
    updatedAt: nowIso(),
  });
}

export function addKeyPoint(memory, point) {
  if (!memory || typeof memory !== 'object') return fail(['记忆不存在']);
  if (!String(point ?? '').trim()) return fail(['要点不能为空']);
  const keyPoints = [...(memory.keyPoints ?? [])];
  if (!keyPoints.includes(point)) keyPoints.push(point);
  return succeed({ ...memory, keyPoints, updatedAt: nowIso() });
}
