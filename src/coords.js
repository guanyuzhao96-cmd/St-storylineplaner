// 坐标（收藏楼层 / 标签，轻量版）：按线分组收藏主聊天的楼层。
// 一条记录：{ id, worldBookId, lineId, floorId, label, note, createdAt }。
// 只做收藏与分组，不改聊天、不注入。

import { fail, succeed, newId, nowIso } from './validate.js';

export function createCoordinate({ worldBookId, lineId, floorId, label, note = '' } = {}) {
  if (!worldBookId || !lineId) return fail(['坐标需要 worldBookId 与 lineId']);
  if (floorId === undefined || floorId === null || String(floorId) === '') return fail(['坐标需要 floorId（楼层号）']);
  return succeed({
    id: newId('coord'),
    worldBookId: String(worldBookId),
    lineId: String(lineId),
    floorId: String(floorId),
    label: String(label ?? ''),
    note: String(note ?? ''),
    createdAt: nowIso(),
  });
}

export function groupCoordinatesByLine(coords) {
  const groups = {};
  for (const c of coords ?? []) {
    const k = String(c.lineId ?? '');
    if (!groups[k]) groups[k] = [];
    groups[k].push(c);
  }
  return groups;
}

export function removeCoordinate(coords, id) {
  return (coords ?? []).filter((c) => c.id !== id);
}
