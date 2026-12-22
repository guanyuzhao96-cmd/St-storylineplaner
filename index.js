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
    version: '1.0.7',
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
// v1.0.1 只认 jQuery 是真 bug；v1.0.2 又暴露了四个（2026-12-04 真机反馈：
// 设置抽屉里的入口出现了，但点开没反应）：
//  (1) settings.html 的按钮用内联 onclick，宿主载入设置抽屉时可能剥掉/不执行；
//  (2) JS 注入的设置栏完全没有自己的折叠处理，点标题展开全靠宿主抽屉处理器——
//      宿主只在抽屉初次加载时绑定，后注入的栏点标题没反应，里面的按钮根本点不到；
//  (3) init 里 `if (fab 已存在) return` 会跳过后面的 registerSettingsSection；
//  (4) openPanel 在 #slp-root 不存在时静默返回，mountPanel 抛错时也没有任何可见反馈。
// v1.0.3 的修法：初始化不依赖 jQuery；浮动按钮/设置栏/面板打开全部做成幂等的
// ensure/open 函数（没有提前 return）；设置栏的折叠和按钮点击走 document 级委托
// （只装一次，同时覆盖 JS 注入的栏和 settings.html 载入的栏）；openPanel 会现场
// 重建 #slp-root，挂载失败时在容器里显示错误文字。挂载失败一律写 console.error，
// 不再静默吞掉。node --test 里没有 document，自动跳过，不影响测试。
// v1.0.3 仍没修好真机（2026-12-07 同样反馈“点开没反应”）：jsdom 测试里没有宿主
// 自己的折叠处理器，所以只测了插件那份折叠；真机上宿主也有一个全局折叠委托，
// 两份折叠在同一次点击里各跑一次、互相抵消，栏永远打不开。
// v1.0.4 的修法：插件不再碰折叠，只留按钮的 document 级委托；折叠永远交给宿主。
// 回归测试 test/real-st-drawer.test.js 因此必须带上宿主的折叠处理器（真 jQuery +
// script.js 原文的 slideToggle 委托）一起跑，否则测不到这个 bug。
// v1.0.5 的修法：按钮再加一道直绑监听。document 级委托是后备，但它依赖事件一路
// 冒泡到 document；宿主注入的脚本或其他扩展一旦在祖先上 stopPropagation，委托就
// 收不到。直绑监听在目标阶段就触发，不受祖先拦截影响；openPanel 是幂等的，直绑
// 和委托同时触发也只会打开一次。真机上 1.0.4 的按钮点了没反应、模拟里却好的，
// 直绑就是针对这一类“委托到不了”的情况加的保险，同时版本号升到 1.0.5 让宿主
// 的更新检查能发现新代码（只改注释不升版，手机上可能一直跑旧模块）。

// 打开面板（浮动按钮和设置页入口共用）：显示容器，首次打开时挂载面板。
// #slp-root 不存在就现场创建；mountPanel 抛错时在容器里显示错误，不静默。
function openPanelFor(plugin) {
  return () => {
    const doc = globalThis.document;
    if (!doc?.body) return false;
    let root = doc.getElementById('slp-root');
    if (!root) {
      root = doc.createElement('div');
      root.id = 'slp-root';
      root.style.display = 'none';
      doc.body.appendChild(root);
    }
    root.style.display = 'block';
    if (!root.dataset.mounted) {
      try {
        plugin.mountPanel(root);
        root.dataset.mounted = '1';
      } catch (e) {
        console.error('[storyline-planner] 挂载面板失败', e);
        const p = doc.createElement('p');
        p.className = 'slp-warn';
        p.textContent = `面板挂载失败：${e?.message ?? e}（数据未改动，刷新页面或更新扩展后重试）`;
        root.append(p);
        return false;
      }
    }
    return true;
  };
}

// 幂等挂载浮动按钮 + 面板容器：已存在就直接返回 true，绝不提前 return 出 init。
function ensureFloatingButton(plugin, openPanel) {
  try {
    const doc = globalThis.document;
    if (!doc?.body) return false;
    let root = doc.getElementById('slp-root');
    if (!root) {
      root = doc.createElement('div');
      root.id = 'slp-root';
      root.style.display = 'none';
      doc.body.appendChild(root);
    }
    if (doc.getElementById('slp-fab')) return true;
    const btn = doc.createElement('button');
    btn.id = 'slp-fab';
    btn.className = 'slp-fab';
    btn.textContent = '线';
    btn.title = '故事线规划';
    btn.addEventListener('click', () => {
      const r = doc.getElementById('slp-root');
      if (!r || r.style.display === 'none') openPanel();
      else r.style.display = 'none';
    });
    doc.body.appendChild(btn);
    return true;
  } catch (e) {
    console.error('[storyline-planner] 挂载浮动按钮失败', e);
    return false;
  }
}

// 给“打开故事线面板”按钮直绑点击监听（v1.0.5）。
// document 级委托是后备，但它依赖事件一路冒泡到 document；
// 宿主注入的脚本或其他扩展一旦在祖先上 stopPropagation，委托就收不到。
// 直绑监听在目标阶段就触发，不受祖先拦截影响。openPanel 是幂等的，
// 直绑和委托同时触发也只会打开一次，不会重复挂载。
function bindOpenButton(btn, openPanel) {
  if (!btn || btn.dataset.slpBound === '1' || typeof openPanel !== 'function') return false;
  btn.dataset.slpBound = '1';
  btn.addEventListener('click', () => {
    try { openPanel(); } catch (e) { console.error('[storyline-planner] 打开面板失败', e); }
  });
  return true;
}

// 扫一遍抽屉里所有打开面板按钮，直绑还没绑过的——覆盖宿主载入 settings.html
// 的那份栏（它不是插件建的，建的时候没机会直绑）。
function bindAllOpenButtons(openPanel) {
  try {
    const doc = globalThis.document;
    if (!doc?.querySelectorAll) return;
    doc.querySelectorAll('.slp-settings-open-btn').forEach((b) => bindOpenButton(b, openPanel));
  } catch (e) {
    console.error('[storyline-planner] 直绑打开按钮失败', e);
  }
}

// 在酒馆的扩展设置抽屉（#extensions_settings）里注册一个入口。
// settings.html 是另一条并行入口，两边都用 .slp-settings-section 标记去重，只留一个。
// 按钮不用内联 onclick（宿主载入 settings.html 时可能不执行）；
// 点击主走直绑监听（建按钮时就绑，见 bindOpenButton），document 级委托是后备，
// 两条都触发时 openPanel 幂等，只打开一次。
// 栏的折叠不要自己管：宿主对全站所有 .inline-drawer 都有一个 document 级委托
// （script.js 的 $(document).on('click', '.inline-drawer-toggle', …) + slideToggle），
// 任何后来加进来的栏它都会管。v1.0.3 自己又写了一份折叠处理，两份折叠在同一次
// 点击里各执行一次、互相抵消，栏看起来就是“点开没反应”（2026-12-07 真机复现：
// 带宿主处理器的模拟里点一次、点两次内容都保持隐藏，而只跑插件自己的那份时是好的）。
// 所以这里只注册栏，不绑折叠；折叠永远交给宿主。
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
    btn.className = 'menu_button slp-settings-open-btn';
    btn.value = '打开故事线面板';
    bindOpenButton(btn, openPanel);
    content.appendChild(btn);
    container.appendChild(section);
    return true;
  } catch (e) {
    console.error('[storyline-planner] 注册设置入口失败', e);
    return false;
  }
}

// document 级委托（只装一次）：只处理“打开故事线面板”按钮，是直绑的后备。
// 同时覆盖两条来源的栏——JS 注入的，和 ST 载入 settings.html 的。
// 按钮不用内联 onclick，宿主怎么载入 settings.html 都不影响。
// 注意：这里故意不处理栏的折叠。折叠是宿主的全局委托在管（见上面），
// 插件再写一份折叠就是 v1.0.3 的 bug：同一次点击被折叠两次，互相抵消。
function installSettingsDelegation(openPanel) {
  if (installSettingsDelegation.installed) return;
  installSettingsDelegation.installed = true;
  const doc = globalThis.document;
  if (!doc?.addEventListener) return;
  doc.addEventListener('click', (ev) => {
    const target = ev?.target;
    if (!target || typeof target.closest !== 'function') return;
    if (target.closest('.slp-settings-open-btn')) {
      try { openPanel(); } catch (e) { console.error('[storyline-planner] 打开面板失败', e); }
    }
    // 栏的折叠不在这里处理：宿主的全局委托（$(document).on('click',
    // '.inline-drawer-toggle', …) + slideToggle）会管所有 .inline-drawer，
    // 插件再折叠一次就会互相抵消（v1.0.3 的真机 bug，见上面注释）。
  });
}

function initStorylinePlanner() {
  if (globalThis.__slpInitialized) return;
  let plugin;
  try {
    plugin = createPlugin({ contextGetter: () => globalThis.SillyTavern?.getContext?.() ?? null });
  } catch (e) {
    console.error('[storyline-planner] 创建插件失败', e);
    return; // guard 不置位，延迟重试还能再试一次
  }
  globalThis.__slpInitialized = true;
  globalThis.storylinePlanner = plugin;
  try { plugin.onChatChanged(); } catch (e) { console.error('[storyline-planner] 读取作用域失败', e); }
  const openPanel = openPanelFor(plugin);
  globalThis.storylinePlanner.openPanel = openPanel;
  installSettingsDelegation(openPanel);
  ensureFloatingButton(plugin, openPanel);
  registerSettingsSection(openPanel);
  bindAllOpenButtons(openPanel); // 宿主已载入 settings.html 的那份栏也直绑上
}

// 延迟重试：body / 设置抽屉可能是后出现的。全部是幂等操作，已挂载的直接返回。
// 注意不直接调 initStorylinePlanner——guard 会把它挡掉，重试就没意义了。
function retryMount() {
  try {
    const plugin = globalThis.storylinePlanner;
    if (!plugin?.openPanel) return;
    ensureFloatingButton(plugin, plugin.openPanel);
    registerSettingsSection(plugin.openPanel);
    bindAllOpenButtons(plugin.openPanel); // 后出现的 settings.html 栏也直绑上
  } catch (e) {
    console.error('[storyline-planner] 重试挂载失败', e);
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
  setTimeout(retryMount, 1500);
  setTimeout(retryMount, 5000);
}

export default createPlugin;
