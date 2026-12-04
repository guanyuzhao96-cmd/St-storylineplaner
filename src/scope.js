// 作用域解析：世界书 → 故事线 → 点线面过滤。
// 核心规则（用户已确认）：
//  1. 一本世界书 = 一条故事线；故事线 id 默认就是世界书 id，
//     只有当用户在绑定表里显式改名时才用绑定名。
//  2. 只显示绑定到“当前已开世界书”的点线面；没开的隐藏、不删除。
//  3. 开多本就都显示，按世界书分组；一本都没开时显示空作用域，绝不回退到“显示全部”。
//  4. 注入主聊天时只用当前作用域的资料（buildInjectionText 只接收已过滤的条目）。

import { clone } from './validate.js';

export function resolveScope(openWorldBooks, bindings = {}) {
  const books = Array.isArray(openWorldBooks) ? openWorldBooks : [];
  const storylines = books.map((b) => {
    const id = typeof b === 'string' ? b : b.id;
    const name = typeof b === 'string' ? b : (b.name ?? b.id);
    const bound = bindings[id] ?? bindings[name] ?? {};
    return {
      worldBookId: String(id),
      storylineId: String(bound.storylineId ?? id),
      storylineName: String(bound.storylineName ?? name),
      // 每本世界书可单独开关点/线/面，默认全开；未定项：线是否自动生成不影响开关。
      enabled: {
        point: bound.point !== false,
        line: bound.line !== false,
        outline: bound.outline !== false,
        space: bound.space !== false,
        crossover: bound.crossover !== false,
      },
    };
  });
  return {
    storylines,
    storylineIds: storylines.map((s) => s.storylineId),
    worldBookIds: storylines.map((s) => s.worldBookId),
    isEmpty: storylines.length === 0,
  };
}

// items: 任意带 worldBookId 或 storylineId 的记录数组。
// 只保留属于当前作用域的；记录既无 worldBookId 又无 storylineId 时视为“未绑定”，一律隐藏。
export function filterByScope(items, scope) {
  if (!scope || scope.isEmpty) return [];
  const wb = new Set(scope.worldBookIds);
  const sl = new Set(scope.storylineIds);
  return (Array.isArray(items) ? items : []).filter((it) => {
    if (!it || typeof it !== 'object') return false;
    if (it.worldBookId && wb.has(String(it.worldBookId))) return true;
    if (it.storylineId && sl.has(String(it.storylineId))) return true;
    return false;
  });
}

export function groupByWorldBook(items, scope) {
  const groups = {};
  for (const s of scope?.storylines ?? []) groups[s.worldBookId] = { storyline: s, items: [] };
  for (const it of filterByScope(items, scope)) {
    const key = String(it.worldBookId ?? '');
    const storyline = scope.storylines.find((s) => s.storylineId === String(it.storylineId));
    const gkey = key && groups[key] ? key : storyline?.worldBookId;
    if (gkey && groups[gkey]) groups[gkey].items.push(clone(it));
  }
  return groups;
}

// 只注入已过滤的资料：调用方必须先 filterByScope 再传进来，
// 本函数不再做二次放宽；空输入返回空字符串，不拼凑、不编造。
export function buildInjectionText({ points = [], lines = [], outlines = [], crossovers = [] } = {}) {
  const parts = [];
  for (const p of points) parts.push(`[点 ${p.date ?? ''}] ${p.title ?? ''}：${p.description ?? ''}`);
  for (const l of lines) parts.push(`[线 ${l.name ?? ''}(${l.stage ?? ''})] ${l.description ?? ''}`);
  for (const o of outlines) parts.push(`[面 ${o.title ?? ''}] 当前节点：${o.currentNode ?? ''}`);
  for (const c of crossovers) parts.push(`[交叉 ${c.title ?? ''}] 共享结果：${c.shared?.outcome ?? ''}`);
  return parts.join('\n');
}
