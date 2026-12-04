// 宿主适配层：全插件唯一能碰 SillyTavern 宿主的地方。
// 业务域（scope / point / lines / outline / crossover / space / optimize / autogen / …）
// 一律不直接 import 宿主模块、不直接调用 getContext()，只用本文件暴露的方法。
// 宿主不可用时（例如在 node --test 里），所有读操作降级为空列表 / 空对象，
// 写操作返回 { state: 'host-unavailable' }，绝不假装成功。
//
// LLM 生成（v1.0 接入）：
//  优先走宿主已配好的模型 —— getContext().generateQuietPrompt(prompt)
//  （SillyTavern 扩展的标准静默生成接口，用用户自己选好的模型与 API，
//  插件不写死任何模型名、不存任何 API key、不发任何带密钥的请求）。
//  其次尝试 generateRaw（不同 ST 版本的同类接口，单字符串参数调用）。
//  两者都没有 / 抛错 / 返回空时，返回 { ok:false, error, mode:'manual-draft' }，
//  调用方（间 / 优化模式）必须在 UI 上如实显示“手动草稿模式”，不假装已生成。
//
// 世界书读写（原理借鉴原插件 business/theater/templates.js 的做法，代码自己写）：
//  读：ctx.loadWorldInfo(bookName) -> { entries: { uid: entry } }，含 disable 的条目；
//  写：ctx.saveWorldInfo(bookName, { entries }, true)，再 updateWorldInfoList?.()。
//  entries 可能是对象也可能是数组，两者都处理；uid 缺失时按索引补。
//
// 已开世界书（字段名在不同版本间有差异，依次尝试，取不到返回 []）：
//  chatMetadata.world_info / selected_world_info / chatWorldInfo.globalSelection /
//  world_info.globalSelect / TavernHelper.getCharLorebooks() / 角色卡 extensions.world。
//  具体哪个字段生效，只能真机验证（见 README 真机验证清单）。

import { isDirectionEntry, buildDirectionEntry, buildDirectionEntryFallback } from './optimize.js';

export const HOST_UNAVAILABLE = 'host-unavailable';

function normalizeEntries(data) {
  const raw = data?.entries ?? data ?? null;
  if (Array.isArray(raw)) return raw.map((e, i) => ({ ...(e ?? {}), uid: e?.uid ?? e?.id ?? i }));
  if (raw && typeof raw === 'object') {
    return Object.entries(raw).map(([uid, e]) => ({ ...(e ?? {}), uid: e?.uid ?? e?.id ?? uid }));
  }
  return [];
}

export function createHostAdapter({ contextGetter = null } = {}) {
  const getContext = () => {
    if (typeof contextGetter !== 'function') return null;
    try { return contextGetter() ?? null; } catch { return null; }
  };

  return {
    isAvailable() { return getContext() !== null; },

    // 读当前已开启的世界书，返回 [{ id, name }]；宿主不可用时返回 []。
    // id 优先用宿主给的世界书文件名/键，name 为显示名；两者都没有时用 id 兜底。
    getOpenWorldBooks() {
      const ctx = getContext();
      if (!ctx) return [];
      const found = new Map();
      const add = (v) => {
        if (typeof v === 'string' && v.trim()) found.set(v.trim(), v.trim());
        else if (v && typeof v === 'object') {
          const id = v.id ?? v.name ?? v.file ?? v.key ?? null;
          if (id) found.set(String(id), String(v.name ?? id));
        }
      };
      const lists = [
        ctx.openWorldBooks,
        ctx.worldInfo?.selected, ctx.worldInfo?.enabled,
        ctx.chatWorldBooks, ctx.worldBooks,
        ctx.chatMetadata?.world_info, ctx.selected_world_info,
        ctx.chatWorldInfo?.globalSelection, ctx.world_info?.globalSelect,
      ];
      for (const l of lists) {
        if (typeof l === 'string') add(l);
        else if (Array.isArray(l)) l.forEach(add);
      }
      // 角色卡绑定的主世界书（TavernHelper / extensions.world）。
      try {
        const lore = globalThis.TavernHelper?.getCharLorebooks?.();
        if (lore?.primary) add(lore.primary);
        if (Array.isArray(lore?.additional)) lore.additional.forEach(add);
      } catch { /* 忽略 */ }
      try {
        const ch = ctx.characters?.[ctx.characterId];
        const linked = ch?.data?.extensions?.world ?? ch?.data?.character_book?.name ?? '';
        if (linked) add(linked);
      } catch { /* 忽略 */ }
      return [...found.entries()].map(([id, name]) => ({ id, name }));
    },

    // 直接读一本世界书的原始条目（含 disable 的隐藏条目），返回原始条目数组。
    // 宿主不可用或该书不存在时返回 []。插件读方向条目必须走这里，
    // 不能走“注入后提示词”那条路，否则隐藏条目读不到。
    getWorldBookEntries(worldBookId) {
      const ctx = getContext();
      if (!ctx || !worldBookId) return [];
      const fn = ctx.getWorldBookEntries ?? ctx.loadWorldInfo ?? null;
      if (typeof fn === 'function') {
        try {
          const r = fn(worldBookId);
          // loadWorldInfo 是异步的：同步调用方拿不到结果，这里只处理同步返回。
          if (r && typeof r.then === 'function') return [];
          return normalizeEntries(r);
        } catch { return []; }
      }
      const store = ctx.worldInfo?.books ?? ctx.worldBooksData ?? null;
      if (store && typeof store === 'object') {
        const book = store[worldBookId] ?? store[String(worldBookId)] ?? null;
        return Array.isArray(book?.entries) ? book.entries : normalizeEntries(book);
      }
      return [];
    },

    // 异步读一本世界书的原始条目（首选 loadWorldInfo，含 disable 条目）。
    async loadWorldBookEntries(worldBookId) {
      const ctx = getContext();
      if (!ctx || !worldBookId) return [];
      if (typeof ctx.loadWorldInfo === 'function') {
        try { return normalizeEntries(await ctx.loadWorldInfo(worldBookId)); }
        catch { return []; }
      }
      return this.getWorldBookEntries(worldBookId);
    },

    // 异步写回一本世界书的全部条目（首选 saveWorldInfo）。
    // 返回 { ok:true } 或 { ok:false, error }；宿主无写接口时返回 host-unavailable。
    async saveWorldBookEntries(worldBookId, entries) {
      const ctx = getContext();
      if (!ctx || !worldBookId) return { ok: false, error: HOST_UNAVAILABLE };
      if (typeof ctx.saveWorldInfo !== 'function') return { ok: false, error: HOST_UNAVAILABLE };
      try {
        const obj = {};
        for (const e of entries ?? []) {
          const uid = e?.uid ?? e?.id ?? Object.keys(obj).length;
          obj[String(uid)] = { ...(e ?? {}), uid: String(uid) };
        }
        await ctx.saveWorldInfo(worldBookId, { entries: obj }, true);
        try { await ctx.updateWorldInfoList?.(); } catch { /* 忽略 */ }
        return { ok: true };
      } catch (e) {
        return { ok: false, error: String(e?.message ?? e) };
      }
    },

    readChatMetadata() {
      const ctx = getContext();
      return ctx?.chatMetadata && typeof ctx.chatMetadata === 'object' ? ctx.chatMetadata : {};
    },

    // 读主聊天最近若干层（只取 mes 文本与楼层号，供暗账抓取用；不改聊天）。
    getRecentChatMessages(limit = 20) {
      const ctx = getContext();
      if (!ctx || !Array.isArray(ctx.chat)) return [];
      return ctx.chat.slice(-Math.max(1, limit)).map((m, i) => ({
        mesId: m?.mesId ?? ctx.chat.length - Math.max(1, limit) + i,
        name: m?.name ?? '',
        text: String(m?.mes ?? ''),
      })).filter((m) => m.text.trim());
    },

    // 只做一件事：把“已应用到内存的 chatMetadata”交给宿主保存。
    // 返回值诚实命名：'confirmed' 仅当宿主明确返回成功/已落盘；
    // 'local-applied' 表示只应用到了本地内存，未确认落盘；
    // 'save-failed' / 'host-unavailable' 表示没保存上。
    async saveChatMetadata() {
      const ctx = getContext();
      if (!ctx) return { state: HOST_UNAVAILABLE };
      const save = ctx.saveMetadata ?? ctx.saveChat ?? null;
      if (typeof save !== 'function') return { state: 'local-applied', note: '宿主无保存接口' };
      try {
        const r = await save();
        // 宿主 saveMetadata 通常 resolve 即表示已接受保存请求；
        // 但原插件诊断指出 ST 内部磁盘错误插件侧不可观测，
        // 因此这里只敢叫 'confirmed' 当宿主明确返回了成功标记，
        // 否则一律降级为 'local-applied'。
        if (r === true || r?.ok === true || r?.saved === true) return { state: 'confirmed' };
        return { state: 'local-applied', note: '宿主未返回成功标记' };
      } catch (e) {
        return { state: 'save-failed', error: String(e?.message ?? e) };
      }
    },

    // ---- LLM 生成（宿主已配好的模型，不写死 key）----

    // 当前宿主能用的生成通道：'quiet-prompt' | 'raw' | 'none'。
    // UI 用它显示“可生成 / 只能手动草稿”，不靠猜。
    getGenerateCapability() {
      const ctx = getContext();
      if (!ctx) return 'none';
      if (typeof ctx.generateQuietPrompt === 'function') return 'quiet-prompt';
      if (typeof ctx.generateRaw === 'function') return 'raw';
      return 'none';
    },

    // 用宿主模型生成一段文本。成功 { ok:true, text, via }；
    // 失败 { ok:false, error, mode:'manual-draft' } —— 调用方降级为手动草稿模式。
    async generate(prompt, { temperature } = {}) {
      const ctx = getContext();
      if (!ctx) return { ok: false, error: HOST_UNAVAILABLE, mode: 'manual-draft' };
      const text = String(prompt ?? '');
      if (!text.trim()) return { ok: false, error: 'empty-prompt', mode: 'manual-draft' };
      void temperature; // 宿主静默生成接口不接受温度参数，忽略，不伪造可调。
      const pick = (r) => {
        if (typeof r === 'string' && r.trim()) return r;
        if (r && typeof r === 'object') {
          const t = r.text ?? r.content ?? r.message ?? '';
          if (typeof t === 'string' && t.trim()) return t;
        }
        return '';
      };
      // 1) generateQuietPrompt(prompt, quietToLoud=false)：宿主标准静默生成。
      if (typeof ctx.generateQuietPrompt === 'function') {
        try {
          const out = pick(await ctx.generateQuietPrompt(text, false));
          if (out) return { ok: true, text: out, via: 'generateQuietPrompt' };
          return { ok: false, error: 'empty-output', mode: 'manual-draft' };
        } catch (e) {
          if (e?.name === 'AbortError') return { ok: false, error: 'aborted', mode: 'manual-draft' };
          // 掉到下一通道，不直接判死刑。
        }
      }
      // 2) generateRaw：不同 ST 版本的同类接口，先按单字符串参数试。
      if (typeof ctx.generateRaw === 'function') {
        for (const args of [[text], [{ prompt: text }]]) {
          try {
            const out = pick(await ctx.generateRaw(...args));
            if (out) return { ok: true, text: out, via: 'generateRaw' };
          } catch { /* 试下一种调用形式 */ }
        }
        return { ok: false, error: 'generateRaw-failed', mode: 'manual-draft' };
      }
      return { ok: false, error: 'llm-unavailable', mode: 'manual-draft' };
    },

    // ---- 方向条目：写回 + 读取回退检测 ----
    // 读方向条目：返回 { found, entry, mode }；mode='direct' 表示宿主能读到
    // disable 条目，'fallback-needed' 表示读不到（可能从未写过，也可能被宿主过滤）。
    async readDirectionEntry(worldBookId, storylineId) {
      const entries = await this.loadWorldBookEntries(worldBookId);
      const entry = entries.find((e) => isDirectionEntry(e)) ?? null;
      return { found: entry !== null, entry, mode: entry ? 'direct' : 'fallback-needed', entries };
    },

    // 写方向条目并做读取回退检测（见 DESIGN.md §5 / optimize.resolveDirectionEntryMode）：
    //  先按 disable:true 写，立刻重读；读不到就改用 disable:false + 永不触发 key 重写，
    //  再重读确认。返回 { ok, mode: 'direct' | 'fallback', state }，mode 写入 store 备查。
    async ensureDirectionEntry(worldBookId, storylineId, direction) {
      if (!worldBookId || !storylineId) return { ok: false, error: 'missing-worldBookId', mode: 'fallback' };
      const first = await this.readDirectionEntry(worldBookId, storylineId);
      let entries = first.entries ?? [];
      const existing = first.entry;
      if (existing) {
        const updated = buildDirectionEntry(storylineId, direction);
        entries = entries.map((e) => (e === existing ? { ...e, content: updated.content, comment: updated.comment } : e));
        const saved = await this.saveWorldBookEntries(worldBookId, entries);
        if (!saved.ok) return { ok: false, error: saved.error, mode: 'direct' };
        return { ok: true, mode: existing.disable === true ? 'direct' : 'fallback', state: 'saved' };
      }
      // 未找到：先按标准方案（disable:true）写，再重读验证宿主能不能读到它。
      const standard = buildDirectionEntry(storylineId, direction);
      let saved = await this.saveWorldBookEntries(worldBookId, [...entries, standard]);
      if (!saved.ok) return { ok: false, error: saved.error, mode: 'direct' };
      const reread = await this.readDirectionEntry(worldBookId, storylineId);
      if (reread.found) return { ok: true, mode: 'direct', state: 'saved' };
      // 重读不到：宿主过滤了 disable 条目，改用备用方案重写。
      const fallback = buildDirectionEntryFallback(storylineId, direction);
      const withoutStandard = entries.filter((e) => !isDirectionEntry(e));
      saved = await this.saveWorldBookEntries(worldBookId, [...withoutStandard, fallback]);
      if (!saved.ok) return { ok: false, error: saved.error, mode: 'fallback' };
      const reread2 = await this.readDirectionEntry(worldBookId, storylineId);
      return { ok: true, mode: 'fallback', state: reread2.found ? 'saved' : 'saved-unverified' };
    },
  };
}
