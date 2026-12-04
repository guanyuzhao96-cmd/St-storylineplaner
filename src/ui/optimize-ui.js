// 优化/规划模式页：开关 + 角色资料编辑器（改前改后对照、确认才写回）。
// 流程：选角色 -> 识别模板 -> 按本模板字段编辑 -> 出对照 -> 先备份原条目 ->
// 确认后经宿主 saveWorldInfo 写回。开关关着时编辑入口不可点（不只靠提示）。
// 简单版绝不升版：编辑器只列本模板字段，改其他模板字段的请求会被拒绝。

import { el, esc, toast } from './dom.js';
import { detectTemplate, templateFields, applyOptimizeEdit, getFieldValue } from '../optimize.js';
import { parseCharacterEntries } from '../autogen.js';
import { createBackup, addBackup } from '../backup.js';
import { buildOptimizePrompt, extractJsonBlock } from '../prompts.js';
import { TEMPLATE_CWB, TEMPLATE_UNKNOWN } from '../templates.js';

export function renderOptimize(root, plugin, ui) {
  const data = plugin.store.read();
  const on = data.optimizeMode === true;
  const toggle = el('label', { class: 'slp-toggle' });
  const cb = el('input', { type: 'checkbox' });
  cb.checked = on;
  cb.addEventListener('change', () => {
    plugin.setOptimizeMode(cb.checked);
    toast(root, cb.checked ? '优化模式已开：现在可以改角色资料。' : '优化模式已关：只读。', 'info');
    ui.rerender();
  });
  toggle.append(cb, ' 优化/规划模式（开着才能改角色资料）');
  root.append(toggle);
  if (!on) {
    root.append(el('p', { class: 'slp-muted', text: '开关关着时只读：下面的编辑入口不可点。打开开关才能改角色资料、规划当前故事线。' }));
    return;
  }
  const scope = plugin.getScope();
  if (scope.isEmpty) {
    root.append(el('p', { class: 'slp-empty', text: '还没开任何世界书。' }));
    return;
  }
  const wb = ui.state.worldBookId || scope.worldBookIds[0];
  const sel = el('select', { class: 'slp-select' });
  for (const s of scope.storylines) {
    const o = el('option', { value: s.worldBookId, text: s.storylineName });
    if (s.worldBookId === wb) o.selected = true;
    sel.append(o);
  }
  sel.addEventListener('change', () => { ui.state.worldBookId = sel.value; ui.state.charUid = null; ui.state.charEdit = null; ui.rerender(); });
  root.append(el('div', { class: 'slp-row' }, el('label', {}, '世界书：', sel)));

  // 角色列表（异步读世界书条目；读不到时提示，不编造）。
  const listSec = el('section', { class: 'slp-group' }, el('h3', { text: '角色资料（按原模板改）' }));
  if (!ui.state.characters) {
    listSec.append(el('p', { class: 'slp-muted', text: '正在读世界书条目…' }));
    plugin.host.loadWorldBookEntries(wb).then((entries) => {
      const { characters, skipped } = parseCharacterEntries(entries);
      ui.state.characters = characters;
      ui.state.charSkipped = skipped;
      ui.state.charEntries = entries;
      ui.rerender();
    });
    root.append(listSec);
    return;
  }
  for (const c of ui.state.characters) {
    const row = el('div', { class: 'slp-item' });
    row.innerHTML = `<b>${esc(c.name)}</b> <span class="slp-tag">${esc(c.grade || '未分级')}</span><span class="slp-tag">${esc(c.template === 'full' ? '充分版' : c.template === 'simple' ? '简单版' : c.template)}</span><span class="slp-muted">${esc(c.role ?? '')}</span> `;
    row.append(el('button', { class: 'slp-btn slp-btn-sm', text: '编辑', onclick: () => {
      const entry = (ui.state.charEntries ?? []).find((e) => String(e.uid) === String(c.uid));
      ui.state.charUid = c.uid;
      ui.state.charEdit = { uid: c.uid, name: c.name, template: c.template, grade: c.grade, content: String(entry?.content ?? ''), edits: {} };
      ui.rerender();
    } }));
    listSec.append(row);
  }
  if ((ui.state.charSkipped ?? []).length) {
    listSec.append(el('p', { class: 'slp-muted', text: `跳过（不优化）：${ui.state.charSkipped.map((s) => `${s.name}（${s.reason}）`).join('、')}` }));
  }
  root.append(listSec);

  if (ui.state.charEdit) root.append(renderEditor(root, plugin, ui, wb));
}

function renderEditor(root, plugin, ui, wb) {
  const edit = ui.state.charEdit;
  const box = el('section', { class: 'slp-group slp-draft' }, el('h3', { text: `编辑：${edit.name}（${edit.template === 'full' ? '充分版' : '简单版'}，只改本模板字段）` }));
  if (edit.template === TEMPLATE_CWB || edit.template === TEMPLATE_UNKNOWN) {
    box.append(el('p', { class: 'slp-warn', text: edit.template === TEMPLATE_CWB ? 'CWB 动态档案直接跳过，不优化。' : '模板未知：请先人工确认模板（下面选），不得自动升版、不得自动补字段。' }));
    if (edit.template === TEMPLATE_UNKNOWN) {
      const sel = el('select', { class: 'slp-select' });
      for (const t of ['simple', 'full']) sel.append(el('option', { value: t, text: t === 'simple' ? '按简单版改' : '按充分版改' }));
      box.append(el('label', {}, '人工确认模板：', sel, ' '), el('button', { class: 'slp-btn', text: '确认模板', onclick: () => {
        edit.template = sel.value;
        ui.rerender();
      } }));
    }
    return box;
  }
  const fields = templateFields(edit.template);
  const inputs = {};
  for (const f of fields) {
    const inp = el('textarea', { class: 'slp-textarea slp-field-input', rows: 2, placeholder: f });
    inp.value = getFieldValue(edit.content, f);
    inputs[f] = inp;
    box.append(el('label', { class: 'slp-field' }, `${f}：`, inp));
  }
  box.append(el('button', { class: 'slp-btn', text: 'AI 生成优化建议', onclick: async () => {
    const prompt = buildOptimizePrompt({ name: edit.name, grade: edit.grade, template: edit.template }, {});
    const gen = await plugin.host.generate(`${prompt}\n\n当前资料字段（只给字段名，不给描写原文）：${fields.join('、')}。请对“性格 / 与主角关系”两字段各给一版更具体的写法，只返回 JSON。`);
    if (!gen.ok) { toast(root, `生成失败（${gen.error}），请手动填写。`, 'error'); return; }
    const parsed = extractJsonBlock(gen.text);
    if (parsed?.edits) {
      for (const [f, v] of Object.entries(parsed.edits)) if (inputs[f]) inputs[f].value = String(v);
      toast(root, '已把模型建议填入编辑框，请逐条检查后再确认。', 'ok');
    } else {
      toast(root, '模型返回的不是合法 JSON，请手动填写。', 'error');
    }
  } }), ' ', el('button', { class: 'slp-btn slp-btn-primary', text: '对照并确认写回', onclick: async () => {
    const edits = {};
    for (const [f, inp] of Object.entries(inputs)) {
      const orig = getFieldValue(edit.content, f);
      if (inp.value !== orig) edits[f] = inp.value;
    }
    if (!Object.keys(edits).length) { toast(root, '没有改动。', 'info'); return; }
    const r = applyOptimizeEdit(edit.content, edit.template, edits);
    if (!r.ok) { toast(root, r.errors.join('；'), 'error'); return; }
    ui.state.charPreview = r.value;
    ui.rerender();
  } }));

  if (ui.state.charPreview) {
    const prev = ui.state.charPreview;
    const diffBox = el('div', { class: 'slp-group' }, el('h3', { text: '改前 / 改后对照（确认后才写回）' }));
    for (const d of prev.diff.filter((x) => x.changed)) {
      diffBox.append(el('div', { class: 'slp-item', html: `<b>${esc(d.field)}</b><br><span class="slp-muted">改前：${esc(d.before || '（空）')}</span><br>改后：${esc(d.after || '（空）')}` }));
    }
    diffBox.append(el('button', { class: 'slp-btn slp-btn-primary', text: '确认写回（先备份原条目）', onclick: async () => {
      const entries = await plugin.host.loadWorldBookEntries(wb);
      const entry = entries.find((e) => String(e.uid) === String(edit.uid ?? ui.state.charUid));
      if (!entry) { toast(root, '找不到原条目，写回取消。', 'error'); return; }
      // 1) 先备份原条目进存储；2) 再经宿主写回世界书。
      const bk = createBackup(entry.content, { worldBookId: wb, characterName: edit.name, template: edit.template, kind: 'character' });
      if (bk.ok) plugin.store.applyLocal((d) => { d.backups = addBackup(d.backups, bk.value); return d; });
      const next = entries.map((e) => (e === entry ? { ...e, content: prev.content } : e));
      const saved = await plugin.host.saveWorldBookEntries(wb, next);
      if (!saved.ok) { toast(root, `写回失败：${saved.error}（原条目已备份，可在备份页回退）`, 'error'); return; }
      ui.state.charPreview = null;
      ui.state.charEdit = null;
      ui.state.characters = null;
      toast(root, '已写回世界书，原条目已备份。', 'ok');
      ui.rerender();
    } }), ' ', el('button', { class: 'slp-btn', text: '取消', onclick: () => { ui.state.charPreview = null; ui.rerender(); } }));
    box.append(diffBox);
  }
  return box;
}
