// 时间旅行（快照，轻量版）：点线面状态快照，可恢复到某个快照。
// 快照就是整份存储数据的深拷贝 + 标签 + 时间，存在 store.snapshots 里；
// 恢复 = 用快照数据整体替换当前数据（恢复本身走 saveConfirmed，破坏性操作）。
// 快照不含世界书原文（角色资料原文的备份在 backup.js 里，另行管理）。

import { fail, succeed, newId, nowIso, clone } from './validate.js';

export const MAX_SNAPSHOTS = 20;

export function takeSnapshot(data, label = '') {
  if (!data || typeof data !== 'object') return fail(['没有可快照的数据']);
  return succeed({
    id: newId('snapshot'),
    label: String(label ?? '').trim() || `快照 ${new Date().toLocaleString('zh-CN')}`,
    createdAt: nowIso(),
    data: clone(data),
  });
}

export function addSnapshot(snapshots, snapshot, max = MAX_SNAPSHOTS) {
  const list = [...(snapshots ?? []), snapshot];
  list.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  return list.slice(-Math.max(1, max));
}

export function restoreSnapshot(snapshots, id) {
  const s = (snapshots ?? []).find((x) => x.id === id);
  if (!s) return fail([`找不到快照：${id}`]);
  return succeed({ data: clone(s.data), label: s.label, createdAt: s.createdAt });
}

export function listSnapshots(snapshots) {
  return [...(snapshots ?? [])].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}
