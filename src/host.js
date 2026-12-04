// 宿主适配层：全插件唯一能碰 SillyTavern 宿主的地方。
// 业务域（scope / point / lines / outline / crossover / space / optimize）
// 一律不直接 import 宿主模块、不直接调用 getContext()，只用本文件暴露的方法。
// 宿主不可用时（例如在 node --test 里），所有读操作降级为空列表 / 空对象，
// 写操作返回 { state: 'host-unavailable' }，绝不假装成功。
//
// 宿主侧的真实来源（v0.2 在真机上验证时再逐一对接）：
//  - 已开世界书：getContext().worldInfo / world-info 模块的已选书列表
//  - 世界书条目：loadWorldInfo / getWorldInfoEntries（直接读原始条目，含 disable 的条目）
//  - 聊天数据：getContext().chatMetadata + saveMetadata / saveChat
// 注入方式与原插件保持一致：宿主通过相对路径 import 本插件 index.js，
// 本插件通过构造时注入的 contextGetter 访问宿主，而不是静态 import 宿主。

export const HOST_UNAVAILABLE = 'host-unavailable';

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
      // 宿主字段名在不同版本间有差异，这里按最常见的几种依次尝试，
      // 全部取不到时返回 []，不抛错、不猜默认值。
      const raw =
        ctx.openWorldBooks ?? ctx.worldInfo?.selected ?? ctx.worldInfo?.enabled ??
        ctx.chatWorldBooks ?? ctx.worldBooks ?? [];
      if (!Array.isArray(raw)) return [];
      return raw
        .map((b) => {
          if (typeof b === 'string') return { id: b, name: b };
          if (b && typeof b === 'object') {
            const id = b.id ?? b.name ?? b.file ?? b.key ?? null;
            if (!id) return null;
            return { id: String(id), name: String(b.name ?? id) };
          }
          return null;
        })
        .filter(Boolean);
    },

    // 直接读一本世界书的原始条目（含 disable 的隐藏条目），返回原始条目数组。
    // 宿主不可用或该书不存在时返回 []。插件读方向条目必须走这里，
    // 不能走“注入后提示词”那条路，否则隐藏条目读不到。
    getWorldBookEntries(worldBookId) {
      const ctx = getContext();
      if (!ctx || !worldBookId) return [];
      const fn = ctx.getWorldBookEntries ?? ctx.loadWorldInfo ?? null;
      if (typeof fn === 'function') {
        try { return fn(worldBookId) ?? []; } catch { return []; }
      }
      const store = ctx.worldInfo?.books ?? ctx.worldBooksData ?? null;
      if (store && typeof store === 'object') {
        const book = store[worldBookId] ?? store[String(worldBookId)] ?? null;
        return Array.isArray(book?.entries) ? Object.values(book.entries) : [];
      }
      return [];
    },

    readChatMetadata() {
      const ctx = getContext();
      return ctx?.chatMetadata && typeof ctx.chatMetadata === 'object' ? ctx.chatMetadata : {};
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
  };
}
