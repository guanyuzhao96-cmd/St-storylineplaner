// 导入导出页：按世界书导出 / 导入 JSON。
// 导出含点线面 + 交叉 + 方向条目记录 + 轻量模块数据；
// 导入默认 merge（id 冲突跳过并报告），replace 是破坏性操作，
// 导入前自动拍一张快照，并走 saveConfirmed。

import { el, toast, askConfirm, downloadJson } from './dom.js';
import { exportWorldBook, importWorldBook } from '../io.js';
import { takeSnapshot, addSnapshot } from '../snapshot.js';

export function renderIo(root, plugin, ui) {
  const scope = plugin.getScope();
  const data = plugin.store.read();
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
  sel.addEventListener('change', () => { ui.state.worldBookId = sel.value; ui.rerender(); });
  root.append(el('div', { class: 'slp-row' }, el('label', {}, '世界书：', sel)));

  const expSec = el('section', { class: 'slp-group' }, el('h3', { text: '导出（按世界书）' }));
  const expTa = el('textarea', { class: 'slp-textarea', rows: 6, readonly: true, placeholder: '点“生成导出 JSON”后显示，可复制。' });
  expSec.append(
    el('button', { class: 'slp-btn', text: '生成导出 JSON', onclick: () => {
      const r = exportWorldBook(plugin.store.read(), wb);
      if (!r.ok) { toast(root, r.errors.join('；'), 'error'); return; }
      ui.state.exportJson = r.value;
      expTa.value = JSON.stringify(r.value, null, 2);
      ui.rerender();
    } }),
    ' ',
    el('button', { class: 'slp-btn', text: '下载 JSON 文件', onclick: () => {
      const r = exportWorldBook(plugin.store.read(), wb);
      if (!r.ok) { toast(root, r.errors.join('；'), 'error'); return; }
      downloadJson(`storyline-planner-${wb}.json`, r.value);
    } }),
    el('br'), expTa,
  );
  root.append(expSec);

  const impSec = el('section', { class: 'slp-group' }, el('h3', { text: '导入' }));
  const impTa = el('textarea', { class: 'slp-textarea', rows: 6, placeholder: '粘贴导出的 JSON…' });
  const modeSel = el('select', { class: 'slp-select' });
  modeSel.append(el('option', { value: 'merge', text: '合并（冲突的跳过）' }));
  modeSel.append(el('option', { value: 'replace', text: '整本替换（破坏性）' }));
  impSec.append(el('label', {}, '模式：', modeSel), el('br'), impTa, el('br'),
    el('button', { class: 'slp-btn slp-btn-primary', text: '导入', onclick: async () => {
      let json = null;
      try { json = JSON.parse(impTa.value); } catch { toast(root, 'JSON 解析失败。', 'error'); return; }
      const mode = modeSel.value;
      if (mode === 'replace' && !askConfirm('整本替换会丢弃这本世界书现有的点线面（已先自动拍快照，可在备份页恢复）。继续？')) return;
      // 导入前自动拍快照（replace 必备，merge 也拍一份以防万一）。
      const snap = takeSnapshot(plugin.store.read(), `导入前自动快照（${wb}，${mode}）`);
      if (snap.ok) plugin.store.applyLocal((d) => { d.snapshots = addSnapshot(d.snapshots, snap.value); return d; });
      const r = importWorldBook(json, plugin.store.read(), wb, { mode });
      if (!r.ok) { toast(root, r.errors.join('；'), 'error'); return; }
      const saved = await plugin.store.saveConfirmed(() => r.value.data);
      const { imported, skipped } = r.value;
      toast(root, `导入完成：点 ${imported.points} / 线 ${imported.lines} / 面 ${imported.outlines} / 交叉 ${imported.crossovers}；跳过冲突 ${skipped.conflicts.length} 条、无效 ${skipped.invalid.length} 条（保存状态：${saved.state}）。`, 'ok');
      ui.rerender();
    } }),
  );
  root.append(impSec);
}
