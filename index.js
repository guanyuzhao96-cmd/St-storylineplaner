// 故事线规划（storyline-planner）v1.0 入口：只做组装，不做业务。
// 业务全部在 src/ 里，面板在 src/ui/ 里；入口只做三件事：建 host 适配层、
// 建存储门面、把各域拼成一个 plugin 对象并挂到宿主事件上。
// 原插件 9895 行 index.js 的教训：入口绝不写设置页、绝不写业务逻辑、绝不直接调 getContext()。

import { createHostAdapter } from './src/host.js';
import { createStore } from './src/store.js';
import { resolveScope, filterByScope, buildInjectionText } from './src/scope.js';
import { createPoint } from './src/point.js';
import { createLine } from './src/lines.js';
import { createOutline } from './src/outline.js';
import { createCrossover, checkSharedOutcomeConsistency } from './src/crossover.js';
import { buildSpaceContext, createCard, generateCardWithLLM, generateDirectionWithLLM } from './src/space.js';
import { detectTemplate, buildDirectionEntry, buildDirectionEntryFallback, buildDirectionDraft, resolveDirectionEntryMode, applyOptimizeEdit } from './src/optimize.js';
import { generateLineDrafts, generatePointDrafts } from './src/autogen.js';
import { detectCrossoverCandidates, toDetectEntries } from './src/detect.js';
import { createBackup, addBackup, restoreBackup } from './src/backup.js';
import { takeSnapshot, restoreSnapshot } from './src/snapshot.js';
import { exportWorldBook, importWorldBook } from './src/io.js';
import { mountPanel } from './src/ui/panel.js';

export function createPlugin({ contextGetter = null } = {}) {
  const host = createHostAdapter({ contextGetter });
  const store = createStore(host);

  const getScope = () => resolveScope(host.getOpenWorldBooks(), store.read().bindings);
  const scopedData = () => {
    const scope = getScope();
    const data = store.read();
    const all = Object.entries(data.byWorldBook).flatMap(([worldBookId, v]) =>
      ['points', 'lines', 'outlines', 'crossovers'].flatMap((k) =>
        (v[k] ?? []).map((it) => ({ ...it, worldBookId }))));
    return {
      scope,
      points: filterByScope(all.filter((i) => i.title && i.date !== undefined), scope),
      lines: filterByScope(all.filter((i) => i.name && i.stage), scope),
      outlines: filterByScope(all.filter((i) => i.nodes), scope),
      crossovers: filterByScope(all.filter((i) => i.shared), scope),
    };
  };

  const plugin = {
    version: '1.0.2',
    host, store,
    getScope, scopedData,
    // 只注入当前作用域的资料；一本都没开时返回空字符串。
    buildInjection() {
      const { points, lines, outlines, crossovers } = scopedData();
      return buildInjectionText({ points, lines, outlines, crossovers });
    },
    // 间：只读当前作用域。
    spaceContext() {
      const { scope, points, lines, outlines, crossovers } = scopedData();
      return buildSpaceContext(scope, { points, lines, outlines, crossovers });
    },
    // 优化模式开关：关着只读；开着才允许改角色资料与方向条目（调用方在 UI 层拦截）。
    get optimizeMode() { return store.read().optimizeMode === true; },
    setOptimizeMode(on) { return store.applyLocal((d) => ({ ...d, optimizeMode: on === true })); },
    // 纯函数域的薄封装：创建前校验，失败返回 { ok:false, errors }，不抛错。
    createPoint, createLine, createOutline, createCrossover,
    checkSharedOutcomeConsistency, createCard, detectTemplate, buildDirectionEntry,
    buildDirectionEntryFallback, resolveDirectionEntryMode, buildDirectionDraft, applyOptimizeEdit,
    createBackup, restoreBackup,
    // LLM 生成（宿主已配好的模型；不可用时返回 manual-draft，不假装已生成）。
    generateText(prompt, opts) { return host.generate(prompt, opts); },
    generateCard(kind, worldBookId, userAsk) {
      const { points, lines, outlines, crossovers } = scopedData();
      return generateCardWithLLM(host, { points, lines, outlines, crossovers }, kind, worldBookId, userAsk);
    },
    generateDirection(storylineName) {
      const { points, lines, outlines, crossovers } = scopedData();
      return generateDirectionWithLLM(host, { points, lines, outlines, crossovers }, storylineName);
    },
    // 自动生成线清单：只出草稿（needsConfirm），确认写入由调用方经 saveConfirmed 执行。
    async autoGenerateLines(worldBookId) {
      const scope = getScope();
      const storyline = scope.storylines.find((s) => s.worldBookId === worldBookId);
      const entries = await host.loadWorldBookEntries(worldBookId);
      const r = generateLineDrafts(entries, {
        worldBookId, storylineId: storyline?.storylineId,
        manualMapping: store.read().mappings,
      });
      if (!r.ok) return r;
      return {
        ok: true,
        value: {
          ...r.value,
          pointDrafts: generatePointDrafts(r.value.drafts, { worldBookId, storylineId: storyline?.storylineId }),
        },
      };
    },
    async confirmLineDrafts(worldBookId, lineDrafts, pointDrafts = []) {
      const lines = lineDrafts.map(({ status, kind, ...rest }) => rest);
      const points = pointDrafts.map(({ status, needsDate, lineId, ...rest }) => rest);
      return store.saveConfirmed((data) => {
        const b = data.byWorldBook[worldBookId] ?? { points: [], lines: [], outlines: [], crossovers: [] };
        const names = new Set(b.lines.map((l) => l.name));
        b.lines = [...b.lines, ...lines.filter((l) => !names.has(l.name))];
        b.points = [...b.points, ...points];
        data.byWorldBook[worldBookId] = b;
        return data;
      });
    },
    // 交叉候选自动检测：扫已开世界书，只列候选，不建事件。
    async detectCrossovers() {
      const scope = getScope();
      const data = store.read();
      const books = [];
      for (const s of scope.storylines) {
        const entries = await host.loadWorldBookEntries(s.worldBookId);
        books.push({
          worldBookId: s.worldBookId, storylineId: s.storylineId,
          entries: toDetectEntries(entries),
          points: (data.byWorldBook[s.worldBookId]?.points ?? []).map((p) => ({ date: p.date, title: p.title })),
        });
      }
      return detectCrossoverCandidates(books);
    },
    // 方向条目：写回 + 读取回退检测（见 host.ensureDirectionEntry）。
    ensureDirectionEntry(worldBookId, storylineId, direction) {
      return host.ensureDirectionEntry(worldBookId, storylineId, direction);
    },
    // 备份：写回世界书前先备份原条目（调用方在写回前调这个）。
    backupEntry(entry, meta) {
      const r = createBackup(entry, meta);
      if (!r.ok) return r;
      store.applyLocal((d) => { d.backups = addBackup(d.backups, r.value); return d; });
      return r;
    },
    // 快照（时间旅行）：拍 / 恢复（恢复走 saveConfirmed）。
    takeSnapshot(label) {
      const s = takeSnapshot(store.read(), label);
      if (!s.ok) return s;
      store.applyLocal((d) => { d.snapshots = [...(d.snapshots ?? []), s.value]; return d; });
      return s;
    },
    async restoreSnapshot(id) {
      const r = restoreSnapshot(store.read().snapshots ?? [], id);
      if (!r.ok) return r;
      const saved = await store.saveConfirmed(() => r.value.data);
      return { ...r, saveState: saved.state };
    },
    // 导入导出（按世界书）。
    exportBook(worldBookId) { return exportWorldBook(store.read(), worldBookId); },
    async importBook(json, worldBookId, opts) {
      const r = importWorldBook(json, store.read(), worldBookId, opts);
      if (!r.ok) return r;
      const saved = await store.saveConfirmed(() => r.value.data);
      return { ...r, saveState: saved.state };
    },
    // 面板挂载（浏览器环境）。
    mountPanel(root) { return mountPanel(root, plugin); },
    // 宿主事件接线：只在切聊天时重算作用域，不做自动生成、不做补偿恢复。
    onChatChanged() { return getScope(); },
    destroy() { /* 无常驻监听器，无需清理 */ },
  };
  return plugin;
}

// SillyTavern 宿主加载时自动初始化。
// 之前只认 jQuery（`typeof globalThis.jQuery === 'function'` 才初始化）是真 bug：
// 不同 ST 版本 / 托管端（例如 e.chr1.com 这类手机端）jQuery 可能不是全局量，
// 或者扩展脚本加载时 jQuery 还没就绪，结果插件根本不初始化，
// 浮动按钮不出现、window.storylinePlanner 也不存在，而且失败全程静默。
// 现在不依赖 jQuery：DOM 就绪就初始化，jQuery ready 和 1.5 秒延迟重试都走
// 同一个带 guard 的入口；挂载失败时往控制台写错误，不再静默吞掉。
// node --test 里没有 document，自动跳过，不影响测试。
// 面板以一个可收起的浮动按钮 + 面板容器挂在 body 上，点按钮展开/收起。
function initStorylinePlanner() {
  if (globalThis.__slpInitialized) return;
  globalThis.__slpInitialized = true;
  let plugin;
  try {
    plugin = createPlugin({ contextGetter: () => globalThis.SillyTavern?.getContext?.() ?? null });
  } catch (e) {
    console.error('[storyline-planner] 创建插件失败', e);
    return;
  }
  globalThis.storylinePlanner = plugin;
  try { plugin.onChatChanged(); } catch (e) { console.error('[storyline-planner] 读取作用域失败', e); }
  // 打开面板（浮动按钮和设置页入口共用）：显示容器，首次打开时挂载面板。
  const openPanel = () => {
    const doc = globalThis.document;
    const root = doc?.getElementById('slp-root');
    if (!root) return;
    root.style.display = 'block';
    if (!root.dataset.mounted) {
      plugin.mountPanel(root);
      root.dataset.mounted = '1';
    }
  };
  globalThis.storylinePlanner.openPanel = openPanel;
  try {
    const doc = globalThis.document;
    if (!doc?.body) return;
    if (doc.getElementById('slp-fab')) return;
    const root = doc.createElement('div');
    root.id = 'slp-root';
    root.style.display = 'none';
    doc.body.appendChild(root);
    const btn = doc.createElement('button');
    btn.id = 'slp-fab';
    btn.className = 'slp-fab';
    btn.textContent = '故事线';
    btn.addEventListener('click', () => {
      const show = root.style.display === 'none';
      root.style.display = show ? 'block' : 'none';
      if (show && !root.dataset.mounted) {
        plugin.mountPanel(root);
        root.dataset.mounted = '1';
      }
    });
    doc.body.appendChild(btn);
  } catch (e) {
    console.error('[storyline-planner] 挂载浮动按钮失败', e);
  }
  // 在酒馆的扩展设置抽屉里注册一个入口（2026-12-04 真机反馈：用户在设置抽屉的
  // 扩展列表里找不到“故事线规划”这一栏——因为之前只挂了浮动按钮，从没往设置抽屉
  // 里注册过。抽屉容器是 #extensions_settings；settings.html 是另一条并行入口，
  // 两边都用 .slp-settings-section 标记去重，只留一个）。
  registerSettingsSection(openPanel);
}

function registerSettingsSection(openPanel) {
  try {
    const doc = globalThis.document;
    const container = doc?.getElementById('extensions_settings');
    if (!container) return false;
    if (container.querySelector('.slp-settings-section')) return true;
    const section = doc.createElement('div');
    section.className = 'slp-settings-section inline-drawer';
    section.innerHTML = '<div class="inline-drawer-toggle inline-drawer-header"><b>故事线规划</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div><div class="inline-drawer-content"><p>点/线/面按世界书切分，交叉事件共享结果，优化模式可改角色资料。</p></div>';
    const content = section.querySelector('.inline-drawer-content');
    const btn = doc.createElement('input');
    btn.type = 'button';
    btn.className = 'menu_button';
    btn.value = '打开故事线面板';
    btn.addEventListener('click', () => { try { openPanel(); } catch (e) { console.error('[storyline-planner] 打开面板失败', e); } });
    content.appendChild(btn);
    container.appendChild(section);
    return true;
  } catch (e) {
    console.error('[storyline-planner] 注册设置入口失败', e);
    return false;
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initStorylinePlanner, { once: true });
  } else {
    initStorylinePlanner();
  }
  if (typeof globalThis.jQuery === 'function') {
    try { globalThis.jQuery(initStorylinePlanner); } catch { /* 忽略，上面已初始化 */ }
  }
  setTimeout(initStorylinePlanner, 1500);
  // 设置抽屉是后加载的：初始化时容器可能还没出现，2 秒 / 5 秒后再试一次注册
  //（registerSettingsSection 自带去重，已注册过就直接返回）。
  setTimeout(() => {
    try { globalThis.storylinePlanner && registerSettingsSection(globalThis.storylinePlanner.openPanel); } catch { /* 忽略 */ }
  }, 2000);
  setTimeout(() => {
    try { globalThis.storylinePlanner && registerSettingsSection(globalThis.storylinePlanner.openPanel); } catch { /* 忽略 */ }
  }, 5000);
}

export default createPlugin;
