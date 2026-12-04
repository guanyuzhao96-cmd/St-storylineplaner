// 交叉事件页：列表、手动创建、合流开关、自动检测候选。
// 创建时共享结果只写一份；合流默认关闭，勾选时必须写共享后续。

import { el, esc, toast, askConfirm } from './dom.js';
import { createCrossover, setMerge } from '../crossover.js';
import { detectCrossoverCandidates, toDetectEntries } from '../detect.js';

export function renderCrossover(root, plugin, ui) {
  const scope = plugin.getScope();
  const data = plugin.store.read();
  if (scope.storylines.length < 2) {
    root.append(el('p', { class: 'slp-empty', text: '交叉事件至少要开两本世界书：先同时打开两条故事线的世界书。' }));
  }
  const all = Object.entries(data.byWorldBook).flatMap(([wb, v]) => (v.crossovers ?? []).map((c) => ({ ...c, worldBookId: wb })));
  const sec = el('section', { class: 'slp-group' }, el('h3', { text: '交叉事件' }));
  for (const ev of all) {
    const row = el('div', { class: 'slp-item' });
    row.innerHTML = `<b>${esc(ev.title)}</b> <span class="slp-tag">${esc(ev.storylineIds.join(' + '))}</span><br><span class="slp-muted">共享结果：${esc(ev.shared?.outcome ?? '')}</span>${ev.merge?.enabled ? `<br><span class="slp-tag">合流中</span><span class="slp-muted">${esc(ev.merge.continuation)}</span>` : ''}`;
    row.append(el('br'),
      el('button', { class: 'slp-btn slp-btn-sm', text: ev.merge?.enabled ? '取消合流' : '合流一段', onclick: async () => {
        if (ev.merge?.enabled) {
          const r = setMerge(ev, false);
          plugin.store.applyLocal((d) => { d.byWorldBook[ev.worldBookId].crossovers = d.byWorldBook[ev.worldBookId].crossovers.map((x) => (x.id === ev.id ? r.value : x)); return d; });
        } else {
          const cont = prompt('合流期间共享的后续（两条线共用同一段）：');
          if (cont === null) return;
          const r = setMerge(ev, true, cont);
          if (!r.ok) { toast(root, r.errors.join('；'), 'error'); return; }
          plugin.store.applyLocal((d) => { d.byWorldBook[ev.worldBookId].crossovers = d.byWorldBook[ev.worldBookId].crossovers.map((x) => (x.id === ev.id ? r.value : x)); return d; });
        }
        ui.rerender();
      } }),
      ' ',
      el('button', { class: 'slp-btn slp-btn-sm slp-btn-danger', text: '删除', onclick: async () => {
        if (!askConfirm(`删除交叉事件「${ev.title}」？`)) return;
        const r = await plugin.store.saveConfirmed((d) => { d.byWorldBook[ev.worldBookId].crossovers = d.byWorldBook[ev.worldBookId].crossovers.filter((x) => x.id !== ev.id); return d; });
        toast(root, `删除完成（保存状态：${r.state}）`, 'info');
        ui.rerender();
      } }),
    );
    sec.append(row);
  }
  root.append(sec);

  // 自动检测候选
  const detSec = el('section', { class: 'slp-group' }, el('h3', { text: '自动检测候选（扫已开世界书）' }));
  detSec.append(el('button', { class: 'slp-btn', text: '开始检测', onclick: async () => {
    const books = [];
    for (const s of scope.storylines) {
      const entries = await plugin.host.loadWorldBookEntries(s.worldBookId);
      const points = (data.byWorldBook[s.worldBookId]?.points ?? []).map((p) => ({ date: p.date, title: p.title }));
      books.push({ worldBookId: s.worldBookId, storylineId: s.storylineId, storylineName: s.storylineName, entries: toDetectEntries(entries), points });
    }
    ui.state.candidates = detectCrossoverCandidates(books);
    ui.rerender();
  } }));
  for (const c of ui.state.candidates ?? []) {
    const row = el('div', { class: 'slp-item' });
    row.innerHTML = `<span class="slp-tag">${esc(c.type)}</span> <b>${esc(c.name)}</b> <span class="slp-muted">${esc(c.storylineIds.join(' + '))}；${esc(c.evidence.join('；'))}</span> `;
    row.append(el('button', { class: 'slp-btn slp-btn-sm', text: '用它建事件', onclick: () => {
      ui.state.prefill = { title: c.type === 'date' ? `${c.name}同日事件` : c.name, storylineIds: c.storylineIds };
      ui.rerender();
      toast(root, '已填入新建表单，请补共享结果后确认。', 'info');
    } }));
    detSec.append(row);
  }
  if ((ui.state.candidates ?? []).length === 0) detSec.append(el('p', { class: 'slp-muted', text: '未检测，或暂无候选。候选只是建议，确认后才建成交叉事件。' }));
  root.append(detSec);

  // 手动创建
  root.append(renderCreateForm(root, plugin, ui, scope));
}

function renderCreateForm(root, plugin, ui, scope) {
  const pre = ui.state.prefill ?? {};
  const form = el('section', { class: 'slp-group' }, el('h3', { text: '新建交叉事件（手动）' }));
  const title = el('input', { class: 'slp-input', placeholder: '事件标题' });
  title.value = pre.title ?? '';
  const boxes = el('div', { class: 'slp-row' });
  const checks = [];
  for (const s of scope.storylines) {
    const cb = el('input', { type: 'checkbox', value: s.storylineId });
    if ((pre.storylineIds ?? []).includes(s.storylineId)) cb.checked = true;
    checks.push(cb);
    boxes.append(el('label', { class: 'slp-check' }, cb, ` ${s.storylineName}`));
  }
  const date = el('input', { class: 'slp-input', placeholder: '日期 YYYY-MM-DD' });
  const loc = el('input', { class: 'slp-input', placeholder: '地点' });
  const outcome = el('input', { class: 'slp-input', placeholder: '共享结果（必填，只写一份）' });
  const parts = el('textarea', { class: 'slp-textarea', rows: 2, placeholder: '参与者，每行：人名|故事线id|角色' });
  const mergeBox = el('input', { type: 'checkbox' });
  const mergeText = el('input', { class: 'slp-input', placeholder: '合流期间共享的后续（勾选合流时必填）' });
  form.append(
    el('label', { class: 'slp-field' }, '标题：', title),
    el('div', {}, '参与的故事线（至少两条）：', boxes),
    el('label', { class: 'slp-field' }, '日期：', date),
    el('label', { class: 'slp-field' }, '地点：', loc),
    el('label', { class: 'slp-field' }, '共享结果：', outcome),
    el('label', { class: 'slp-field' }, '参与者：', parts),
    el('label', { class: 'slp-check' }, mergeBox, ' 合流一段（之后共享同一段后续）'),
    el('label', { class: 'slp-field' }, '合流后续：', mergeText),
    el('button', { class: 'slp-btn slp-btn-primary', text: '创建', onclick: () => {
      const ids = checks.filter((c) => c.checked).map((c) => c.value);
      const participants = parts.value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
        const [name, storylineId, role] = l.split('|').map((s) => (s ?? '').trim());
        return { name, storylineId, role: role ?? '' };
      });
      const r = createCrossover({
        title: title.value,
        storylineIds: ids,
        worldBookIds: ids,
        shared: { date: date.value, location: loc.value, outcome: outcome.value, participants },
        perspectives: {},
        merge: { enabled: mergeBox.checked, continuation: mergeText.value },
      });
      if (!r.ok) { toast(root, r.errors.join('；'), 'error'); return; }
      const wb = ids[0];
      plugin.store.applyLocal((d) => {
        const b = d.byWorldBook[wb] ?? { points: [], lines: [], outlines: [], crossovers: [] };
        b.crossovers = [...(b.crossovers ?? []), r.value];
        d.byWorldBook[wb] = b;
        return d;
      });
      ui.state.prefill = null;
      toast(root, '交叉事件已创建。', 'ok');
      ui.rerender();
    } }),
  );
  return form;
}
