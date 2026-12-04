// 轴 / 历法（轻量版，DESIGN.md §10-3 收口：共享校园时间轴）。
// 各线共用同一天：同一天就是同一天，交叉事件就是同日共享事件，
// 不搞平行时间线。日历只记一件事：今天是校园里的哪一天。
// 日期检测：从文本里抠 YYYY-MM-DD 与 “M月D日”（年份默认取日历当前年）。

import { fail, succeed, nowIso } from './validate.js';

export function createCalendar({ startDate, currentDate } = {}) {
  const start = startDate ?? new Date().toISOString().slice(0, 10);
  return { startDate: start, currentDate: currentDate ?? start, createdAt: nowIso() };
}

export function advanceCalendar(calendar, days = 1) {
  if (!calendar || typeof calendar !== 'object') return fail(['日历不存在']);
  // 按 UTC 解析并推进：本地午夜 + toISOString() 会在东八区等时区把日期往前推一天。
  const d = new Date(`${calendar.currentDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return fail(['当前日期无效']);
  d.setUTCDate(d.getUTCDate() + (Number(days) || 0));
  return succeed({ ...calendar, currentDate: d.toISOString().slice(0, 10) });
}

export function setCalendarDate(calendar, date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date ?? ''))) return fail(['日期必须是 YYYY-MM-DD']);
  return succeed({ ...(calendar ?? createCalendar({})), currentDate: date });
}

export function isSameDay(a, b) {
  return String(a ?? '').slice(0, 10) === String(b ?? '').slice(0, 10) && String(a ?? '').trim() !== '';
}

// 从文本里检测日期：返回 [{ raw, iso }]；“M月D日”用参考年补全年。
export function detectDates(text, refYear = new Date().getFullYear()) {
  const out = [];
  const src = String(text ?? '');
  for (const m of src.matchAll(/(\d{4})-(\d{1,2})-(\d{1,2})/g)) {
    out.push({ raw: m[0], iso: `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` });
  }
  for (const m of src.matchAll(/(\d{1,2})月(\d{1,2})日/g)) {
    out.push({ raw: m[0], iso: `${refYear}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` });
  }
  return out;
}

// 同一天的点（跨线）：共享时间轴下，同一天各线都可能有事，交叉候选据此产生。
export function pointsOnSameDay(pointsA, pointsB) {
  const byDate = new Map();
  for (const p of pointsA ?? []) {
    if (!p?.date) continue;
    if (!byDate.has(p.date)) byDate.set(p.date, []);
    byDate.get(p.date).push(p);
  }
  const pairs = [];
  for (const p of pointsB ?? []) {
    if (!p?.date || !byDate.has(p.date)) continue;
    for (const a of byDate.get(p.date)) pairs.push({ date: p.date, a, b: p });
  }
  return pairs;
}
