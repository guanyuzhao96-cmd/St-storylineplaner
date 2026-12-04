// 交叉事件：两条故事线的人物同时参加同一个事件（原插件没有，是新增模块）。
// 数据模型：共享事实只写一份，两条线各自的视角各写一份。
//  {
//    id, title,
//    storylineIds: [A, B],            // 参与的故事线（目前只支持两条，三条以上留扩展点，见 DESIGN）
//    worldBookIds: [A, B],
//    shared: { date, location, outcome, participants: [{ name, storylineId, role }] },
//    perspectives: { [storylineId]: { seen, unknown, attitudeChange } },
//    createdAt
//  }
// 共享结果规则（用户已确认）：outcome 只有一份，两条线看到的是同一个结果，
// 绝不允许 A 线写赢、B 线写输。checkConsistency 发现两份 outcome 不一致即报错。
// 事件后两条线默认各自继续走，从共享结果往下接；合流分支未定，留扩展点（见 DESIGN §未定项）。

import { fail, succeed, requireString, newId, nowIso } from './validate.js';

export function validateCrossover(input) {
  const errors = [];
  const c = { ...(input ?? {}) };
  requireString(c, 'title', errors);
  const storylineIds = c.storylineIds ?? [];
  if (!Array.isArray(storylineIds) || storylineIds.length !== 2) {
    errors.push('storylineIds 必须恰好是两条故事线');
  }
  const shared = c.shared ?? {};
  if (!shared || typeof shared !== 'object') errors.push('缺少 shared 共享事实');
  else {
    if (!String(shared.outcome ?? '').trim()) errors.push('shared.outcome（共享结果）必填，且只有一份');
    if (shared.participants !== undefined && !Array.isArray(shared.participants)) {
      errors.push('shared.participants 必须是数组');
    }
    for (const p of shared.participants ?? []) {
      if (!p?.name || !p?.storylineId) errors.push('每个参与者都要写 name 与 storylineId');
      else if (!storylineIds.includes(p.storylineId)) errors.push(`参与者 ${p.name} 的 storylineId 不在本次交叉的两条线里`);
    }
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
    storylineIds: storylineIds.map(String),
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
    createdAt: c.createdAt ?? nowIso(),
  });
}

export function createCrossover(input) { return validateCrossover(input); }

// 一致性检查：同一事件在两条线里的 outcome 必须相同。
// 输入：同一 id 的两份记录（例如 A 线存的一份与 B 线存的一份）；
// 正常情况下插件只存一份，这里是防“复制两份后各自改”而设的守门。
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

// 该事件在某条线视角下可注入的文本：共享事实 + 本线视角，不含另一条线的视角细节。
export function crossoverInjectionText(event, storylineId) {
  if (!event || !storylineId) return '';
  const p = event.perspectives?.[storylineId] ?? {};
  return [
    `[交叉 ${event.title}] ${event.shared?.date ?? ''} ${event.shared?.location ?? ''}`,
    `共享结果：${event.shared?.outcome ?? ''}`,
    `本线所见：${p.seen ?? ''}`,
    p.attitudeChange ? `事后态度变化：${p.attitudeChange}` : '',
  ].filter(Boolean).join('\n');
}
