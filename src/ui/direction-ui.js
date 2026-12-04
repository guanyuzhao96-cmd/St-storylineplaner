// 方向条目页：按当前点线面生成发展方向草稿（可 AI 生成、可手填），
// 用户确认后才写进世界书；写回走 host.ensureDirectionEntry（含读取回退检测），
// 成功后把实际生效的方案（direct / fallback）记进 store.directionEntries。

import { el, esc, toast } from './dom.js';
import { buildDirectionDraft, parseDirectionContent, resolveDirectionEntryMode } from '../optimize.js';
import { generateDirectionWithLLM } from '../space.js';

export function renderDirection(root, plugin, ui) {
  const scope = plugin.getScope();
  const data = plugin.store.read();
  if (scope.isEmpty) {
    root.append(el('p', { class: 'slp-empty', text: '还没开任何世界书。' }));
    return;
  }
  const wb = ui.state.worldBookId || scope.worldBookIds[0];
  const storyline = scope.storylines.find((s) => s.worldBookId === wb);
  const sel = el('select', { class: 'slp-select' });
  for (const s of scope.storylines) {
    const o = el('option', { value: s.worldBookId, text: s.storylineName });
    if (s.worldBookId === wb) o.selected = true;
    sel.append(o);
  }
  sel.addEventListener('change', () => { ui.state.worldBookId = sel.value; ui.state.dirDraft = null; ui.rerender(); });
  root.append(el('div', { class: 'slp-row' }, el('label', {}, '世界书：', sel)));

  const mode = data.directionEntries?.[wb]?.mode;
  if (mode) root.append(el('p', { class: 'slp-muted', text: `当前方向条目方案：${mode === 'direct' ? '标准（disable:true + 永不触发 key，宿主可读到）' : '备用（宿主过滤 disable 条目，改用 disable:false + 永不触发 key）'}` }));

  const scoped = plugin.scopedData();
  const book = scoped.lines.filter((l) => l.worldBookId === wb);
  const draft = ui.state.dirDraft ?? buildDirectionDraft({
    points: scoped.points.filter((p) => p.worldBookId === wb),
    lines: book,
    outlines: scoped.outlines.filter((o) => o.worldBookId === wb),
    crossovers: scoped.crossovers.filter((c) => (c.worldBookIds ?? []).includes(wb)),
  });
  const fields = [
    ['currentNode', '当前节点'], ['next', '下一步'], ['pace', '节奏'], ['goal', '目标'], ['forbidden', '禁区'],
  ];
  const inputs = {};
  const box = el('section', { class: 'slp-group' }, el('h3', { text: '发展方向（隐藏条目，每本世界书一条）' }));
  for (const [key, label] of fields) {
    const inp = el('input', { class: 'slp-input slp-input-wide', placeholder: label });
    inp.value = draft[key] ?? '';
    inputs[key] = inp;
    box.append(el('label', { class: 'slp-field' }, `${label}：`, inp));
  }
  const cross = el('input', { class: 'slp-input slp-input-wide', placeholder: '交叉共享事件，用；分隔' });
  cross.value = (draft.crossovers ?? []).join('；');
  box.append(el('label', { class: 'slp-field' }, '交叉共享事件：', cross));
  box.append(el('p', { class: 'slp-hidden-note', text: '隐藏机制：条目 disable:true 且 key 永不触发，不注入主聊天；插件只直接读世界书原始条目。若宿主读不到 disable 条目，写回时自动改用备用方案（见 DESIGN.md §5）。' }));

  const readBtn = (text, fn) => el('button', { class: 'slp-btn', text, onclick: fn });
  box.append(
    readBtn('按当前点线面生成草稿', () => { ui.state.dirDraft = buildDirectionDraft({ points: scoped.points.filter((p) => p.worldBookId === wb), lines: book, outlines: scoped.outlines.filter((o) => o.worldBookId === wb), crossovers: scoped.crossovers.filter((c) => (c.worldBookIds ?? []).includes(wb)) }); ui.rerender(); }),
    ' ',
    readBtn('AI 生成草稿', async () => {
      const r = await generateDirectionWithLLM(plugin.host, { points: scoped.points, lines: scoped.lines, outlines: scoped.outlines, crossovers: scoped.crossovers }, storyline?.storylineName ?? '');
      if (!r.ok) { toast(root, `生成失败（${(r.errors ?? []).join('；')}），请手动填写。`, 'error'); return; }
      ui.state.dirDraft = r.value;
      ui.rerender();
    }),
    ' ',
    el('button', { class: 'slp-btn slp-btn-primary', text: '确认写进世界书', onclick: async () => {
      const direction = {
        currentNode: inputs.currentNode.value, next: inputs.next.value, pace: inputs.pace.value,
        goal: inputs.goal.value, forbidden: inputs.forbidden.value,
        crossovers: cross.value.split('；').map((s) => s.trim()).filter(Boolean),
      };
      const r = await plugin.host.ensureDirectionEntry(wb, storyline?.storylineId ?? wb, direction);
      if (!r.ok) { toast(root, `写回失败：${r.error}`, 'error'); return; }
      plugin.store.applyLocal((d) => { d.directionEntries[wb] = { mode: r.mode, updatedAt: new Date().toISOString() }; return d; });
      toast(root, `方向条目已写进世界书（方案：${r.mode === 'direct' ? '标准' : '备用'}，${r.state === 'saved-unverified' ? '重读未验证到条目，请在世界书编辑器里核对' : '已保存'}）。`, 'ok');
      ui.rerender();
    } }),
    ' ',
    readBtn('读回现有条目', async () => {
      const r = await plugin.host.readDirectionEntry(wb, storyline?.storylineId ?? wb);
      if (!r.found) { toast(root, '这本世界书里还没有方向条目（或宿主过滤了 disable 条目，写回时会走备用方案检测）。', 'info'); return; }
      ui.state.dirDraft = parseDirectionContent(r.entry.content);
      toast(root, `已读回（读取方式：${resolveDirectionEntryMode(r.entry)}）。`, 'ok');
      ui.rerender();
    }),
  );
  root.append(box);
}
