// 面板外壳：左侧竖排导航栏 + 右侧内容区，布局对齐原版「构画」
// （右上角浮窗、左栏图标+单字、顶栏标题与状态、橙色主按钮）。
// 业务在各页模块里，外壳只做三件事：建 DOM 壳、按页签分发渲染、保存状态栏。
// 无 document 时返回 null。

import { el, clear, toast } from './dom.js';
import { renderLists } from './lists.js';
import { renderCrossover } from './crossover-ui.js';
import { renderSpace } from './space-ui.js';
import { renderOptimize } from './optimize-ui.js';
import { renderDirection } from './direction-ui.js';
import { renderBackup } from './backup-ui.js';
import { renderExtras } from './extras-ui.js';
import { renderIo } from './io-ui.js';

// [id, 全称, 左栏单字, 左栏小字]
export const TABS = Object.freeze([
  ['lists', '点线面', '点', '点线面'],
  ['crossover', '交叉', '叉', '交叉'],
  ['space', '间', '间', '间'],
  ['optimize', '优化', '优', '优化'],
  ['direction', '方向', '向', '方向'],
  ['backup', '备份/快照', '备', '备份'],
  ['extras', '棱·坐标·记忆·暗账·历法', '棱', '棱坐标'],
  ['io', '导入导出', '导', '导入导出'],
]);

const RENDERERS = {
  lists: renderLists,
  crossover: renderCrossover,
  space: renderSpace,
  optimize: renderOptimize,
  direction: renderDirection,
  backup: renderBackup,
  extras: renderExtras,
  io: renderIo,
};

export function mountPanel(root, plugin) {
  if (typeof document === 'undefined' || !root) return null;
  const ui = {
    state: { tab: 'lists', worldBookId: null, drafts: null, showMapping: false, candidates: [], prefill: null, pendingCard: null, manualDraft: null, characters: null, charEntries: null, charSkipped: null, charUid: null, charEdit: null, charPreview: null, dirDraft: null, exportJson: null },
    rerender: () => render(),
  };
  const shell = el('div', { class: 'slp-panel' });
  const rail = el('div', { class: 'slp-tabs' });
  const main = el('div', { class: 'slp-main' });
  const header = el('div', { class: 'slp-header' });
  const content = el('div', { class: 'slp-content' });
  const status = el('div', { class: 'slp-status slp-muted' });
  main.append(header, content, status);
  shell.append(rail, main);

  function render() {
    clear(header);
    clear(rail);
    clear(content);
    const scope = plugin.getScope();
    const data = plugin.store.read();
    const cap = plugin.host.getGenerateCapability();
    const current = TABS.find(([id]) => id === ui.state.tab) ?? TABS[0];
    const closeBtn = el('button', { class: 'slp-close', text: '✕', title: '关闭面板' });
    closeBtn.addEventListener('click', () => { root.style.display = 'none'; });
    header.append(
      el('span', { class: 'slp-title', text: current[1] }),
      el('span', { class: 'slp-badge', text: `v${plugin.version ?? '1.0'}` }),
      el('span', { class: 'slp-badge', text: cap === 'none' ? 'LLM：手动草稿' : 'LLM：宿主模型' }),
      el('span', { class: 'slp-badge', text: data.optimizeMode ? '优化：开' : '优化：关' }),
      el('span', { class: 'slp-badge', text: scope.isEmpty ? '未开世界书' : `已开 ${scope.storylines.length} 本` }),
      closeBtn,
    );
    for (const [id, label, icon, short] of TABS) {
      const b = el('button', { class: `slp-tab${ui.state.tab === id ? ' slp-tab-active' : ''}`, title: label });
      b.dataset.label = label;
      b.append(
        el('span', { class: 'slp-tab-icon', text: icon }),
        el('span', { class: 'slp-tab-label', text: short }),
      );
      b.addEventListener('click', () => { ui.state.tab = id; render(); });
      rail.append(b);
    }
    const renderTab = RENDERERS[ui.state.tab] ?? renderLists;
    try {
      renderTab(content, plugin, ui);
    } catch (e) {
      content.append(el('p', { class: 'slp-warn', text: `这一页渲染出错：${e?.message ?? e}（数据未改动）` }));
    }
    clear(status);
    status.append(
      el('span', { text: `保存状态：${plugin.store.isDirty() ? '有未确认保存的改动' : '无未保存改动'}（local-applied ≠ 已落盘）` }),
      ' ',
      el('button', { class: 'slp-btn slp-btn-sm', text: '确认保存到聊天', onclick: async () => {
        const r = await plugin.store.saveConfirmed((d) => d);
        toast(content, `保存结果：${r.state}`, r.state === 'confirmed' ? 'ok' : 'info');
        render();
      } }),
    );
  }

  root.append(shell);
  render();
  return { ui, rerender: render, destroy() { shell.remove(); } };
}
