// 备份与快照页：备份列表（查看 / 一键回退）、时间旅行快照（拍 / 恢复）。
// 回退角色资料：把备份原文写回世界书对应条目（经宿主保存）；
// 回退大纲：把备份内容作为正式稿整体替换（走 saveConfirmed）。

import { el, esc, toast, askConfirm } from './dom.js';
import { listBackups, restoreBackup, removeBackup } from '../backup.js';
import { takeSnapshot, addSnapshot, restoreSnapshot, listSnapshots } from '../snapshot.js';

export function renderBackup(root, plugin, ui) {
  const data = plugin.store.read();
  const sec = el('section', { class: 'slp-group' }, el('h3', { text: '备份列表（写回世界书之前自动存）' }));
  const backups = listBackups(data.backups);
  if (!backups.length) sec.append(el('p', { class: 'slp-muted', text: '暂无备份：优化模式里改角色资料、确认写回时会自动备份原条目。' }));
  for (const b of backups) {
    const row = el('details', { class: 'slp-item' });
    row.append(el('summary', { html: `<b>${esc(b.characterName)}</b> <span class="slp-tag">${esc(b.template || '未知模板')}</span> <span class="slp-muted">${esc(b.createdAt)} · ${esc(b.worldBookId)}</span>` }));
    row.append(el('pre', { class: 'slp-pre', text: b.originalContent.slice(0, 2000) }));
    row.append(el('button', { class: 'slp-btn slp-btn-sm slp-btn-primary', text: '一键回退到这份', onclick: async () => {
      if (!askConfirm(`把「${b.characterName}」回退到 ${b.createdAt} 的备份？会覆盖当前世界书条目。`)) return;
      const r = restoreBackup(data.backups, b.id);
      if (!r.ok) { toast(root, r.errors.join('；'), 'error'); return; }
      if (r.value.kind === 'character') {
        const entries = await plugin.host.loadWorldBookEntries(r.value.worldBookId);
        const entry = entries.find((e) => String(e.comment ?? '') === r.value.characterName);
        if (!entry) { toast(root, '世界书里找不到该角色条目，回退取消。', 'error'); return; }
        const next = entries.map((e) => (e === entry ? { ...e, content: r.value.content } : e));
        const saved = await plugin.host.saveWorldBookEntries(r.value.worldBookId, next);
        toast(root, saved.ok ? '已回退到备份。' : `回退写回失败：${saved.error}`, saved.ok ? 'ok' : 'error');
      } else {
        toast(root, '该备份不是角色条目，请在对应模块回退。', 'info');
      }
      ui.rerender();
    } }), ' ', el('button', { class: 'slp-btn slp-btn-sm', text: '删除这份备份', onclick: () => {
      plugin.store.applyLocal((d) => { d.backups = removeBackup(d.backups, b.id); return d; });
      ui.rerender();
    } }));
    sec.append(row);
  }
  root.append(sec);

  // 快照（时间旅行）
  const snapSec = el('section', { class: 'slp-group' }, el('h3', { text: '时间旅行：点线面状态快照' }));
  const label = el('input', { class: 'slp-input', placeholder: '快照备注，例如：桃李杯之前' });
  snapSec.append(el('div', { class: 'slp-form' }, label, el('button', { class: 'slp-btn', text: '拍一张快照', onclick: () => {
    const s = takeSnapshot(plugin.store.read(), label.value);
    if (!s.ok) { toast(root, s.errors.join('；'), 'error'); return; }
    plugin.store.applyLocal((d) => { d.snapshots = addSnapshot(d.snapshots, s.value); return d; });
    toast(root, '快照已保存。', 'ok');
    ui.rerender();
  } })));
  for (const s of listSnapshots(data.snapshots)) {
    const row = el('div', { class: 'slp-item' });
    row.innerHTML = `<b>${esc(s.label)}</b> <span class="slp-muted">${esc(s.createdAt)}</span> `;
    row.append(el('button', { class: 'slp-btn slp-btn-sm slp-btn-primary', text: '恢复到这张快照', onclick: async () => {
      if (!askConfirm(`恢复到快照「${s.label}」？当前点线面状态会被整体替换（恢复本身走保存确认）。`)) return;
      const r = restoreSnapshot(data.snapshots, s.id);
      if (!r.ok) { toast(root, r.errors.join('；'), 'error'); return; }
      const saved = await plugin.store.saveConfirmed(() => r.value.data);
      toast(root, `已恢复（保存状态：${saved.state}）`, saved.state === 'confirmed' ? 'ok' : 'info');
      ui.rerender();
    } }));
    snapSec.append(row);
  }
  root.append(snapSec);
}
