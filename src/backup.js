// 备份与回退（纯函数）：任何写回世界书之前，先在存储里存一份原条目备份。
// 备份记录：{ id, worldBookId, characterName, template, originalContent,
//             kind: 'character' | 'direction' | 'outline', createdAt }
// 调用方（UI / index）负责把备份写进 store.backups；回退时取回 originalContent，
// 再经宿主写回世界书（写回本身也要走 saveConfirmed / 宿主保存确认）。

import { fail, succeed, newId, nowIso, clone } from './validate.js';

export const MAX_BACKUPS = 50;

export function createBackup(entry, { worldBookId, characterName, template, kind = 'character' } = {}) {
  if (!worldBookId || !characterName) return fail(['备份需要 worldBookId 与 characterName']);
  const content = typeof entry === 'string' ? entry : String(entry?.content ?? '');
  return succeed({
    id: newId('backup'),
    worldBookId: String(worldBookId),
    characterName: String(characterName),
    template: template ?? '',
    kind,
    originalContent: content,
    createdAt: nowIso(),
  });
}

// 追加备份并裁剪：超过上限时删最旧的（保留最近 MAX_BACKUPS 份）。
export function addBackup(backups, backup, max = MAX_BACKUPS) {
  const list = [...(backups ?? []), backup];
  list.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  return list.slice(-Math.max(1, max));
}

export function findBackup(backups, id) {
  return (backups ?? []).find((b) => b.id === id) ?? null;
}

export function listBackups(backups, worldBookId = null) {
  const list = (backups ?? []).filter((b) => !worldBookId || b.worldBookId === String(worldBookId));
  return [...list].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

// 回退：返回备份里的原内容（调用方负责写回世界书并确认保存）。
export function restoreBackup(backups, id) {
  const b = findBackup(backups, id);
  if (!b) return fail([`找不到备份：${id}`]);
  return succeed({
    worldBookId: b.worldBookId,
    characterName: b.characterName,
    template: b.template,
    kind: b.kind,
    content: b.originalContent,
    backupId: b.id,
    backupCreatedAt: b.createdAt,
  });
}

export function removeBackup(backups, id) {
  return (backups ?? []).filter((b) => b.id !== id);
}

export function cloneData(data) { return clone(data); }
