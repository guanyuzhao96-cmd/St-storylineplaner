// 真机折叠回归测试（v1.0.4）。
// 背景：v1.0.3 在 jsdom 裸环境里全过，真机上“故事线规划”栏还是点开没反应。
// 原因：jsdom 测试里没有宿主自己的折叠处理器；真机上 SillyTavern 对全站所有
// .inline-drawer 都有一个 document 级委托（public/script.js，
// $(document).on('click', '.inline-drawer-toggle', …) + slideToggle），
// v1.0.3 插件自己又写了一份折叠，两份在同一次点击里各跑一次、互相抵消，
// 栏永远打不开（复现：点一次、点两次内容都保持隐藏）。
// v1.0.4 的修法：插件不再碰折叠，只留“打开故事线面板”按钮的委托。
// 所以这个测试必须带上宿主的处理器一起跑：真 jQuery + script.js 原文的委托
// + 宿主的 .inline-drawer-content{display:none} 样式，否则测不到这个 bug。
//
// 依赖：jsdom 和 jquery 都只用于测试，装在 /tmp/slp-dom-test
// （`npm install --no-save jsdom jquery`）；/tmp 是临时的，虚拟机重启后
// 被清空要重装，找不到时会直接报错而不是静默跳过。

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const PLUGIN = new URL('../index.js', import.meta.url);
const SETTINGS_HTML = readFileSync(new URL('../settings.html', import.meta.url), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadJsdom() {
  try {
    return (await import('jsdom')).JSDOM;
  } catch {
    try {
      const mod = await import(pathToFileURL('/tmp/slp-dom-test/node_modules/jsdom/lib/api.js').href);
      return mod.JSDOM;
    } catch {
      throw new Error('找不到 jsdom：请先在 /tmp/slp-dom-test 里执行 npm install --no-save jsdom jquery（只用于测试，不进生产依赖）');
    }
  }
}

function loadJQuery(window) {
  try {
    const { jQueryFactory } = require('/tmp/slp-dom-test/node_modules/jquery/dist/jquery.factory.js');
    return jQueryFactory(window);
  } catch {
    throw new Error('找不到 jquery：请先在 /tmp/slp-dom-test 里执行 npm install --no-save jsdom jquery（只用于测试，不进生产依赖）');
  }
}

// 宿主的 .inline-drawer-content 默认隐藏（样式表），slideToggle 靠它判断显隐。
const BASE_HTML = `<!doctype html><html><head><style>
.inline-drawer-content { display: none; }
</style></head><body>
<div id="extensions_settings"></div>
<div id="chat"></div>
</body></html>`;

// 建一个带真宿主折叠处理器的模拟 ST 页面，加载插件。
async function boot(JSDOM) {
  const dom = new JSDOM(BASE_HTML, { url: 'https://e.chr1.com/', pretendToBeVisual: true });
  const { window } = dom;
  for (const [k, v] of Object.entries({
    window, document: window.document,
    HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node,
    Event: window.Event, MouseEvent: window.MouseEvent,
    confirm: () => true,
  })) {
    try { globalThis[k] = v; } catch { /* Node 内置只读全局，跳过 */ }
  }
  // 真 jQuery，先于插件注册——和 ST 启动顺序一致（script.js 先跑，扩展后激活）。
  const $ = loadJQuery(window);
  globalThis.jQuery = $;
  globalThis.$ = $;
  // 宿主原文的折叠委托（SillyTavern release，public/script.js 约 12193 行），
  // 只去掉末尾的 autoSetHeight 一段（那段要 ST 的 resetScrollHeight 辅助函数，
  // 与显隐无关）。slideToggle 是原样保留的关键行为。
  $(document).on('click', '.inline-drawer-toggle', async function (e) {
    if ($(e.target).hasClass('text_pole')) return;
    const drawer = $(this).closest('.inline-drawer');
    const icon = drawer.find('>.inline-drawer-header .inline-drawer-icon');
    const drawerContent = drawer.find('>.inline-drawer-content');
    icon.toggleClass('down up');
    icon.toggleClass('fa-circle-chevron-down fa-circle-chevron-up');
    drawer.trigger('inline-drawer-toggle');
    drawerContent.stop().slideToggle();
  });

  await import(`${PLUGIN.href}?real-st-drawer=${Date.now()}-${Math.random()}`);
  await sleep(100);
  if (!document.getElementById('slp-fab') && document.readyState === 'loading') {
    document.dispatchEvent(new window.Event('DOMContentLoaded', { bubbles: true }));
    await sleep(100);
  }
  return {
    dom, window,
    cleanup() {
      dom.window.close();
      for (const k of ['window', 'document', 'HTMLElement', 'Element', 'Node', 'Event', 'MouseEvent', 'confirm', 'jQuery', '$', 'SillyTavern', '__slpInitialized', 'storylinePlanner']) delete globalThis[k];
    },
  };
}

const isVisible = (el, window) => window.getComputedStyle(el).display !== 'none';

test('a. 带宿主折叠处理器：点标题展开，再点收起（v1.0.3 的真机 bug）', async (t) => {
  const { JSDOM } = { JSDOM: await loadJsdom() };
  const h = await boot(JSDOM);
  t.after(() => h.cleanup());
  const section = document.querySelector('.slp-settings-section');
  assert.ok(section, '设置栏应存在');
  const toggle = section.querySelector('.inline-drawer-toggle');
  const content = section.querySelector('.inline-drawer-content');
  const icon = section.querySelector('.inline-drawer-icon');
  assert.equal(isVisible(content, h.window), false, '初始应收起');
  toggle.click();
  await sleep(900); // slideToggle 默认 400ms 动画
  assert.equal(isVisible(content, h.window), true, '点一次标题应展开（v1.0.3 在这里失败：仍隐藏）');
  assert.ok(icon.classList.contains('up'), '展开后图标应朝上');
  toggle.click();
  await sleep(900);
  assert.equal(isVisible(content, h.window), false, '再点一次应收起');
});

test('b. 点标题里的 <b> 文字（事件目标是子元素）同样能展开', async (t) => {
  const { JSDOM } = { JSDOM: await loadJsdom() };
  const h = await boot(JSDOM);
  t.after(() => h.cleanup());
  const section = document.querySelector('.slp-settings-section');
  section.querySelector('.inline-drawer-toggle b').click();
  await sleep(900);
  assert.equal(isVisible(section.querySelector('.inline-drawer-content'), h.window), true);
});

test('c. 展开后点“打开故事线面板”：面板打开，8 个页签都在', async (t) => {
  const { JSDOM } = { JSDOM: await loadJsdom() };
  const h = await boot(JSDOM);
  t.after(() => h.cleanup());
  const section = document.querySelector('.slp-settings-section');
  section.querySelector('.inline-drawer-toggle').click();
  await sleep(900);
  assert.equal(isVisible(section.querySelector('.inline-drawer-content'), h.window), true, '须先能展开，否则按钮点不到');
  section.querySelector('.slp-settings-open-btn').click();
  const root = document.getElementById('slp-root');
  assert.equal(root.style.display, 'block', '点按钮应打开面板');
  assert.equal(root.dataset.mounted, '1');
  assert.deepEqual(
    [...root.querySelectorAll('.slp-tab')].map((b) => b.dataset.label),
    ['点线面', '交叉', '间', '优化', '方向', '备份/快照', '棱·坐标·记忆·暗账·历法', '导入导出'],
  );
});

test('d. 宿主载入 settings.html 的栏：同样由宿主委托折叠，能展开', async (t) => {
  const { JSDOM } = { JSDOM: await loadJsdom() };
  const h = await boot(JSDOM);
  t.after(() => h.cleanup());
  document.getElementById('extensions_settings').innerHTML = SETTINGS_HTML;
  const section = document.querySelector('.slp-settings-section');
  assert.ok(section, 'settings.html 载入后应出现设置栏');
  section.querySelector('.inline-drawer-toggle').click();
  await sleep(900);
  assert.equal(isVisible(section.querySelector('.inline-drawer-content'), h.window), true);
  section.querySelector('.slp-settings-open-btn').click();
  assert.equal(document.getElementById('slp-root').style.display, 'block');
});

test('e. 祖先在冒泡阶段拦截时：按钮的直绑监听仍能打开面板（v1.0.5）', async (t) => {
  const { JSDOM } = { JSDOM: await loadJsdom() };
  const h = await boot(JSDOM);
  t.after(() => h.cleanup());
  const section = document.querySelector('.slp-settings-section');
  assert.ok(section, '设置栏应存在');
  const btn = section.querySelector('.slp-settings-open-btn');
  assert.equal(btn.dataset.slpBound, '1', '按钮建好时就应已直绑');
  // 模拟宿主注入脚本或其他扩展在祖先上 stopPropagation：事件到不了 document，
  // 委托和宿主的折叠都收不到；但直绑监听在目标阶段先触发，不受影响。
  section.addEventListener('click', (ev) => ev.stopPropagation());
  btn.click();
  const root = document.getElementById('slp-root');
  assert.equal(root.style.display, 'block', '直绑应打开面板（v1.0.4 在这里失败：委托被拦就没反应）');
  assert.equal(root.dataset.mounted, '1');
  assert.equal(root.querySelectorAll('.slp-panel').length, 1, '直绑和委托同时触发也不应重复挂载');
});
