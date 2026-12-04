// 线（事件线）：一条故事线里的剧情线索。
// 字段：id / worldBookId / storylineId / name / stage / when / description / next / locked / characters / createdAt
// stage 只能是 起线 / 延展 / 成形 / 收束 / 淡出（沿用原插件五阶段生命周期）。
// locked=true 的线为人工锁线：更新时保留原名与原身份，不可被生成结果覆盖或删除。
// v0.1 不做“首次最多 8 条”的生成上限（那是原插件生成侧的规则，生成器在 v0.2 才接），
// 但数据层保留 locked 与 stage，生成器接进来时直接可用。

import { fail, succeed, requireString, requireWorldBookId, newId, nowIso } from './validate.js';

export const LINE_STAGES = Object.freeze(['起线', '延展', '成形', '收束', '淡出']);

export function validateLine(input) {
  const errors = [];
  const l = { ...(input ?? {}) };
  requireWorldBookId(l, errors);
  requireString(l, 'name', errors);
  if (l.name && String(l.name).length > 10) errors.push('线名不超过 10 字');
  if (l.stage !== undefined && !LINE_STAGES.includes(l.stage)) errors.push(`stage 只能是 ${LINE_STAGES.join(' / ')}`);
  if (errors.length) return fail(errors);
  return succeed({
    id: l.id ?? newId('line'),
    worldBookId: String(l.worldBookId),
    storylineId: String(l.storylineId ?? l.worldBookId),
    name: l.name.trim(),
    stage: l.stage ?? '起线',
    when: l.when ?? '',
    description: String(l.description ?? ''),
    next: String(l.next ?? ''),
    locked: l.locked === true,
    characters: l.characters ?? [],
    createdAt: l.createdAt ?? nowIso(),
  });
}

export function createLine(input) { return validateLine(input); }

// 锁线保护：locked 的线只能改 stage / description / next，不能改名、不能改归属、不能删除（删除由调用方另行确认）。
export function updateLine(prev, patch) {
  if (!prev || typeof prev !== 'object') return fail(['原记录不存在']);
  const p = { ...(patch ?? {}) };
  if (prev.locked) {
    if (p.name && p.name !== prev.name) return fail(['锁线不可改名']);
    if (p.worldBookId && p.worldBookId !== prev.worldBookId) return fail(['锁线不可改归属']);
    delete p.name; delete p.worldBookId; delete p.storylineId; delete p.id; delete p.createdAt;
  }
  return validateLine({ ...prev, ...p });
}
