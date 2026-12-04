// 更多模块页（轻量版，全部按世界书切分）：棱 / 坐标 / 记忆 / 暗账 / 轴·历法。
// 棱不注入主聊天；记忆只做抽取式摘要；暗账按线隔离；日历各线共用同一天。

import { el, esc, toast } from './dom.js';
import { createTheaterDraft, theaterText } from '../theater.js';
import { buildTheaterPrompt, extractJsonBlock } from '../prompts.js';
import { createCoordinate, groupCoordinatesByLine, removeCoordinate } from '../coords.js';
import { summarizeLine, addKeyPoint } from '../memory.js';
import { createAnnotation, grabFromChat, reconcileAnnotations } from '../ledger.js';
import { createCalendar, advanceCalendar, setCalendarDate, detectDates, isSameDay } from '../calendar.js';

export function renderExtras(root, plugin, ui) {
  const scope = plugin.getScope();
  const data = plugin.store.read();
  if (scope.isEmpty) {
    root.append(el('p', { class: 'slp-empty', text: '还没开任何世界书。' }));
    return;
  }
  const wb = ui.state.worldBookId || scope.worldBookIds[0];
  const book = data.byWorldBook[wb] ?? { points: [], lines: [], outlines: [], crossovers: [] };
  const sel = el('select', { class: 'slp-select' });
  for (const s of scope.storylines) {
    const o = el('option', { value: s.worldBookId, text: s.storylineName });
    if (s.worldBookId === wb) o.selected = true;
    sel.append(o);
  }
  sel.addEventListener('change', () => { ui.state.worldBookId = sel.value; ui.rerender(); });
  root.append(el('div', { class: 'slp-row' }, el('label', {}, '世界书：', sel)));

  // ---- 轴 / 历法（共享校园日历）----
  const calSec = el('section', { class: 'slp-group' }, el('h3', { text: '轴 / 历法（各线共用同一天）' }));
  const cal = data.calendar ?? createCalendar({});
  calSec.append(el('p', {}, `今天是校园里的：`, el('b', { text: ` ${cal.currentDate} ` }), el('span', { class: 'slp-muted', text: '（各线共用同一条时间轴，同一天就是同一天）' })));
  const dateInput = el('input', { class: 'slp-input', placeholder: 'YYYY-MM-DD' });
  dateInput.value = cal.currentDate;
  calSec.append(el('button', { class: 'slp-btn', text: '设为今天', onclick: () => {
    const r = setCalendarDate(cal, dateInput.value);
    if (!r.ok) { toast(root, r.errors.join('；'), 'error'); return; }
    plugin.store.applyLocal((d) => { d.calendar = r.value; return d; });
    ui.rerender();
  } }), ' ', el('button', { class: 'slp-btn', text: '推进 1 天', onclick: () => {
    const r = advanceCalendar(cal, 1);
    if (!r.ok) { toast(root, r.errors.join('；'), 'error'); return; }
    plugin.store.applyLocal((d) => { d.calendar = r.value; return d; });
    ui.rerender();
  } }));
  const detectInput = el('input', { class: 'slp-input slp-input-wide', placeholder: '粘贴一段文本，检测里面的日期，例如：9月10日礼堂见' });
  calSec.append(el('br'), detectInput, el('button', { class: 'slp-btn', text: '检测日期', onclick: () => {
    const found = detectDates(detectInput.value, Number(String(cal.currentDate).slice(0, 4)) || undefined);
    toast(root, found.length ? `检测到：${found.map((f) => `${f.raw} -> ${f.iso}`).join('；')}` : '没检测到日期。', found.length ? 'ok' : 'info');
  } }));
  const todayPoints = (book.points ?? []).filter((p) => isSameDay(p.date, cal.currentDate));
  if (todayPoints.length) calSec.append(el('p', { text: `今天这条线有点：${todayPoints.map((p) => p.title).join('、')}` }));
  root.append(calSec);

  // ---- 棱（小剧场）----
  const thSec = el('section', { class: 'slp-group' }, el('h3', { text: '棱（小剧场，不注入主聊天）' }));
  const lineSel = el('select', { class: 'slp-select' });
  for (const l of book.lines ?? []) lineSel.append(el('option', { value: l.id, text: l.name }));
  const thTitle = el('input', { class: 'slp-input', placeholder: '小剧场标题（可空，AI 生成时自动填）' });
  thSec.append(el('div', { class: 'slp-form' }, lineSel, thTitle,
    el('button', { class: 'slp-btn', text: 'AI 生成一段', onclick: async () => {
      const line = (book.lines ?? []).find((l) => l.id === lineSel.value);
      if (!line) { toast(root, '先在这本世界书里建一条线。', 'error'); return; }
      const gen = await plugin.host.generate(buildTheaterPrompt(line, [], ''));
      if (!gen.ok) { toast(root, `生成失败（${gen.error}），请手动写。`, 'error'); return; }
      const parsed = extractJsonBlock(gen.text);
      const d = createTheaterDraft({ worldBookId: wb, lineId: line.id, lineName: line.name, title: parsed?.title ?? thTitle.value, scene: parsed?.scene ?? gen.text });
      if (!d.ok) { toast(root, d.errors.join('；'), 'error'); return; }
      plugin.store.applyLocal((x) => { x.theater[wb] = [...(x.theater[wb] ?? []), d.value]; return x; });
      ui.rerender();
    } }),
    el('button', { class: 'slp-btn', text: '只保存标题（手动写）', onclick: () => {
      const line = (book.lines ?? []).find((l) => l.id === lineSel.value);
      if (!line) { toast(root, '先在这本世界书里建一条线。', 'error'); return; }
      const d = createTheaterDraft({ worldBookId: wb, lineId: line.id, lineName: line.name, title: thTitle.value });
      if (!d.ok) { toast(root, d.errors.join('；'), 'error'); return; }
      plugin.store.applyLocal((x) => { x.theater[wb] = [...(x.theater[wb] ?? []), d.value]; return x; });
      ui.rerender();
    } }),
  ));
  for (const t of data.theater?.[wb] ?? []) {
    thSec.append(el('div', { class: 'slp-item', html: `<b>${esc(t.title || t.lineName)}</b> <span class="slp-tag">不注入</span><br>${esc(theaterText(t))}` }));
  }
  root.append(thSec);

  // ---- 坐标 ----
  const coSec = el('section', { class: 'slp-group' }, el('h3', { text: '坐标（收藏楼层 / 标签，按线分组）' }));
  const coLine = el('select', { class: 'slp-select' });
  for (const l of book.lines ?? []) coLine.append(el('option', { value: l.id, text: l.name }));
  const floor = el('input', { class: 'slp-input', placeholder: '楼层号，例如 128' });
  const coLabel = el('input', { class: 'slp-input', placeholder: '标签，例如：初遇' });
  coSec.append(el('div', { class: 'slp-form' }, coLine, floor, coLabel, el('button', { class: 'slp-btn', text: '收藏', onclick: () => {
    const r = createCoordinate({ worldBookId: wb, lineId: coLine.value, floorId: floor.value, label: coLabel.value });
    if (!r.ok) { toast(root, r.errors.join('；'), 'error'); return; }
    plugin.store.applyLocal((d) => { d.coordinates = [...(d.coordinates ?? []), r.value]; return d; });
    ui.rerender();
  } })));
  for (const [lineId, list] of Object.entries(groupCoordinatesByLine((data.coordinates ?? []).filter((c) => c.worldBookId === wb)))) {
    const line = (book.lines ?? []).find((l) => l.id === lineId);
    coSec.append(el('div', { class: 'slp-item', html: `<b>${esc(line?.name ?? lineId)}</b>：${list.map((c) => `#${esc(c.floorId)} ${esc(c.label)}`).join('；')}` }));
    for (const c of list) {
      coSec.append(el('button', { class: 'slp-btn slp-btn-sm', text: `删 #${c.floorId}`, onclick: () => {
        plugin.store.applyLocal((d) => { d.coordinates = removeCoordinate(d.coordinates, c.id); return d; });
        ui.rerender();
      } }));
    }
  }
  root.append(coSec);

  // ---- 记忆 ----
  const memSec = el('section', { class: 'slp-group' }, el('h3', { text: '记忆（每条线一份简要总结）' }));
  const memLine = el('select', { class: 'slp-select' });
  for (const l of book.lines ?? []) memLine.append(el('option', { value: l.id, text: l.name }));
  memSec.append(el('div', { class: 'slp-form' }, memLine, el('button', { class: 'slp-btn', text: '生成 / 更新摘要', onclick: () => {
    const line = (book.lines ?? []).find((l) => l.id === memLine.value);
    if (!line) { toast(root, '先建一条线。', 'error'); return; }
    const r = summarizeLine({ worldBookId: wb, lineId: line.id, line, points: book.points ?? [], outline: book.outlines?.[0] ?? null, crossovers: book.crossovers ?? [] });
    if (!r.ok) { toast(root, r.errors.join('；'), 'error'); return; }
    plugin.store.applyLocal((d) => { d.memory[line.id] = r.value; return d; });
    ui.rerender();
  } })));
  for (const [lineId, mem] of Object.entries(data.memory ?? {})) {
    const line = (book.lines ?? []).find((l) => l.id === lineId);
    if (!line) continue;
    const kp = el('input', { class: 'slp-input', placeholder: '加一个要点' });
    const row = el('div', { class: 'slp-item' });
    row.innerHTML = `<b>${esc(line.name)}</b><br>${esc(mem.summary).replace(/\n/g, '<br>')}<br><span class="slp-muted">要点：${(mem.keyPoints ?? []).map(esc).join('、') || '（无）'}</span><br>`;
    row.append(kp, el('button', { class: 'slp-btn slp-btn-sm', text: '加要点', onclick: () => {
      const r = addKeyPoint(mem, kp.value);
      if (!r.ok) { toast(root, r.errors.join('；'), 'error'); return; }
      plugin.store.applyLocal((d) => { d.memory[lineId] = r.value; return d; });
      ui.rerender();
    } }));
    memSec.append(row);
  }
  root.append(memSec);

  // ---- 暗账 ----
  const leSec = el('section', { class: 'slp-group' }, el('h3', { text: '暗账（批注池，按线隔离）' }));
  const leLine = el('select', { class: 'slp-select' });
  for (const l of book.lines ?? []) leLine.append(el('option', { value: l.id, text: l.name }));
  const leText = el('input', { class: 'slp-input slp-input-wide', placeholder: '手写一条批注' });
  leSec.append(el('div', { class: 'slp-form' }, leLine, leText,
    el('button', { class: 'slp-btn', text: '记一笔', onclick: () => {
      const r = createAnnotation({ worldBookId: wb, lineId: leLine.value, kind: 'note', text: leText.value });
      if (!r.ok) { toast(root, r.errors.join('；'), 'error'); return; }
      plugin.store.applyLocal((d) => { d.ledger = [...(d.ledger ?? []), r.value]; return d; });
      ui.rerender();
    } }),
    el('button', { class: 'slp-btn', text: '从最近聊天抓取', onclick: () => {
      const line = (book.lines ?? []).find((l) => l.id === leLine.value);
      if (!line) { toast(root, '先建一条线。', 'error'); return; }
      const msgs = plugin.host.getRecentChatMessages(20);
      const grabbed = grabFromChat(msgs, { worldBookId: wb, lineId: line.id, markers: [line.name] });
      if (!grabbed.length) { toast(root, '最近 20 层里没提到这条线名。', 'info'); return; }
      plugin.store.applyLocal((d) => { d.ledger = [...(d.ledger ?? []), ...grabbed]; return d; });
      toast(root, `抓到 ${grabbed.length} 条。`, 'ok');
      ui.rerender();
    } }),
    el('button', { class: 'slp-btn', text: '对账去重', onclick: () => {
      const r = reconcileAnnotations(data.ledger ?? []);
      plugin.store.applyLocal((d) => { d.ledger = r.annotations; return d; });
      toast(root, `对账完成：保留 ${r.kept} 条，重复 ${r.duplicates} 条。`, 'ok');
      ui.rerender();
    } }),
  ));
  for (const a of (data.ledger ?? []).filter((x) => x.worldBookId === wb)) {
    leSec.append(el('div', { class: 'slp-item', html: `<span class="slp-tag">${esc(a.kind)}</span> ${a.status === 'duplicate' ? '<span class="slp-tag">重复</span>' : ''} ${esc(a.text)} <span class="slp-muted">${esc(a.source ?? '')}</span>` }));
  }
  root.append(leSec);
}
