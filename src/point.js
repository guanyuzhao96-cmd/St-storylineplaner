// 点（日程）：一条故事线某一天发生的一件事。
// 字段：id / worldBookId / storylineId / date / title / description / type / characters / createdAt
// type 只能是 main（主线日程）/ hidden（暗线日程）/ bond（关系日程），沿用原插件的三分法。
// 校验是纯函数，不碰宿主、不碰存储。

import { fail, succeed, requireString, requireWorldBookId, newId, nowIso } from './validate.js';

export const POINT_TYPES = Object.freeze(['main', 'hidden', 'bond']);

export function validatePoint(input) {
  const errors = [];
  const p = { ...(input ?? {}) };
  requireWorldBookId(p, errors);
  requireString(p, 'title', errors);
  if (p.date !== undefined && typeof p.date !== 'string') errors.push('date 必须是字符串');
  if (p.type !== undefined && !POINT_TYPES.includes(p.type)) errors.push(`type 只能是 ${POINT_TYPES.join(' / ')}`);
  if (p.characters !== undefined && !Array.isArray(p.characters)) errors.push('characters 必须是数组');
  if (errors.length) return fail(errors);
  return succeed({
    id: p.id ?? newId('point'),
    worldBookId: String(p.worldBookId),
    storylineId: String(p.storylineId ?? p.worldBookId),
    date: p.date ?? '',
    title: p.title.trim(),
    description: String(p.description ?? ''),
    type: p.type ?? 'main',
    characters: p.characters ?? [],
    createdAt: p.createdAt ?? nowIso(),
  });
}

export function createPoint(input) { return validatePoint(input); }

export function updatePoint(prev, patch) {
  if (!prev || typeof prev !== 'object') return fail(['原记录不存在']);
  // worldBookId / storylineId 是归属，不可通过更新改到另一条故事线；要改归属请删了重建。
  const { worldBookId, storylineId, id, createdAt, ...rest } = patch ?? {};
  void worldBookId; void storylineId; void id; void createdAt;
  return validatePoint({ ...prev, ...rest });
}

export function sortPoints(points) {
  return [...(points ?? [])].sort((a, b) => String(a.date ?? '').localeCompare(String(b.date ?? '')));
}
