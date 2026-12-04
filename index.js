// 故事线规划（storyline-planner）v0.1 入口：只做组装，不做业务。
// 业务全部在 src/ 里，入口只做三件事：建 host 适配层、建存储门面、
// 把各域拼成一个 plugin 对象并挂到宿主事件上。
// 原插件 9895 行 index.js 的教训：入口绝不写设置页、绝不写业务逻辑、绝不直接调 getContext()。

import { createHostAdapter } from './src/host.js';
import { createStore } from './src/store.js';
import { resolveScope, filterByScope, buildInjectionText } from './src/scope.js';
import { createPoint } from './src/point.js';
import { createLine } from './src/lines.js';
import { createOutline } from './src/outline.js';
import { createCrossover, checkSharedOutcomeConsistency } from './src/crossover.js';
import { buildSpaceContext, createCard } from './src/space.js';
import { detectTemplate, buildDirectionEntry } from './src/optimize.js';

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
    version: '0.1.0',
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
    // 宿主事件接线：v0.1 只在切聊天时重算作用域，不做自动生成、不做补偿恢复。
    onChatChanged() { return getScope(); },
    destroy() { /* v0.1 无常驻监听器，无需清理 */ },
  };
  return plugin;
}

// SillyTavern 宿主加载时自动初始化：宿主环境才有 jQuery / SillyTavern 全局量，
// node --test 里没有，自动跳过，不影响测试。
if (typeof globalThis !== 'undefined' && typeof globalThis.jQuery === 'function') {
  globalThis.jQuery(() => {
    const plugin = createPlugin({ contextGetter: () => globalThis.SillyTavern?.getContext?.() ?? null });
    globalThis.storylinePlanner = plugin;
    plugin.onChatChanged();
  });
}

export default createPlugin;
