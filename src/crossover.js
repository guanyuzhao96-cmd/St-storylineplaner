// 交叉事件：两条及以上故事线的人物同时参加同一个事件（原插件没有，是新增模块）。
// 数据模型：共享事实只写一份，每条线各自的视角各写一份。
//  {
//    id, title,
//    storylineIds: [A, B, ...],      // v1.0：至少两条，不设上限（3 条以上同场）
//    worldBookIds: [A, B, ...],
//    shared: { date, location, outcome, participants: [{ name, storylineId, role }] },
//    perspectives: { [storylineId]: { seen, unknown, attitudeChange } },
//    merge: { enabled: false, continuation: '' },  // v1.0 合流选项：默认各走各的；
//                                                   // 勾选后合流期间各线共享同一段后续
//    createdAt
//  }
// 共享结果规则（用户已确认）：outcome 只有一份，各线看到的是同一个结果，
// 绝不允许 A 线写赢、B 线写输。checkConsistency 发现两份 outcome 不一致即报错。
// 事件后默认各线各自继续走，从共享结果往下接；合流是可选的、按事件勾选的。

import { fail, succeed, requireString, newId, nowIso } from './validate.js';

export function validateCrossover(input) {
  const errors = [];
  const c = { ...(input ?? {}) };
  requireString(c, 'title', errors);
  const storylineIds = (c.storylineIds ?? []).map(String);
  if (!Array.isArray(c.storylineIds) || storylineIds.length < 2) {
    errors.push('storylineIds 至少是两条故事线');
  }
  if (new Set(storylineIds).size !== storylineIds.length) errors.push('storylineIds 不能重复');
  const shared = c.shared ?? {};
  if (!shared || typeof shared !== 'object') errors.push('缺少 shared 共享事实');
  else {
    if (!String(shared.outcome ?? '').trim()) errors.push('shared.outcome（共享结果）必填，且只有一份');
    if (shared.participants !== undefined && !Array.isArray(shared.participants)) {
      errors.push('shared.participants 必须是数组');
    }
    for (const p of shared.participants ?? []) {
      if (!p?.name || !p?.storylineId) errors.push('每个参与者都要写 name 与 storylineId');
      else if (!storylineIds.includes(String(p.storylineId))) errors.push(`参与者 ${p.name} 的 storylineId 不在本次交叉的线里`);
    }
  }
  const merge = c.merge ?? { enabled: false, continuation: '' };
  if (merge.enabled === true && !String(merge.continuation ?? '').trim()) {
    errors.push('勾选“合流一段”时必须写合流期间共享的后续');
  }
  if (errors.length) return fail(errors);
  const perspectives = {};
  for (const id of storylineIds) {
    const p = (c.perspectives ?? {})[id] ?? {};
    perspectives[String(id)] = {
      seen: String(p.seen ?? ''),
      unknown: String(p.unknown ?? ''),
      attitudeChange: String(p.attitudeChange ?? ''),
    };
  }
  return succeed({
    id: c.id ?? newId('crossover'),
    title: c.title.trim(),
    storylineIds,
    worldBookIds: (c.worldBookIds ?? storylineIds).map(String),
    shared: {
      date: String(shared.date ?? ''),
      location: String(shared.location ?? ''),
      outcome: String(shared.outcome).trim(),
      participants: (shared.participants ?? []).map((p) => ({
        name: String(p.name), storylineId: String(p.storylineId), role: String(p.role ?? ''),
      })),
    },
    perspectives,
    merge: { enabled: merge.enabled === true, continuation: String(merge.continuation ?? '') },
    createdAt: c.createdAt ?? nowIso(),
  });
}

export function createCrossover(input) { return validateCrossover(input); }

// 一致性检查：同一事件在各条线里的 outcome 必须相同。
// 输入：同一 id 的多份记录（例如各线存的一份）；
// 正常情况下插件只存一份，这里是防“复制多份后各自改”而设的守门。
export function checkSharedOutcomeConsistency(records) {
  const list = (records ?? []).filter(Boolean);
  if (list.length < 2) return { ok: true, errors: [] };
  const outcomes = new Set(list.map((r) => String(r.shared?.outcome ?? '').trim()));
  if (outcomes.size > 1) {
    return {
      ok: false,
      errors: [`交叉事件 ${list[0].id ?? ''} 的共享结果不一致：${[...outcomes].join(' ／ ')}，请只保留一份共享结果`],
    };
  }
  return { ok: true, errors: [] };
}

// 该事件在某条线视角下可注入的文本：共享事实 + 本线视角 + 合流后续（如有），
// 不含其他线的视角细节。
export function crossoverInjectionText(event, storylineId) {
  if (!event || !storylineId) return '';
  const p = event.perspectives?.[storylineId] ?? {};
  return [
    `[交叉 ${event.title}] ${event.shared?.date ?? ''} ${event.shared?.location ?? ''}`,
    `共享结果：${event.shared?.outcome ?? ''}`,
    `本线所见：${p.seen ?? ''}`,
    p.attitudeChange ? `事后态度变化：${p.attitudeChange}` : '',
    event.merge?.enabled ? `合流后续（各线共享）：${event.merge.continuation}` : '',
  ].filter(Boolean).join('\n');
}

// 合流开关：只改 merge，不动共享事实与视角；开合流必须给后续文本。
export function setMerge(event, enabled, continuation = '') {
  if (!event || typeof event !== 'object') return fail(['事件不存在']);
  if (enabled && !String(continuation ?? '').trim()) return fail(['勾选“合流一段”时必须写合流期间共享的后续']);
  return succeed({ ...event, merge: { enabled: enabled === true, continuation: String(continuation ?? '') } });
}
