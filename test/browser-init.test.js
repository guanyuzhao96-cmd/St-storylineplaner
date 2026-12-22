// 浏览器初始化 / 点击流程测试（v1.0.3）。
// 背景：v1.0.2 真机反馈“设置抽屉里的入口有了，但点开没反应”。
// 这里用 jsdom 模拟一个 SillyTavern 页面（带 #extensions_settings 的 body，
// 无 jQuery 的手机托管端变体 + 有 jQuery 的变体），把 index.js 当 ES 模块
// 真实加载执行，再用真实的 DOM click 事件点每一条入口。
//
// jsdom 只用于测试，不进生产代码、不进 package.json、不打包进插件。
// jsdom 的位置：先试项目内解析（`import('jsdom')`），找不到就用
// /tmp/slp-dom-test/node_modules（`npm install --no-save jsdom` 装在那里）。
// 如果两处都没有，测试会直接报错并告诉你怎么装，而不是静默跳过。
//
// 注意：每个用例都用全新的 jsdom + 带 ?v= 随机查询的 index.js 导入，
// 因为模块顶层代码只执行一次，且 init 有 __slpInitialized 守卫；
// 用例之间必须清掉 globalThis 上的 window/document/__slpInitialized/storylinePlanner。

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const PLUGIN = new URL('../index.js', import.meta.url);
const SETTINGS_HTML = readFileSync(new URL('../settings.html', import.meta.url), 'utf8');
const STYLE_CSS = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadJsdom() {
  try {
    return (await import('jsdom')).JSDOM;
  } catch {
    try {
      const mod = await import(pathToFileURL('/tmp/slp-dom-test/node_modules/jsdom/lib/api.js').href);
      return mod.JSDOM;
    } catch {
      throw new Error('找不到 jsdom：请先在 /tmp/slp-dom-test 里执行 npm install --no-save jsdom（只用于测试，不进生产依赖）');
    }
  }
}

const BASE_HTML = `<!doctype html><html><head></head><body>
<div id="extensions_settings"></div>
<div id="chat"></div>
</body></html>`;

const TABS = ['点线面', '交叉', '间', '优化', '方向', '备份/快照', '棱·坐标·记忆·暗账·历法', '导入导出'];

// 建一个模拟 ST 页面，加载 index.js，返回操作用的句柄。
// opts.jQuery=true 时装一个“立即执行回调”的 mock jQuery（模拟 $(fn) 就绪回调）。
// opts.context 时把 mock 宿主 context 挂到 globalThis.SillyTavern.getContext。
async function boot(JSDOM, opts = {}) {
  const dom = new JSDOM(BASE_HTML, { url: 'https://e.chr1.com/' });
  const { window } = dom;
  for (const [k, v] of Object.entries({
    window, document: window.document,
    HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node,
    Event: window.Event, MouseEvent: window.MouseEvent,
    confirm: () => true,
  })) {
    try { globalThis[k] = v; } catch { /* Node 内置只读全局，跳过 */ }
  }
  if (opts.jQuery) globalThis.jQuery = (fn) => { if (typeof fn === 'function') fn(); };
  if (opts.context !== undefined) {
    globalThis.SillyTavern = { getContext: () => opts.context };
  }
  // 每次都用不同的查询串导入，避免 Node ESM 缓存导致顶层初始化代码只跑一次。
  await import(`${PLUGIN.href}?browser-init=${Date.now()}-${Math.random()}`);
  // jsdom 导入时 readyState 可能是 loading（走 DOMContentLoaded 监听）或
  // interactive（直接初始化）；两种都等一等，必要时手动派发。
  await sleep(50);
  if (!document.getElementById('slp-fab') && document.readyState === 'loading') {
    document.dispatchEvent(new window.Event('DOMContentLoaded', { bubbles: true }));
    await sleep(50);
  }
  return {
    dom, window,
    cleanup() {
      dom.window.close();
      for (const k of ['window', 'document', 'HTMLElement', 'Element', 'Node', 'Event', 'MouseEvent', 'confirm', 'jQuery', 'SillyTavern', '__slpInitialized', 'storylinePlanner']) delete globalThis[k];
    },
  };
}

test('a. 无 jQuery 加载后：浮动按钮存在且有紫色样式类，设置栏已注册', async (t) => {
  const { JSDOM } = { JSDOM: await loadJsdom() };
  const h = await boot(JSDOM);
  t.after(() => h.cleanup());
  const fab = document.getElementById('slp-fab');
  assert.ok(fab, '应有 #slp-fab');
  assert.equal(fab.className, 'slp-fab');
  assert.equal(fab.textContent, '线');
  assert.match(STYLE_CSS, /\.slp-fab\s*\{[^}]*background:\s*#1f1f22/, '浮动按钮样式应有深色底色（深色主题下可见）');
  assert.ok(document.querySelector('.slp-settings-section'), '设置抽屉里应有 .slp-settings-section');
  assert.ok(globalThis.storylinePlanner, '应挂上 window.storylinePlanner');
  assert.equal(typeof globalThis.storylinePlanner.openPanel, 'function');
});

test('b. 真实点击浮动按钮：面板打开，8 个页签都在；再点一次收起', async (t) => {
  const { JSDOM } = { JSDOM: await loadJsdom() };
  const h = await boot(JSDOM);
  t.after(() => h.cleanup());
  const fab = document.getElementById('slp-fab');
  const root = document.getElementById('slp-root');
  assert.equal(root.style.display, 'none');
  fab.click(); // 真实 DOM click 事件，不是直接调函数
  assert.equal(root.style.display, 'block');
  assert.equal(root.dataset.mounted, '1');
  const labels = [...root.querySelectorAll('.slp-tab')].map((b) => b.dataset.label);
  assert.deepEqual(labels, TABS);
  assert.ok(root.querySelector('.slp-panel'), '面板壳应已挂载');
  fab.click();
  assert.equal(root.style.display, 'none', '再点一次应收起');
});

test('c. 设置栏：点“打开故事线面板”能打开面板；折叠由宿主负责，插件不自己折叠', async (t) => {
  const { JSDOM } = { JSDOM: await loadJsdom() };
  const h = await boot(JSDOM);
  t.after(() => h.cleanup());
  const section = document.querySelector('.slp-settings-section');
  assert.ok(section, '设置栏应存在');
  const toggle = section.querySelector('.inline-drawer-toggle');
  const content = section.querySelector('.inline-drawer-content');
  // v1.0.4：插件不再自己处理折叠（真机上会和宿主的 slideToggle 互相抵消，
  // 见 test/real-st-drawer.test.js）。没有宿主处理器的裸环境里点标题
  // 不应再改 display；折叠的真实覆盖在 real-st-drawer.test.js 里。
  toggle.click();
  assert.equal(content.style.display, '', '插件不应再自己切换折叠的 inline display');
  assert.ok(!section.classList.contains('slp-open'), '插件不应再自己加 slp-open');
  const btn = section.querySelector('.slp-settings-open-btn');
  assert.ok(btn, '应有打开面板按钮');
  assert.equal(btn.value, '打开故事线面板');
  btn.click();
  const root = document.getElementById('slp-root');
  assert.equal(root.style.display, 'block', '点按钮应打开面板');
  assert.equal(root.dataset.mounted, '1');
});

test('d. 模拟 ST 载入 settings.html：内联 HTML 塞进抽屉后，点里面按钮能打开面板', async (t) => {
  const { JSDOM } = { JSDOM: await loadJsdom() };
  const h = await boot(JSDOM);
  t.after(() => h.cleanup());
  assert.ok(!SETTINGS_HTML.includes('onclick='), 'settings.html 不应再依赖内联 onclick');
  // ST 把 settings.html 塞进抽屉（jsdom 默认不执行内联脚本/内联 onclick，
  // 正好模拟“宿主剥掉或不执行内联 onclick”的情况）。
  document.getElementById('extensions_settings').innerHTML = SETTINGS_HTML;
  const section = document.querySelector('.slp-settings-section');
  assert.ok(section, 'settings.html 载入后应出现设置栏');
  const btn = section.querySelector('.slp-settings-open-btn');
  assert.ok(btn, 'settings.html 里应有打开面板按钮');
  btn.click();
  const root = document.getElementById('slp-root');
  assert.equal(root.style.display, 'block', '点 settings.html 里的按钮应打开面板');
  assert.equal(root.dataset.mounted, '1');
  // v1.0.4：settings.html 的栏折叠同样由宿主负责，插件不自己折叠
  //（真实覆盖见 test/real-st-drawer.test.js）；裸环境里点标题不应改 display。
  const content = section.querySelector('.inline-drawer-content');
  section.querySelector('.inline-drawer-toggle').click();
  assert.equal(content.style.display, '', '插件不应再自己切换折叠');
});

test('e. 宿主 context 为 null（未开世界书）：点开面板不报错、不白屏，显示未开世界书', async (t) => {
  const { JSDOM } = { JSDOM: await loadJsdom() };
  const h = await boot(JSDOM);
  t.after(() => h.cleanup());
  const fab = document.getElementById('slp-fab');
  assert.doesNotThrow(() => fab.click());
  const root = document.getElementById('slp-root');
  assert.equal(root.style.display, 'block');
  assert.ok(root.querySelector('.slp-panel'), '面板应挂载，不白屏');
  assert.match(root.textContent, /未开世界书/, '应显示未开世界书');
  assert.match(root.textContent, /还没开任何世界书/, '点线面页应提示先开世界书');
});

test('f. 有 jQuery 的变体：同样能加载，浮动按钮点击能打开面板', async (t) => {
  const { JSDOM } = { JSDOM: await loadJsdom() };
  const h = await boot(JSDOM, { jQuery: true });
  t.after(() => h.cleanup());
  const fab = document.getElementById('slp-fab');
  assert.ok(fab);
  fab.click();
  assert.equal(document.getElementById('slp-root').style.display, 'block');
  assert.deepEqual(
    [...document.querySelectorAll('.slp-tab')].map((b) => b.dataset.label),
    TABS,
  );
});

test('g. 回归：#slp-fab 已存在时初始化不再提前 return，设置栏仍注册', async (t) => {
  const { JSDOM } = { JSDOM: await loadJsdom() };
  const dom = new JSDOM(`<!doctype html><html><head></head><body>
<div id="extensions_settings"></div>
<button id="slp-fab" class="slp-fab">故事线</button>
</body></html>`, { url: 'https://e.chr1.com/' });
  const { window } = dom;
  globalThis.window = window;
  globalThis.document = window.document;
  t.after(() => {
    dom.window.close();
    for (const k of ['window', 'document', '__slpInitialized', 'storylinePlanner']) delete globalThis[k];
  });
  await import(`${PLUGIN.href}?browser-init=${Date.now()}-${Math.random()}`);
  await sleep(50);
  if (document.readyState === 'loading') {
    document.dispatchEvent(new window.Event('DOMContentLoaded', { bubbles: true }));
    await sleep(50);
  }
  assert.ok(document.querySelector('.slp-settings-section'), '#slp-fab 已存在时设置栏仍应注册');
});

test('h. 回归：openPanel 在 #slp-root 不存在时现场重建，不静默返回', async (t) => {
  const { JSDOM } = { JSDOM: await loadJsdom() };
  const h = await boot(JSDOM);
  t.after(() => h.cleanup());
  document.getElementById('slp-root').remove();
  assert.equal(globalThis.storylinePlanner.openPanel(), true, 'openPanel 应返回 true');
  const root = document.getElementById('slp-root');
  assert.ok(root, '#slp-root 应被现场重建');
  assert.equal(root.style.display, 'block');
  assert.equal(root.dataset.mounted, '1');
});

test('i. 有 mock 宿主 context 且开了一本世界书：面板显示已开 1 本', async (t) => {
  const { JSDOM } = { JSDOM: await loadJsdom() };
  const mockCtx = { chatMetadata: { world_info: ['11______1.json'] }, chat: [] };
  const h = await boot(JSDOM, { context: mockCtx });
  t.after(() => h.cleanup());
  document.getElementById('slp-fab').click();
  const root = document.getElementById('slp-root');
  assert.match(root.textContent, /已开 1 本/);
});
