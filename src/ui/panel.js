// 面板外壳：页签 + 挂载。业务在各页模块里，外壳只做三件事：
// 建 DOM 壳、按页签分发渲染、保存状态栏。无 document 时返回 null。

import { el, clear, toast } from './dom.js';
import { renderLists } from './lists.js';
import { renderCrossover } from './crossover-ui.js';
import { renderSpace } from './space-ui.js';
import { renderOptimize } from './optimize-ui.js';
import { renderDirection } from './direction-ui.js';
import { renderBackup } from './backup-ui.js';
import { renderExtras } from './extras-ui.js';
import { renderIo } from './io-ui.js';

export const TABS = Object.freeze([
  ['lists', '点线面'],
  ['crossover', '交叉'],
  ['space', '间'],
  ['optimize', '优化'],
  ['direction', '方向'],
  ['backup', '备份/快照'],
  ['extras', '棱·坐标·记忆·暗账·历法'],
  ['io', '导入导出'],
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
  const header = el('div', { class: 'slp-header' });
  const tabsBar = el('div', { class: 'slp-tabs' });
  const content = el('div', { class: 'slp-content' });
  const status = el('div', { class: 'slp-status slp-muted' });
  shell.append(header, tabsBar, content, status);

  function render() {
    clear(header);
    clear(tabsBar);
    clear(content);
    const scope = plugin.getScope();
    const data = plugin.store.read();
    const cap = plugin.host.getGenerateCapability();
    header.append(
      el('h2', { class: 'slp-title', text: `故事线规划 v${plugin.version ?? '1.0'}` }),
      el('span', { class: 'slp-badge', text: cap === 'none' ? 'LLM：手动草稿模式' : `LLM：${cap === 'quiet-prompt' ? '宿主模型可用' : 'generateRaw可用'}` }),
      el('span', { class: 'slp-badge', text: data.optimizeMode ? '优化模式：开' : '优化模式：关' }),
      el('span', { class: 'slp-badge', text: scope.isEmpty ? '未开世界书' : `已开 ${scope.storylines.length} 本` }),
    );
    for (const [id, label] of TABS) {
      const b = el('button', { class: `slp-tab${ui.state.tab === id ? ' slp-tab-active' : ''}`, text: label });
      b.addEventListener('click', () => { ui.state.tab = id; render(); });
      tabsBar.append(b);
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
