// 间（局外聊天）：保留原插件“跳出正文讨论剧情”的原理，但加作用域。
// 规则：
//  1. 间只读当前作用域的点线面（调用方先 filterByScope，绝不在这里回退到全部）。
//  2. 间能生成可应用的点/线/面卡片，卡片自带 worldBookId，应用时写回对应世界书。
//  3. v0.1 不接真实 LLM 调用：buildSpaceContext 只拼“可读资料包”，
//     生成卡片的 LLM 提示词与调用在 v0.2 接 host 的生成接口；
//     createCard 是纯函数，把用户/模型给的结构化内容包成一张待应用卡片并校验。
//  4. 间的讨论历史不由本文件存，本文件只负责“读什么、生成什么卡”。

import { filterByScope } from './scope.js';
import { validatePoint } from './point.js';
import { validateLine } from './lines.js';
import { validateOutline } from './outline.js';
import { fail, succeed } from './validate.js';
import {
  buildLineGenerationPrompt, buildPointCardPrompt, buildOutlinePrompt,
  buildDirectionDraftPrompt, extractJsonBlock,
} from './prompts.js';

export const CARD_KINDS = Object.freeze(['point', 'line', 'outline']);

// 把当前作用域的资料拼成间可读的上下文（已过滤，不含未开世界书的资料）。
export function buildSpaceContext(scope, { points = [], lines = [], outlines = [], crossovers = [] } = {}) {
  if (!scope || scope.isEmpty) return { scope, points: [], lines: [], outlines: [], crossovers: [], text: '' };
  const scoped = {
    points: filterByScope(points, scope),
    lines: filterByScope(lines, scope),
    outlines: filterByScope(outlines, scope),
    crossovers: filterByScope(crossovers, scope),
  };
  const linesText = scoped.lines.map((l) => `- 线 ${l.name}（${l.stage}）：${l.description}`).join('\n');
  const pointsText = scoped.points.map((p) => `- 点 ${p.date} ${p.title}：${p.description}`).join('\n');
  const outlinesText = scoped.outlines.map((o) => `- 面 ${o.title}：当前节点 ${o.nodes?.[o.currentNodeIndex ?? 0]?.title ?? ''}`).join('\n');
  return {
    scope,
    ...scoped,
    text: [
      `当前故事线：${scope.storylines.map((s) => s.storylineName).join('、')}`,
      linesText, pointsText, outlinesText,
    ].filter(Boolean).join('\n'),
  };
}

// 卡片：{ kind, worldBookId, payload, status: 'draft' }，应用前必须先校验 payload。
export function createCard(kind, worldBookId, payload) {
  if (!CARD_KINDS.includes(kind)) return fail([`卡片类型只能是 ${CARD_KINDS.join(' / ')}`]);
  if (!worldBookId) return fail(['卡片必须带 worldBookId']);
  const validators = { point: validatePoint, line: validateLine, outline: validateOutline };
  const r = validators[kind]({ ...payload, worldBookId });
  if (!r.ok) return r;
  return succeed({ kind, worldBookId: String(worldBookId), payload: r.value, status: 'draft' });
}

// 卡片应用：把已校验的卡片写进对应世界书的子集，返回待写入的数据（由调用方经 store.applyWorldBook 落盘）。
// 本函数不直接写存储、不调宿主，避免间绕过存储门面。
export function applyCardToWorldBook(worldBookData, card) {
  if (!card || card.status !== 'draft') return fail(['只能应用 draft 状态的卡片']);
  const data = { ...(worldBookData ?? { points: [], lines: [], outlines: [], crossovers: [] }) };
  if (card.kind === 'point') data.points = [...(data.points ?? []), card.payload];
  if (card.kind === 'line') data.lines = [...(data.lines ?? []), card.payload];
  if (card.kind === 'outline') data.outlines = [...(data.outlines ?? []), card.payload];
  return succeed(data);
}

// ---- v1.0 真 LLM 生成 ----
// 用宿主已配好的模型生成一张卡片：先拼作用域过滤后的提示词，再调 host.generate()，
// 再按 JSON 合同解析并校验。任何一步失败都返回 { ok:false, mode:'manual-draft', prompt }，
// 调用方在 UI 上如实显示“手动草稿模式”（附提示词，用户可手填），绝不假装已生成。
// 生成结果永远是 draft，应用前必须经 createCard 校验、用户确认后才写回。
export async function generateCardWithLLM(host, scoped, kind, worldBookId, userAsk = '', characters = []) {
  const builders = { line: buildLineGenerationPrompt, point: buildPointCardPrompt, outline: buildOutlinePrompt };
  const builder = builders[kind];
  if (!builder) return fail([`卡片类型只能是 ${CARD_KINDS.join(' / ')}`]);
  if (!worldBookId) return fail(['卡片必须带 worldBookId']);
  const prompt = kind === 'point'
    ? builder(scoped, userAsk)
    : kind === 'line' ? builder(scoped, characters) : builder(scoped);
  if (!host || typeof host.generate !== 'function') {
    return { ok: false, errors: ['宿主生成接口不可用'], mode: 'manual-draft', prompt };
  }
  const gen = await host.generate(prompt);
  if (!gen.ok) {
    return { ok: false, errors: [`生成失败：${gen.error ?? 'llm-unavailable'}`], mode: 'manual-draft', prompt };
  }
  const parsed = extractJsonBlock(gen.text);
  if (!parsed) {
    return { ok: false, errors: ['模型返回的不是合法 JSON'], mode: 'manual-draft', prompt, raw: gen.text };
  }
  // line 接受两种返回：合同里的 {"lines":[...]}，或直接一个线对象（可收敛的局部差异不拒整批）。
  const payload = kind === 'line'
    ? (parsed.lines ?? [])[0] ?? (parsed.name ? parsed : null)
    : parsed;
  if (!payload || typeof payload !== 'object') {
    return { ok: false, errors: ['模型返回里没有可用的卡片内容'], mode: 'manual-draft', prompt, raw: gen.text };
  }
  const card = createCard(kind, worldBookId, payload);
  if (!card.ok) return { ...card, mode: 'manual-draft', prompt, raw: gen.text };
  return { ...card, via: gen.via };
}

// 方向草稿生成：同样走宿主模型，失败也降级为手动草稿（附提示词）。
export async function generateDirectionWithLLM(host, scoped, storylineName = '') {
  const prompt = buildDirectionDraftPrompt(scoped, storylineName);
  if (!host || typeof host.generate !== 'function') {
    return { ok: false, errors: ['宿主生成接口不可用'], mode: 'manual-draft', prompt };
  }
  const gen = await host.generate(prompt);
  if (!gen.ok) {
    return { ok: false, errors: [`生成失败：${gen.error ?? 'llm-unavailable'}`], mode: 'manual-draft', prompt };
  }
  const parsed = extractJsonBlock(gen.text);
  if (!parsed) {
    return { ok: false, errors: ['模型返回的不是合法 JSON'], mode: 'manual-draft', prompt, raw: gen.text };
  }
  return succeed({
    currentNode: String(parsed.currentNode ?? ''),
    next: String(parsed.next ?? ''),
    pace: String(parsed.pace ?? ''),
    goal: String(parsed.goal ?? ''),
    forbidden: String(parsed.forbidden ?? ''),
    crossovers: Array.isArray(parsed.crossovers) ? parsed.crossovers.map(String) : [],
  });
}

// 间聊天记录（纯函数）：按世界书分组存，调用方经 store 落盘。
export function appendSpaceMessage(history, worldBookId, role, text) {
  const h = { ...(history ?? {}) };
  const list = [...(h[String(worldBookId)] ?? [])];
  list.push({ role, text: String(text ?? ''), createdAt: new Date().toISOString() });
  h[String(worldBookId)] = list.slice(-100);
  return h;
}
