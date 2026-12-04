// 角色资料模板字段清单（只含字段名，不含任何人物描写内容）
// 依据：用户提供的三本世界书实测
// - 充分版：秦若菲 4181 字、肖雨欣 3835 字、胡月媚 3297 字、姜雪见 3548 字、陈思思 4734 字
// - 简单版：陈梦瑶 1656 字、吴悠 1698 字、陆晓晴 1691 字、林乔儿 977 字
// - CWB 动态档案：02 本里的“动态-肖雨欣”等，字段形如 [档案类型] / [已知信息.0] / [剧情.0]

export const TEMPLATE_FULL = 'full';
export const TEMPLATE_SIMPLE = 'simple';
export const TEMPLATE_CWB = 'cwb';
export const TEMPLATE_UNKNOWN = 'unknown';

// 充分版顶层字段（按世界书中出现的顺序）
export const FULL_FIELDS = Object.freeze([
'姓名', '年龄', '身份', '背景环境', '角色等级', '核心设定', '外貌',
'性格', '动机', '背景经历', '与主角关系', '人际关系', '社交模式',
'剧情钩子', '行为规则', '语言', '角色扮演规则',
]);

// 充分版独有的大块（简单版故意没有，优化时不得以此判简单版“缺字段”）
export const FULL_ONLY_FIELDS = Object.freeze(['动机', '社交模式', '剧情钩子', '行为规则', '背景环境']);

// 简单版顶层字段
export const SIMPLE_FIELDS = Object.freeze([
'姓名', '年龄', '身份', '角色等级', '核心设定', '外貌',
'性格', '背景经历', '剧情功能', '欲望状态', '与主角关系',
'人际关系', '事后变化', '语言', '角色扮演规则',
]);

// 简单版独有的块（充分版没有）
export const SIMPLE_ONLY_FIELDS = Object.freeze(['剧情功能', '欲望状态', '事后变化']);

// CWB 动态档案的识别标记：内容以 [档案类型] 开头，或含 [已知信息. / [剧情. 字段
export const CWB_MARKERS = Object.freeze(['[档案类型]', '[已知信息.', '[未知信息.', '[剧情.']);

// 隐藏方向条目的触发 key：一个在正常聊天中几乎不可能出现的 token。
// 方向条目同时设 disable=true，双重保证不注入、不触发；插件只直接读世界书数据。
export const DIRECTION_KEY_TOKEN = '__slp-direction-9f3a7c2e__';
export const DIRECTION_COMMENT_PREFIX = '故事线规划-插件管理条目';

export function directionKeyFor(storylineId) {
return `${DIRECTION_KEY_TOKEN}:${String(storylineId)}`;
}
