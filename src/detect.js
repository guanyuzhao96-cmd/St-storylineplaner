// 交叉候选自动检测（纯函数）：扫已开的全部世界书，找出可能同场的线索，
// 列成候选清单，用户确认后才建成交叉事件；这里只检测、不建事件。
// 输入 books: [{ worldBookId, storylineId, storylineName,
//                 entries: [{ name, comment, content }],   // name 只在角色条目上有值，
//                 points: [{ date, title }] }]              // 非角色条目的 name 为 ''
// 候选三类：
//  - person：同名人物出现在两本以上世界书（例如两条线都提到同一个人）；
//  - event：同一非角色条目名（comment）出现在两本以上世界书；
//  - date：同一天在两本以上世界书各有一个点（共享校园时间轴上同一天就是同一天）。
// CWB 目录 / 动态档案 / 方向条目不参与检测；空名、空日期不参与。
// toDetectEntries() 把宿主原始条目转成上面这个形状（角色名靠 parseCharacterEntries 认）。

import { isDirectionEntry } from './optimize.js';
import { parseCharacterEntries } from './autogen.js';

function isCwbLabel(label) {
  return String(label ?? '').startsWith('CWB') || String(label ?? '').includes('CWB:');
}

function groupBy(items, keyFn) {
  const map = new Map();
  for (const it of items) {
    const k = keyFn(it);
    if (!k) continue;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(it);
  }
  return map;
}

// 原始世界书条目 -> 检测用条目：角色条目带 name，非角色条目 name 为 ''。
export function toDetectEntries(rawEntries) {
  const { characters } = parseCharacterEntries(rawEntries);
  const byUid = new Map(characters.map((c) => [String(c.uid), c.name]));
  return (rawEntries ?? []).map((e) => ({
    name: byUid.get(String(e?.uid)) ?? '',
    comment: String(e?.comment ?? ''),
    content: String(e?.content ?? ''),
  }));
}

export function detectCrossoverCandidates(books) {
  const candidates = [];
  const list = Array.isArray(books) ? books : [];
  const allEntries = list.flatMap((b) => (b.entries ?? []).map((e) => ({ ...e, worldBookId: b.worldBookId, storylineId: b.storylineId })));
  // 同名人物：只有 name 非空的角色条目参与。
  const persons = groupBy(allEntries, (e) => {
    if (isDirectionEntry(e) || isCwbLabel(e.comment) || isCwbLabel(e.name)) return '';
    return String(e.name ?? '').trim();
  });
  for (const [name, hits] of persons) {
    const ids = [...new Set(hits.map((h) => h.storylineId))];
    if (ids.length < 2) continue;
    candidates.push({
      type: 'person', name, storylineIds: ids,
      evidence: hits.map((h) => `${h.storylineId}：${h.name}`),
    });
  }
  // 同名事件：只有非角色条目（name 为空）按 comment 分组。
  const events = groupBy(allEntries, (e) => {
    if (isDirectionEntry(e) || isCwbLabel(e.comment)) return '';
    if (String(e.name ?? '').trim()) return '';
    return String(e.comment ?? '').trim();
  });
  for (const [name, hits] of events) {
    const ids = [...new Set(hits.map((h) => h.storylineId))];
    if (ids.length < 2) continue;
    candidates.push({
      type: 'event', name, storylineIds: ids,
      evidence: hits.map((h) => `${h.storylineId}：${h.comment}`),
    });
  }
  // 同日点
  const dates = groupBy(
    list.flatMap((b) => (b.points ?? []).map((p) => ({ ...p, worldBookId: b.worldBookId, storylineId: b.storylineId }))),
    (p) => String(p.date ?? '').trim(),
  );
  for (const [date, hits] of dates) {
    const ids = [...new Set(hits.map((h) => h.storylineId))];
    if (ids.length < 2) continue;
    candidates.push({
      type: 'date', name: date, storylineIds: ids,
      evidence: hits.map((h) => `${h.storylineId}：${h.title}`),
    });
  }
  return candidates;
}
