// 存储门面：全插件唯一的持久化入口。
// 键结构：chatMetadata['storyline-planner'] = {
//   version: 1,
//   byWorldBook: { [worldBookId]: { points: [], lines: [], outlines: [], crossovers: [] } },
//   bindings: { [worldBookId]: { storylineId, storylineName, point, line, outline, space, crossover } },
//   optimizeMode: false,
// }
// 保存语义诚实命名（避开原插件 writeDataConfirmed 之坑）：
//  - applyLocal(data): 只把数据应用到内存 live 内容，返回 { state: 'local-applied' }，
//    绝不叫 confirmed，绝不暗示已落盘。
//  - saveConfirmed(): 调宿主保存，宿主明确成功才返回 { state: 'confirmed' }，
//    否则返回 { state: 'local-applied' | 'save-failed' | 'host-unavailable' }。
// 宿主不可用时（测试 / 脱离酒馆）用内存兜底，行为与上面一致，只是永远到不了 confirmed。

import { clone, nowIso } from './validate.js';

export const STORE_KEY = 'storyline-planner';
export const STORE_VERSION = 1;

export function emptyData() {
  return {
    version: STORE_VERSION,
    byWorldBook: {}, bindings: {}, optimizeMode: false, updatedAt: null,
    // v1.0 新增键（旧存档读到时由 readRaw 补默认值，见下）：
    backups: [],            // 角色资料 / 方向条目写回前的原内容备份（见 backup.js）
    snapshots: [],          // 点线面状态快照（见 snapshot.js）
    mappings: {},           // 手动“世界书 -> 线”映射表（见 autogen.js）
    theater: {},            // 小剧场草稿，按 worldBookId 分组
    coordinates: [],        // 收藏楼层 / 标签
    memory: {},             // 每条线的记忆摘要，按 lineId 分组
    ledger: [],             // 暗账批注池
    calendar: null,         // 共享校园日历 { startDate, currentDate }
    spaceHistory: {},       // 间聊天记录，按 worldBookId 分组
    directionEntries: {},   // 方向条目写回记录，按 worldBookId：{ mode: 'direct'|'fallback', updatedAt }
  };
}

export function createStore(host) {
  let memory = emptyData(); // 内存 live 内容；宿主可用时与 chatMetadata 同步
  let memoryDirty = false;

  const readRaw = () => {
    // 旧存档（v0.1 只有 byWorldBook/bindings/optimizeMode）读到时补齐 v1.0 新增键，
    // 不丢已有数据；version 统一写回当前版。
    if (host?.isAvailable?.()) {
      const md = host.readChatMetadata?.() ?? {};
      const raw = md[STORE_KEY];
      if (raw && typeof raw === 'object') return { ...emptyData(), ...clone(raw), version: STORE_VERSION };
    }
    return clone(memory);
  };

  return {
    read() { return readRaw(); },

    // 本地应用：写内存 + 写回 chatMetadata 对象（宿主侧的内存），不等待落盘。
    applyLocal(mutator) {
      const data = readRaw();
      const next = mutator(clone(data));
      next.updatedAt = nowIso();
      memory = clone(next);
      memoryDirty = true;
      if (host?.isAvailable?.()) {
        const md = host.readChatMetadata?.() ?? {};
        md[STORE_KEY] = clone(next);
      }
      return { state: 'local-applied', updatedAt: next.updatedAt };
    },

    // 确认保存：先 applyLocal，再调宿主保存；只有宿主明确成功才叫 confirmed。
    async saveConfirmed(mutator) {
      const applied = this.applyLocal(mutator);
      if (!host?.isAvailable?.()) return { ...applied, state: 'host-unavailable' };
      const r = await host.saveChatMetadata();
      if (r.state === 'confirmed') memoryDirty = false;
      return { ...applied, state: r.state, ...(r.error ? { error: r.error } : {}) };
    },

    isDirty() { return memoryDirty; },

    // 按世界书取 / 写子集：调用方不用自己拼键，避免各域各写一套保存逻辑。
    readWorldBook(worldBookId) {
      const data = readRaw();
      return data.byWorldBook[String(worldBookId)] ?? { points: [], lines: [], outlines: [], crossovers: [] };
    },
    applyWorldBook(worldBookId, patch) {
      return this.applyLocal((data) => {
        const prev = data.byWorldBook[String(worldBookId)] ?? { points: [], lines: [], outlines: [], crossovers: [] };
        data.byWorldBook[String(worldBookId)] = { ...prev, ...patch };
        return data;
      });
    },
  };
}
