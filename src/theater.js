// 棱（小剧场，轻量版）：按线生成短场景草稿。
// 规则：小剧场只存在于插件面板里，不注入主聊天（inject 永远 false），
// 不改动任何点/线/面；生成走 host.generate()，不可用时只留手动草稿。

import { fail, succeed, newId, nowIso} from './validate.js';

export const THEATER_INJECT = false;

export function createTheaterDraft({ worldBookId, lineId, lineName, characters = [], title = '', scene = ''} = {}) {
if (!worldBookId ||!lineId) return fail(['小剧场需要 worldBookId 与 lineId']);
return succeed({
id: newId('theater'),
worldBookId: String(worldBookId),
lineId: String(lineId),
lineName: String(lineName?? ''),
characters: [...characters],
title: String(title?? ''),
scene: String(scene?? ''),
status: 'draft',
inject: THEATER_INJECT, // 永远 false：小剧场不注入主聊天
createdAt: nowIso(),
});
}

export function theaterText(draft) {
  if (!draft) return '';
  const head = '小剧场 ' + (draft.title || draft.lineName || '');
  return [head, draft.scene].filter(Boolean).join('\n');
}
