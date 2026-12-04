// 点/线/面列表页：按世界书分组的增删改、锁线、阶段切换、自动生成线清单。
// 所有写操作经 store；删除与大纲整体替换走 saveConfirmed（破坏性操作）。

import { el, esc, toast, askConfirm } from './dom.js';
import { createPoint, sortPoints } from '../point.js';
import { createLine, updateLine, LINE_STAGES } from '../lines.js';
import { createOutline, currentNode } from '../outline.js';
import { generateLineDrafts, generatePointDrafts } from '../autogen.js';

function bookSelect(plugin, ui, selected) {
  const scope = plugin.getScope();
  const sel = el('select', { class: 'slp-select' });
  for (const s of scope.storylines) {
    const o = el('option', { value: s.worldBookId, text: `${s.storylineName}（${s.worldBookId}）` });
    if (s.worldBookId === selected) o.selected = true;
    sel.append(o);
  }
  sel.addEventListener('change', () => { ui.state.worldBookId = sel.value; ui.rerender(); });
  return el('label', { class: 'slp-field' }, '世界书：', sel);
}

export function renderLists(root, plugin, ui) {
  const scope = plugin.getScope();
  const data = plugin.store.read();
  const wb = ui.state.worldBookId || scope.worldBookIds[0] || '';
  const book = data.byWorldBook[wb] ?? { points: [], lines: [], outlines: [], crossovers: [] };
  const storyline = scope.storylines.find((s) => s.worldBookId === wb);

  if (scope.isEmpty) {
    root.append(el('p', { class: 'slp-empty', text: '还没开任何世界书：先在 SillyTavern 里打开一条故事线的世界书，插件只显示已开书的内容。' }));
    return;
  }

  root.append(el('div', { class: 'slp-row' },
    bookSelect(plugin, ui, wb),
    el('button', { class: 'slp-btn', text: '自动生成线清单', onclick: async () => {
      const entries = await plugin.host.loadWorldBookEntries(wb);
      const r = generateLineDrafts(entries, { worldBookId: wb, storylineId: storyline?.storylineId, manualMapping: data.mappings });
      if (!r.ok) { toast(root, `生成失败：${r.errors.join('；')}`, 'error'); return; }
      ui.state.drafts = { lines: r.value.drafts, points: generatePointDrafts(r.value.drafts, { worldBookId: wb }), skipped: r.value.skipped, main: r.value.main };
      ui.rerender();
    } }),
    el('button', { class: 'slp-btn', text: '手动映射…', onclick: () => { ui.state.showMapping = !ui.state.showMapping; ui.rerender(); } }),
  ));

  if (ui.state.showMapping) root.append(renderMapping(root, plugin, ui, wb));
  if (ui.state.drafts) root.append(renderDrafts(root, plugin, ui, wb));

  // ---- 线 ----
  const linesSec = el('section', { class: 'slp-group' }, el('h3', { text: '线（事件线）' }));
  for (const line of book.lines ?? []) {
    const row = el('div', { class: 'slp-item' });
    row.innerHTML = `<b>${esc(line.name)}</b> <span class="slp-tag">${esc(line.stage)}</span>${line.locked ? '<span class="slp-tag">锁线</span>' : ''}<span class="slp-muted">${esc(line.description ?? '')}</span><br><span class="slp-muted">下一步：${esc(line.next ?? '')}</span> `;
    const stageSel = el('select', { class: 'slp-select' });
    for (const st of LINE_STAGES) {
      const o = el('option', { value: st, text: st });
      if (st === line.stage) o.selected = true;
      stageSel.append(o);
    }
    stageSel.addEventListener('change', () => {
      const r = updateLine(line, { stage: stageSel.value });
      if (!r.ok) { toast(root, r.errors.join('；'), 'error'); ui.rerender(); return; }
      plugin.store.applyLocal((d) => { d.byWorldBook[wb].lines = d.byWorldBook[wb].lines.map((l) => (l.id === line.id ? r.value : l)); return d; });
      ui.rerender();
    });
    const lockBtn = el('button', { class: 'slp-btn slp-btn-sm', text: line.locked ? '解锁' : '锁线', onclick: () => {
      plugin.store.applyLocal((d) => { d.byWorldBook[wb].lines = d.byWorldBook[wb].lines.map((l) => (l.id === line.id ? { ...l, locked: !l.locked } : l)); return d; });
      ui.rerender();
    } });
    const delBtn = el('button', { class: 'slp-btn slp-btn-sm slp-btn-danger', text: '删除', onclick: async () => {
      if (line.locked) { toast(root, '锁线不可删除：先解锁。', 'error'); return; }
      if (!askConfirm(`删除线「${line.name}」？该操作会保存确认。`)) return;
      const r = await plugin.store.saveConfirmed((d) => { d.byWorldBook[wb].lines = d.byWorldBook[wb].lines.filter((l) => l.id !== line.id); return d; });
      toast(root, `删除完成（保存状态：${r.state}）`, r.state === 'confirmed' ? 'ok' : 'info');
      ui.rerender();
    } });
    row.append(stageSel, ' ', lockBtn, ' ', delBtn);
    linesSec.append(row);
  }
  linesSec.append(renderLineForm(root, plugin, ui, wb));
  root.append(linesSec);

  // ---- 点 ----
  const pointsSec = el('section', { class: 'slp-group' }, el('h3', { text: '点（日程）' }));
  for (const p of sortPoints(book.points ?? [])) {
    const row = el('div', { class: 'slp-item' });
    row.innerHTML = `<b>${esc(p.date || '未定日期')}</b> ${esc(p.title)} <span class="slp-tag">${esc(p.type)}</span><span class="slp-muted">${esc(p.description ?? '')}</span> `;
    row.append(el('button', { class: 'slp-btn slp-btn-sm slp-btn-danger', text: '删除', onclick: async () => {
      if (!askConfirm(`删除点「${p.title}」？`)) return;
      const r = await plugin.store.saveConfirmed((d) => { d.byWorldBook[wb].points = d.byWorldBook[wb].points.filter((x) => x.id !== p.id); return d; });
      toast(root, `删除完成（保存状态：${r.state}）`, 'info');
      ui.rerender();
    } }));
    pointsSec.append(row);
  }
  pointsSec.append(renderPointForm(root, plugin, ui, wb));
  root.append(pointsSec);

  // ---- 面 ----
  const outlinesSec = el('section', { class: 'slp-group' }, el('h3', { text: '面（大纲，正式稿只有一份）' }));
  for (const o of book.outlines ?? []) {
    const cur = currentNode(o);
    const row = el('div', { class: 'slp-item' });
    row.innerHTML = `<b>${esc(o.title)}</b> <span class="slp-muted">当前节点：${esc(cur?.title ?? '')}</span><br>${(o.nodes ?? []).map((n, i) => `${i === o.currentNodeIndex ? '▶' : '·'} ${esc(n.title)}（${esc(n.type ?? '')}）`).join('<br>')} `;
    const adv = el('button', { class: 'slp-btn slp-btn-sm', text: '推进到下一节点', onclick: () => {
      if (o.currentNodeIndex + 1 >= (o.nodes ?? []).length) { toast(root, '已经是最后一个节点。', 'info'); return; }
      plugin.store.applyLocal((d) => { d.byWorldBook[wb].outlines = d.byWorldBook[wb].outlines.map((x) => (x.id === o.id ? { ...x, currentNodeIndex: x.currentNodeIndex + 1 } : x)); return d; });
      ui.rerender();
    } });
    const del = el('button', { class: 'slp-btn slp-btn-sm slp-btn-danger', text: '删除大纲', onclick: async () => {
      if (!askConfirm(`删除大纲「${o.title}」？整体替换/删除走保存确认。`)) return;
      const r = await plugin.store.saveConfirmed((d) => { d.byWorldBook[wb].outlines = d.byWorldBook[wb].outlines.filter((x) => x.id !== o.id); return d; });
      toast(root, `删除完成（保存状态：${r.state}）`, 'info');
      ui.rerender();
    } });
    row.append(el('br'), adv, ' ', del);
    outlinesSec.append(row);
  }
  outlinesSec.append(renderOutlineForm(root, plugin, ui, wb));
  root.append(outlinesSec);
}

function renderMapping(root, plugin, ui, wb) {
  const data = plugin.store.read();
  const mapping = data.mappings?.[wb] ?? { lines: [], ignore: [], rename: {} };
  const box = el('section', { class: 'slp-group' }, el('h3', { text: '手动“世界书 → 线”映射（覆盖自动结果）' }));
  box.append(el('p', { class: 'slp-muted', text: '每行一条显式线：线名|阶段|说明（阶段可空，默认起线）。同名时手动优先；ignore 行写角色名可跳过该角色的自动线。' }));
  const ta = el('textarea', { class: 'slp-textarea', rows: 4, placeholder: '例：秦若菲线|延展|主线\nignore: 吴悠' });
  ta.value = [
    ...(mapping.lines ?? []).map((l) => `${l.name}|${l.stage}|${l.description ?? ''}`),
    ...(mapping.ignore ?? []).map((n) => `ignore: ${n}`),
  ].join('\n');
  const save = el('button', { class: 'slp-btn', text: '保存映射', onclick: () => {
    const lines = [];
    const ignore = [];
    for (const raw of ta.value.split('\n')) {
      const t = raw.trim();
      if (!t) continue;
      if (t.startsWith('ignore:')) { ignore.push(t.slice(7).trim()); continue; }
      const [name, stage, description] = t.split('|').map((s) => (s ?? '').trim());
      lines.push({ name, stage: stage || '起线', description: description ?? '', characters: [] });
    }
    plugin.store.applyLocal((d) => { d.mappings[wb] = { lines, ignore, rename: mapping.rename ?? {} }; return d; });
    toast(root, '映射已保存，下次自动生成时生效。', 'ok');
    ui.rerender();
  } });
  box.append(ta, el('br'), save);
  return box;
}

function renderDrafts(root, plugin, ui, wb) {
  const d = ui.state.drafts;
  const box = el('section', { class: 'slp-group slp-draft' }, el('h3', { text: `自动生成草稿（主线：${d.main}，确认后才写入）` }));
  for (const l of d.lines) box.append(el('div', { class: 'slp-item', html: `<b>${esc(l.name)}</b> <span class="slp-tag">${esc(l.kind)}</span> ${esc(l.description)}` }));
  if (d.skipped.length) box.append(el('p', { class: 'slp-muted', text: `跳过：${d.skipped.map((s) => `${s.name}（${s.reason}）`).join('、')}` }));
  box.append(el('p', { class: 'slp-muted', text: `同时生成 ${d.points.length} 个点草稿（日期为空的需在确认时补日期）。` }));
  const confirmBtn = el('button', { class: 'slp-btn slp-btn-primary', text: '确认写入', onclick: async () => {
    const lines = d.lines.map(({ status, kind, ...rest }) => rest);
    const points = d.points.map(({ status, needsDate, lineId, ...rest }) => rest);
    const r = await plugin.store.saveConfirmed((data) => {
      const b = data.byWorldBook[wb] ?? { points: [], lines: [], outlines: [], crossovers: [] };
      const names = new Set(b.lines.map((l) => l.name));
      b.lines = [...b.lines, ...lines.filter((l) => !names.has(l.name))];
      b.points = [...b.points, ...points];
      data.byWorldBook[wb] = b;
      return data;
    });
    toast(root, `已写入（保存状态：${r.state}）`, r.state === 'confirmed' ? 'ok' : 'info');
    ui.state.drafts = null;
    ui.rerender();
  } });
  box.append(confirmBtn, ' ', el('button', { class: 'slp-btn', text: '丢弃草稿', onclick: () => { ui.state.drafts = null; ui.rerender(); } }));
  return box;
}

function renderLineForm(root, plugin, ui, wb) {
  const form = el('div', { class: 'slp-form' });
  const name = el('input', { class: 'slp-input', placeholder: '线名（≤10字）' });
  const desc = el('input', { class: 'slp-input', placeholder: '说明' });
  const next = el('input', { class: 'slp-input', placeholder: '下一步' });
  form.append(name, desc, next, el('button', { class: 'slp-btn', text: '新建线', onclick: () => {
    const r = createLine({ worldBookId: wb, name: name.value, description: desc.value, next: next.value });
    if (!r.ok) { toast(root, r.errors.join('；'), 'error'); return; }
    plugin.store.applyLocal((d) => { const b = d.byWorldBook[wb] ?? { points: [], lines: [], outlines: [], crossovers: [] }; b.lines = [...(b.lines ?? []), r.value]; d.byWorldBook[wb] = b; return d; });
    ui.rerender();
  } }));
  return form;
}

function renderPointForm(root, plugin, ui, wb) {
  const form = el('div', { class: 'slp-form' });
  const date = el('input', { class: 'slp-input', placeholder: '日期 YYYY-MM-DD' });
  const title = el('input', { class: 'slp-input', placeholder: '标题' });
  const desc = el('input', { class: 'slp-input', placeholder: '说明' });
  const type = el('select', { class: 'slp-select' });
  for (const t of ['main', 'hidden', 'bond']) type.append(el('option', { value: t, text: t }));
  form.append(date, title, desc, type, el('button', { class: 'slp-btn', text: '新建点', onclick: () => {
    const r = createPoint({ worldBookId: wb, date: date.value, title: title.value, description: desc.value, type: type.value });
    if (!r.ok) { toast(root, r.errors.join('；'), 'error'); return; }
    plugin.store.applyLocal((d) => { const b = d.byWorldBook[wb] ?? { points: [], lines: [], outlines: [], crossovers: [] }; b.points = [...(b.points ?? []), r.value]; d.byWorldBook[wb] = b; return d; });
    ui.rerender();
  } }));
  return form;
}

function renderOutlineForm(root, plugin, ui, wb) {
  const form = el('div', { class: 'slp-form' });
  const title = el('input', { class: 'slp-input', placeholder: '大纲标题' });
  const nodes = el('input', { class: 'slp-input', placeholder: '节点，用 / 分隔，例：开局/冲突/收束' });
  form.append(title, nodes, el('button', { class: 'slp-btn', text: '新建大纲', onclick: () => {
    const r = createOutline({ worldBookId: wb, title: title.value, nodes: nodes.value.split('/').map((t) => ({ title: t.trim() })).filter((n) => n.title) });
    if (!r.ok) { toast(root, r.errors.join('；'), 'error'); return; }
    plugin.store.applyLocal((d) => { const b = d.byWorldBook[wb] ?? { points: [], lines: [], outlines: [], crossovers: [] }; b.outlines = [...(b.outlines ?? []), r.value]; d.byWorldBook[wb] = b; return d; });
    ui.rerender();
  } }));
  return form;
}
