// 自动生成线/点清单（纯函数）：读一本世界书的原始条目，生成“草稿清单”。
// 规则（DESIGN.md §10-1 收口）：
//  1. 主线识别：先看 CWB 目录条目里的故事线名（例「CWB目录｜___故事线02 肖雨欣」
//     -> 主女主肖雨欣）；没有目录名时取第一个 SS/SSS；再没有取等级最高者
//     （SSS > SS > S > A > B > C），同级取条目顺序在前者。
//  2. 其他 SS/SSS 角色各得一条主等级分支线；配角按“剧情功能”里的功能类型
//     各得一条分支线；没有剧情功能的配角不自动成线（可手动建线）。
//  3. CWB 目录 / 动态档案、隐藏方向条目、非角色条目（无“姓名:”字段）一律跳过，
//     记入 skipped，不当成线。
//  4. 手动“世界书 -> 线”映射表可覆盖自动结果：rename 改名、ignore 跳过某角色、
//     lines 追加显式指定的线；同名冲突时手动优先。
//  5. 这里只出草稿（status:'draft'，needsConfirm:true），用户确认后才由调用方写回。
//     线名统一用「人名 + 线」（不超过 10 字）。

import { detectTemplate, isDirectionEntry } from './optimize.js';
import { TEMPLATE_CWB } from './templates.js';
import { validateLine } from './lines.js';
import { fail, succeed, newId, nowIso } from './validate.js';

export const GRADE_RANK = Object.freeze({ SSS: 5, SS: 4, S: 3, A: 2, B: 1, C: 0 });

function fieldValue(content, field) {
  const m = String(content ?? '').match(new RegExp(`^${field}[:：]\\s*"?([^"\\n]+)"?`, 'm'));
  return m ? m[1].trim() : '';
}

function isCwbEntry(entry) {
  const comment = String(entry?.comment ?? '');
  const keys = Array.isArray(entry?.key) ? entry.key : [entry?.key].filter(Boolean);
  return comment.startsWith('CWB') || keys.some((k) => String(k).includes('CWB:'));
}

// 从 CWB 目录条目 comment 里抠故事线名，例「CWB目录｜___故事线02 肖雨欣」-> { name: '肖雨欣', raw: '故事线02 肖雨欣' }。
export function storylineNameFromDirectory(entries) {
  for (const e of entries ?? []) {
    const comment = String(e?.comment ?? '');
    if (!comment.includes('故事线')) continue;
    const m = comment.match(/故事线\s*\d*\s*([^\s｜|]+)/);
    if (m) return { name: m[1].trim(), raw: comment };
  }
  return null;
}

// 把原始世界书条目解析成角色清单 + 跳过清单（只用字段名，不读描写内容）。
export function parseCharacterEntries(entries) {
  const characters = [];
  const skipped = [];
  for (const e of entries ?? []) {
    const label = String(e?.comment ?? e?.uid ?? '未命名条目');
    if (isDirectionEntry(e)) { skipped.push({ uid: e?.uid, name: label, reason: 'direction' }); continue; }
    if (isCwbEntry(e)) { skipped.push({ uid: e?.uid, name: label, reason: 'cwb' }); continue; }
    const content = String(e?.content ?? '');
    const template = detectTemplate(content);
    if (template === TEMPLATE_CWB) { skipped.push({ uid: e?.uid, name: label, reason: 'cwb' }); continue; }
    const name = fieldValue(content, '姓名') || label;
    if (!content.includes('姓名:') && !content.includes('姓名：')) {
      skipped.push({ uid: e?.uid, name: label, reason: 'not-a-character' });
      continue;
    }
    const grade = (fieldValue(content, '角色等级') || '').toUpperCase();
    const funcType = fieldValue(content, '功能类型');
    characters.push({
      uid: String(e?.uid ?? ''),
      name, grade, template,
      role: fieldValue(content, '身份'),
      functionType: funcType || '',
      hasFunction: Boolean(funcType),
    });
  }
  return { characters, skipped };
}

export function pickMainCharacter(characters, directoryName) {
  if (!characters.length) return null;
  if (directoryName) {
    const hit = characters.find((c) => c.name === directoryName);
    if (hit) return hit;
  }
  const ss = characters.filter((c) => c.grade === 'SS' || c.grade === 'SSS');
  if (ss.length) return ss[0];
  return [...characters].sort((a, b) => (GRADE_RANK[b.grade] ?? -1) - (GRADE_RANK[a.grade] ?? -1))[0];
}

function draftLine({ worldBookId, storylineId, name, kind, stage, description, next, characters }) {
  return {
    id: newId('line'), worldBookId: String(worldBookId), storylineId: String(storylineId ?? worldBookId),
    name, stage: stage ?? '起线', when: '', description: description ?? '', next: next ?? '',
    locked: false, characters: characters ?? [], kind, status: 'draft', createdAt: nowIso(),
  };
}

export function generateLineDrafts(entries, { worldBookId, storylineId, manualMapping = {} } = {}) {
  if (!worldBookId) return fail(['缺少 worldBookId']);
  const { characters, skipped } = parseCharacterEntries(entries);
  if (!characters.length) return fail(['这本世界书里没有可识别的角色条目']);
  const dir = storylineNameFromDirectory(entries);
  const main = pickMainCharacter(characters, dir?.name ?? null);
  const mapping = manualMapping?.[worldBookId] ?? manualMapping ?? {};
  const ignore = new Set(mapping.ignore ?? []);
  const rename = mapping.rename ?? {};
  const drafts = [];
  const push = (d) => {
    if (ignore.has(d.characters?.[0])) return;
    if (rename[d.characters?.[0]]) d = { ...d, name: rename[d.characters[0]] };
    drafts.push(d);
  };
  push(draftLine({
    worldBookId, storylineId, name: `${main.name}线`, kind: 'main', stage: '起线',
    description: `主线：${main.name}（${main.grade || '未分级'}）`,
    next: '', characters: [main.name],
  }));
  for (const c of characters) {
    if (c.name === main.name || ignore.has(c.name)) continue;
    if (c.grade === 'SS' || c.grade === 'SSS') {
      push(draftLine({
        worldBookId, storylineId, name: `${c.name}线`, kind: 'main-grade', stage: '起线',
        description: `主等级分支线：${c.name}（${c.grade}）`, characters: [c.name],
      }));
    } else if (c.hasFunction) {
      push(draftLine({
        worldBookId, storylineId, name: `${c.name}线`, kind: 'branch', stage: '起线',
        description: `分支线：${c.functionType}`, characters: [c.name],
      }));
    } else {
      skipped.push({ uid: c.uid, name: c.name, reason: 'no-function' });
    }
  }
  // 手动映射的显式线：同名时覆盖自动草稿（手动优先），其余追加。
  for (const raw of mapping.lines ?? []) {
    const r = validateLine({ ...raw, worldBookId, storylineId: storylineId ?? worldBookId });
    if (!r.ok) return fail([`手动映射的线无效：${r.errors.join('；')}`]);
    const idx = drafts.findIndex((d) => d.name === r.value.name);
    const manual = { ...r.value, kind: 'manual', status: 'draft' };
    if (idx >= 0) drafts[idx] = manual;
    else drafts.push(manual);
  }
  return succeed({
    drafts, skipped, main: main.name, mainGrade: main.grade,
    storylineName: dir?.raw ?? main.name,
    source: 'auto', needsConfirm: true,
  });
}

// 按线草稿生成点草稿：每条线一个“开局”点；线没有 when 时日期留空、标 needsDate，
// 由用户在确认时补日期，不编造日期。
export function generatePointDrafts(lineDrafts, { worldBookId, storylineId } = {}) {
  const drafts = [];
  for (const l of lineDrafts ?? []) {
    drafts.push({
      id: newId('point'), worldBookId: String(worldBookId), storylineId: String(storylineId ?? worldBookId),
      date: l.when ?? '', title: `${l.name}开局`, description: `对应线：${l.name}`,
      type: 'main', characters: l.characters ?? [], lineId: l.id,
      status: 'draft', needsDate: !l.when, createdAt: nowIso(),
    });
  }
  return drafts;
}
