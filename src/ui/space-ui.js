// 间（局外聊天）：聊天框 + LLM 生成卡片 + 卡片应用。
// 生成不可用时如实显示“手动草稿模式”，附提示词，用户手填卡片内容；
// 生成的卡片永远是 draft，确认后才写回对应世界书。

import { el, esc, toast } from './dom.js';
import { buildSpaceContext, createCard, applyCardToWorldBook, generateCardWithLLM, appendSpaceMessage } from '../space.js';
import { CARD_KINDS } from '../space.js';

export function renderSpace(root, plugin, ui) {
  const scope = plugin.getScope();
  const data = plugin.store.read();
  const cap = plugin.host.getGenerateCapability();
  const badge = cap === 'none'
    ? el('p', { class: 'slp-warn', text: '宿主生成接口不可用：当前为手动草稿模式。生成按钮会给出提示词，请按提示词手填卡片，不会假装已生成。' })
    : el('p', { class: 'slp-muted', text: `生成通道：${cap === 'quiet-prompt' ? '宿主静默生成（用你已配好的模型）' : '宿主 generateRaw'}。` });
  root.append(badge);
  if (scope.isEmpty) {
    root.append(el('p', { class: 'slp-empty', text: '还没开任何世界书，间无资料可读。' }));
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
  root.append(el('div', { class: 'slp-row' }, el('label', {}, '当前世界书：', sel)));

  const ctx = buildSpaceContext(scope, plugin.scopedData());
  root.append(el('details', { class: 'slp-group' },
    el('summary', { text: '间可读的资料（已按世界书过滤）' }),
    el('pre', { class: 'slp-pre', text: ctx.text || '（暂无资料）' }),
  ));

  // 聊天记录
  const histSec = el('section', { class: 'slp-group' }, el('h3', { text: '间聊天' }));
  for (const m of data.spaceHistory?.[wb] ?? []) {
    histSec.append(el('div', { class: 'slp-item', html: `<b>${esc(m.role === 'user' ? '你' : '间')}</b>：${esc(m.text)}` }));
  }
  const input = el('input', { class: 'slp-input slp-input-wide', placeholder: '在间里问剧情，例如：给这条线补一条支线' });
  const kindSel = el('select', { class: 'slp-select' });
  for (const k of CARD_KINDS) kindSel.append(el('option', { value: k, text: { point: '点卡片', line: '线卡片', outline: '面卡片' }[k] }));
  const send = el('button', { class: 'slp-btn slp-btn-primary', text: '生成卡片', onclick: async () => {
    const ask = input.value.trim();
    if (!ask) { toast(root, '先在间里写一句话。', 'error'); return; }
    plugin.store.applyLocal((d) => { d.spaceHistory = appendSpaceMessage(d.spaceHistory, wb, 'user', ask); return d; });
    send.disabled = true;
    send.textContent = '生成中…';
    try {
      const scoped = plugin.scopedData();
      const r = await generateCardWithLLM(plugin.host, { points: scoped.points, lines: scoped.lines, outlines: scoped.outlines, crossovers: scoped.crossovers }, kindSel.value, wb, ask);
      if (r.ok) {
        ui.state.pendingCard = r.value;
        plugin.store.applyLocal((d) => { d.spaceHistory = appendSpaceMessage(d.spaceHistory, wb, 'assistant', `已生成一张${kindSel.value}卡片草稿，请确认后应用。`); return d; });
      } else {
        ui.state.manualDraft = { kind: kindSel.value, prompt: r.prompt, errors: r.errors };
        plugin.store.applyLocal((d) => { d.spaceHistory = appendSpaceMessage(d.spaceHistory, wb, 'assistant', `生成失败（${(r.errors ?? []).join('；')}），已切换为手动草稿模式，提示词在下方。`); return d; });
      }
    } finally {
      send.disabled = false;
      send.textContent = '生成卡片';
      ui.rerender();
    }
  } });
  histSec.append(el('div', { class: 'slp-form' }, input, kindSel, send));
  root.append(histSec);

  // 待确认的卡片
  if (ui.state.pendingCard) {
    const card = ui.state.pendingCard;
    const box = el('section', { class: 'slp-group slp-draft' }, el('h3', { text: '卡片草稿（确认后才写回）' }));
    box.append(el('pre', { class: 'slp-pre', text: JSON.stringify(card.payload, null, 2) }));
    box.append(el('button', { class: 'slp-btn slp-btn-primary', text: '应用到这本世界书', onclick: () => {
      const book = plugin.store.readWorldBook(wb);
      const applied = applyCardToWorldBook(book, card);
      if (!applied.ok) { toast(root, applied.errors.join('；'), 'error'); return; }
      plugin.store.applyWorldBook(wb, applied.value);
      ui.state.pendingCard = null;
      toast(root, '卡片已应用（本地已应用，记得在面板底部确认保存）。', 'ok');
      ui.rerender();
    } }), ' ', el('button', { class: 'slp-btn', text: '丢弃', onclick: () => { ui.state.pendingCard = null; ui.rerender(); } }));
    root.append(box);
  }

  // 手动草稿模式
  if (ui.state.manualDraft) {
    const md = ui.state.manualDraft;
    const box = el('section', { class: 'slp-group slp-draft' }, el('h3', { text: '手动草稿模式（未生成）' }));
    box.append(el('p', { class: 'slp-warn', text: (md.errors ?? []).join('；') }));
    box.append(el('details', {}, el('summary', { text: '提示词（可复制去别处生成，或按它手填）' }), el('pre', { class: 'slp-pre', text: md.prompt })));
    const ta = el('textarea', { class: 'slp-textarea', rows: 4, placeholder: '按提示词手填 JSON，例如 {"name":"…","stage":"起线","description":"…","next":"…"}' });
    box.append(el('label', { class: 'slp-field' }, '手填卡片 JSON：', ta));
    box.append(el('button', { class: 'slp-btn', text: '校验并生成草稿', onclick: () => {
      let parsed = null;
      try { parsed = JSON.parse(ta.value); } catch { toast(root, 'JSON 解析失败。', 'error'); return; }
      const card = createCard(md.kind, wb, parsed);
      if (!card.ok) { toast(root, card.errors.join('；'), 'error'); return; }
      ui.state.pendingCard = card.value;
      ui.state.manualDraft = null;
      ui.rerender();
    } }), ' ', el('button', { class: 'slp-btn', text: '关闭', onclick: () => { ui.state.manualDraft = null; ui.rerender(); } }));
    root.append(box);
  }
}
