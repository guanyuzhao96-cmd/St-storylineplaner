// 暗账（批注池，轻量版）：按线隔离的批注。
// 三种批注：note（手写批注）、grab（从主聊天抓取的楼层原文）、reconcile（对账结论）。
// 抓取只按用户给的关键词 / 楼层号挑，不自动全量拉聊天；
// 对账只做去重（同一文本只留一份），不改原文、不写回聊天。

import { fail, succeed, newId, nowIso } from './validate.js';

export const LEDGER_KINDS = Object.freeze(['note', 'grab', 'reconcile']);

export function createAnnotation({ worldBookId, lineId, kind = 'note', text, source = '' } = {}) {
  if (!worldBookId || !lineId) return fail(['批注需要 worldBookId 与 lineId']);
  if (!LEDGER_KINDS.includes(kind)) return fail([`批注类型只能是 ${LEDGER_KINDS.join(' / ')}`]);
  if (!String(text ?? '').trim()) return fail(['批注内容不能为空']);
  return succeed({
    id: newId('ledger'),
    worldBookId: String(worldBookId),
    lineId: String(lineId),
    kind,
    text: String(text).trim(),
    source: String(source ?? ''),
    status: 'kept',
    createdAt: nowIso(),
  });
}

// 从主聊天消息里抓取：messages = [{ mesId, text }]，markers = 关键词数组
// （一般是线名 / 人名）；命中任一关键词的消息各抓一条 grab 批注。
export function grabFromChat(messages, { worldBookId, lineId, markers = [] } = {}) {
  const found = [];
  for (const m of messages ?? []) {
    const text = String(m?.text ?? m?.mes ?? '');
    if (!text.trim()) continue;
    if ((markers ?? []).some((k) => k && text.includes(String(k)))) {
      found.push({
        id: newId('ledger'), worldBookId: String(worldBookId), lineId: String(lineId),
        kind: 'grab', text: text.slice(0, 500), source: `楼层 ${m.mesId ?? ''}`,
        status: 'kept', createdAt: nowIso(),
      });
    }
  }
  return found;
}

// 对账：同一 lineId 下文本完全相同的批注只留最早一份，其余标 duplicate。
export function reconcileAnnotations(annotations) {
  const seen = new Set();
  let duplicates = 0;
  const out = (annotations ?? []).map((a) => {
    const key = `${a.lineId}::${a.text}`;
    if (seen.has(key)) { duplicates++; return { ...a, status: 'duplicate' }; }
    seen.add(key);
    return { ...a, status: 'kept' };
  });
  return { annotations: out, kept: out.length - duplicates, duplicates };
}
