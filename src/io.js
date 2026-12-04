// 导入导出（按世界书）：把一本世界书的全部插件数据导出成 JSON，
// 再从 JSON 导入。含点线面 + 交叉 + 方向条目记录 + 轻量模块数据。
// 导入模式：merge（默认，id 冲突的跳过并报告）或 replace（整本替换，破坏性操作，
// 调用方必须走 saveConfirmed 并先做快照）。导入只校验格式与字段，
// 不校验世界书原文，不碰宿主世界书条目本身。

import { fail, succeed, nowIso, clone } from './validate.js';
import { validatePoint } from './point.js';
import { validateLine } from './lines.js';
import { validateOutline } from './outline.js';
import { validateCrossover } from './crossover.js';

export const EXPORT_FORMAT = 'storyline-planner-export';
export const EXPORT_VERSION = 1;

const COLLECTIONS = ['points', 'lines', 'outlines', 'crossovers'];
const VALIDATORS = { points: validatePoint, lines: validateLine, outlines: validateOutline, crossovers: validateCrossover };

export function exportWorldBook(data, worldBookId, { includeExtras = true } = {}) {
  if (!worldBookId) return fail(['导出需要 worldBookId']);
  const book = data?.byWorldBook?.[String(worldBookId)] ?? { points: [], lines: [], outlines: [], crossovers: [] };
  const out = {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    worldBookId: String(worldBookId),
    exportedAt: nowIso(),
    points: clone(book.points ?? []),
    lines: clone(book.lines ?? []),
    outlines: clone(book.outlines ?? []),
    crossovers: clone(book.crossovers ?? []),
    direction: data?.directionEntries?.[String(worldBookId)] ?? null,
  };
  if (includeExtras) {
    out.theater = (data?.theater?.[String(worldBookId)] ?? []).map((t) => clone(t));
    out.coordinates = (data?.coordinates ?? []).filter((c) => c.worldBookId === String(worldBookId));
    out.ledger = (data?.ledger ?? []).filter((c) => c.worldBookId === String(worldBookId));
    out.memory = data?.memory ?? {};
  }
  return succeed(out);
}

// 导入：existingData 为当前整份存储数据。返回 { data, imported, skipped }。
// merge：id 已存在的记录跳过（记入 skipped.conflicts），其余追加；
// replace：该世界书的四个集合整体换成导入内容（调用方须先快照 + saveConfirmed）。
export function importWorldBook(json, existingData, worldBookId, { mode = 'merge' } = {}) {
  const input = typeof json === 'string' ? (() => { try { return JSON.parse(json); } catch { return null; } })() : json;
  if (!input || typeof input !== 'object') return fail(['导入文件不是合法 JSON']);
  if (input.format !== EXPORT_FORMAT) return fail([`不是故事线规划的导出文件（format=${input.format ?? ''}）`]);
  if (input.version !== EXPORT_VERSION) return fail([`导出版本不受支持：${input.version ?? ''}`]);
  if (!worldBookId) return fail(['导入需要 worldBookId']);
  const target = String(worldBookId);
  const data = clone(existingData ?? { version: 1, byWorldBook: {}, bindings: {}, optimizeMode: false });
  if (!data.byWorldBook) data.byWorldBook = {};
  const prev = data.byWorldBook[target] ?? { points: [], lines: [], outlines: [], crossovers: [] };
  const imported = { points: 0, lines: 0, outlines: 0, crossovers: 0 };
  const skipped = { conflicts: [], invalid: [] };
  const next = mode === 'replace'
    ? { points: [], lines: [], outlines: [], crossovers: [] }
    : { ...prev, points: [...(prev.points ?? [])], lines: [...(prev.lines ?? [])], outlines: [...(prev.outlines ?? [])], crossovers: [...(prev.crossovers ?? [])] };
  const existingIds = new Set(COLLECTIONS.flatMap((k) => (mode === 'replace' ? [] : (prev[k] ?? []).map((r) => r.id))));
  for (const key of COLLECTIONS) {
    for (const raw of input[key] ?? []) {
      const r = VALIDATORS[key]({ ...raw, worldBookId: target });
      if (!r.ok) { skipped.invalid.push({ collection: key, errors: r.errors }); continue; }
      if (existingIds.has(r.value.id)) { skipped.conflicts.push({ collection: key, id: r.value.id }); continue; }
      next[key].push(r.value);
      existingIds.add(r.value.id);
      imported[key]++;
    }
  }
  data.byWorldBook[target] = next;
  if (input.direction) {
    if (!data.directionEntries) data.directionEntries = {};
    data.directionEntries[target] = clone(input.direction);
  }
  for (const key of ['theater', 'coordinates', 'ledger']) {
    if (Array.isArray(input[key])) {
      if (key === 'theater') {
        if (!data.theater) data.theater = {};
        data.theater[target] = mode === 'replace' ? clone(input.theater) : [...(data.theater[target] ?? []), ...clone(input.theater)];
      } else {
        if (!data[key]) data[key] = [];
        if (mode === 'replace') data[key] = data[key].filter((c) => c.worldBookId !== target);
        data[key] = [...data[key], ...clone(input[key])];
      }
    }
  }
  return succeed({ data, imported, skipped, mode });
}
