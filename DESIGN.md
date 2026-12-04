# 故事线规划（storyline-planner）v0.1 设计

> 新插件，不是原仓库的改版。原插件是 SillyTavern 插件「构画」（ST-SevenDaysCal v3.10.2，
> 源码 31,982 行，`index.js` 9,895 行）；本插件只借用它的原理——点/线/面 + 间，
> 其余按用户需求重新设计。原仓库 `~/workspace/sources/ST-SevenDaysCal/` 只读参考，
> 诊断见 `~/workspace/ST-SevenDaysCal-refactor-diagnosis.md`。

## 0. 总览

服务对象：校园后宫角色卡，100+ 女主，多条故事线，主角赵冠宇。
每条故事线一本世界书，玩哪条只开那本。

v0.1 只做五件事：

1. 点/线/面按世界书切分作用域，只显示已开世界书绑定的内容。
2. 交叉事件：两条线的人同时参加同一个事件，共享结果，视角分开。
3. 间：保留局外聊天，但按世界书过滤，能生成可应用的点/线/面卡片。
4. 优化/规划模式：开关切换，开着才能改角色资料；每本世界书一条隐藏方向条目。
5. 避开原插件的坑：入口只组装、宿主调用收敛、保存语义诚实、无打包。

不做（v0.1 明确不做）：真实 LLM 调用、自动生成点/线、棱/坐标/暗账/记忆、
时间旅行、导入导出、移动端专项适配。这些留给 v0.2+。

## 1. 作用域模型：世界书 → 故事线 → 点线面

```
世界书（SillyTavern World Book / Lorebook）
│ 一本 = 一条故事线
▼
故事线 { worldBookId, storylineId, storylineName, enabled: { point, line, outline, space, crossover}}
│ 每条故事线自带一套
▼
点（日程） / 线（事件线） / 面（大纲） / 交叉事件
```

- 故事线 id 默认就是世界书 id；只有用户在绑定表里显式改名时才用绑定名。
绑定表存在存储里（`bindings[worldBookId]`），不写死在代码里。
- 每条点/线/面/交叉记录都带 `worldBookId`（归属不可通过更新改到另一条线；
要改归属请删了重建，见 `src/point.js` / `src/lines.js`）。
- 解析流程：`host.getOpenWorldBooks()` → `scope.resolveScope()` →
`scope.filterByScope()` → 按世界书分组显示 → `scope.buildInjectionText()` 只注入已过滤的资料。
- 规则（已确认）：
- 只显示绑定到当前已开世界书的点线面；没开的隐藏、不删除。
- 开多本就都显示，按世界书分组；一本都没开时作用域为空，**绝不回退到显示全部**。
- 未绑定记录（既无 `worldBookId` 又无 `storylineId`）一律隐藏。
- 每本世界书可单独开关点/线/面/间/交叉，默认全开。
- 例子（用户提供的三本世界书）：
- `11______1.json` = 秦若菲线，主角秦若菲（SS），配角陈梦瑶（A）、吴悠（B）。
- `02______4.json` = 故事线 02 肖雨欣线，主角肖雨欣，配角赵思琪、夏樱、陆晓晴、陈思思。
- `08.json` = 胡月媚线（舞蹈 / 桃李杯），主角胡月媚（SS），配角林乔儿（A）、姜雪见（SSS）。
- CWB 目录 / 自动档案条目不是故事线，作用域解析时不计入。

## 2. 数据模型

存储根：`chatMetadata['storyline-planner']`，`{ version: 1, byWorldBook, bindings, optimizeMode}`，
`byWorldBook[worldBookId] = { points, lines, outlines, crossovers}`。见 `src/store.js`。

### 点（point）
`{ id, worldBookId, storylineId, date, title, description, type, characters, createdAt}`
`type` 只能是 `main / hidden / bond`（主线 / 暗线 / 关系），沿用原插件三分法。
校验见 `src/point.js`，纯函数。

### 线（line）
`{ id, worldBookId, storylineId, name, stage, when, description, next, locked, characters, createdAt}`
`name` 不超过 10 字；`stage` 只能是 `起线 / 延展 / 成形 / 收束 / 淡出`（原插件五阶段）。
`locked=true` 为人工锁线：不可改名、不可改归属、不可被生成结果覆盖；只能改
`stage / description / next`。见 `src/lines.js`。

### 面（outline）
`{ id, worldBookId, storylineId, title, nodes[], currentNodeIndex, updatedAt}`
节点 `{ title, type, relatedLines, result, scene}`。正式稿只有一份；
间里生成的面方案必须整体替换正式稿（`replaceOutline`），不能只改半份。

### 交叉事件（crossover）——新增，原插件没有
```
{ id, title,
storylineIds: [A, B], worldBookIds: [A, B],
shared: { date, location, outcome, participants: [{ name, storylineId, role}]},
perspectives: { [storylineId]: { seen, unknown, attitudeChange}},
createdAt}
```
- 共享事实只写一份：`shared`（时间、地点、**结果 outcome**、在场人物）是两条线共用的唯一事实。
- 每条线各自的视角：`perspectives[A] / perspectives[B]`，写本线人物看到什么、
不知道什么、事后态度怎么变。视角可以不同，结果不能不同。
- 共享结果一致性：`checkSharedOutcomeConsistency()` 发现同一事件的两份记录
outcome 不同即报错。正常情况下插件只存一份，检查是防“复制两份后各自改”。
- 注入：`crossoverInjectionText(event, storylineId)` 只给本线视角 + 共享事实，
不给另一条线的视角细节。
- 事件后两条线默认各自继续走，从共享结果往下接（见 §7 未定项：合流分支）。

### 方向条目（direction entry，见 §5）

## 3. 交叉事件模型（续）

创建流程（v0.1 手动创建，自动检测留 v0.2）：

1. 在 A 线选一个点（或新建一个点），标记为“交叉事件”，选 B 线为另一方。
2. 填共享事实（日期、地点、结果、在场人物及各自角色），两条线共用一份。
3. 各填本线视角（所见 / 未知 / 态度变化）。
4. 保存时校验：必须恰好两条线、共享结果必填、参与者的 `storylineId` 必须在两条线里。
5. 两条线的点列表里都出现该事件（同一 id，不是复制两份）；改共享事实时两边同步变。

## 4. 间的作用域规则

- 间只读当前作用域：调用方先 `filterByScope` 再拼上下文，`src/space.js` 不做二次放宽。
- 间能生成可应用的卡片，种类只有三种：`point / line / outline`。
卡片自带 `worldBookId`，校验通过后才是 `draft`，应用时写回对应世界书的子集。
- 卡片应用不直接写存储、不调宿主：`applyCardToWorldBook()` 只返回待写入数据，
由调用方经 `store.applyWorldBook()` 落盘，避免间绕过存储门面。
- v0.1 不接真实 LLM：`buildSpaceContext()` 只拼“可读资料包”，
生成卡片的提示词与 LLM 调用在 v0.2 接宿主生成接口。
- 其他模块（刻度、菜单、棱、坐标等）v0.1 不做，间里也不出它们的卡。

## 5. 优化/规划模式与隐藏条目

- 开关切换：`store.optimizeMode`。关着是正常玩（只读）；开着才能改角色资料、改方向条目。
UI 层必须拦截：开关关着时编辑入口不可点，不只靠提示。
- 改角色资料：先识别模板（见 §6），按原模板字段改，改完出对照、确认后写回世界书；
写回前备份原条目，改坏可回退（备份机制在 v0.2 落地，v0.1 先保留原内容在存储外、不覆盖）。
- 隐藏方向条目：每本世界书一条，记录该故事线的发展方向。
内容：当前节点 / 下一步 / 节奏 / 目标 / 禁区 / 交叉共享事件。
生成器见 `src/optimize.js#buildDirectionEntry`（纯函数，不写世界书）。
隐藏机制（双重）：
1. 条目 `disable: true`，宿主不注入；
2. `key` 用永不触发的 token `__slp-direction-9f3a7c2e__:<storylineId>`，
即使被启用也不会被关键词命中（测试：key 不出现在任何正常聊天文本里）。
插件只通过 `host.getWorldBookEntries()` 直接读原始条目（可读到 disable 的条目），
绝不走“注入后提示词”那条路。`shouldInjectEntry()` 对方向条目永远返回 false。
在编辑器里条目标注“故事线规划-插件管理条目”，请勿手动删除或改 key。
注意：本条目在世界书编辑器列表里仍可见（灰显），“隐藏”指不注入主聊天、不触发，
不是在编辑器里彻底隐身——世界书 JSON 里存在的条目做不到后者。
- 方向条目由谁写：v0.1 手动填写 / 插件按点线面生成草稿后人工确认；全自动生成留 v0.2。

## 6. 模板识别规则（充分 / 简单 / CWB）

实测（用户提供的三本世界书）：

| 模板 | 字数 | 例子 | 顶层字段 |
|---|---|---|---|
| 充分版 full | ~3,300–4,700 | 秦若菲、肖雨欣、胡月媚、姜雪见 | 姓名/年龄/身份/背景环境/角色等级/核心设定/外貌/性格/**动机**/背景经历/与主角关系/人际关系/**社交模式**/**剧情钩子**/**行为规则**/语言/角色扮演规则 |
| 简单版 simple | ~980–1,700 | 陈梦瑶、吴悠、陆晓晴、林乔儿 | 姓名/年龄/身份/角色等级/核心设定/外貌/性格/背景经历/**剧情功能**/欲望状态/与主角关系/人际关系/事后变化/语言/角色扮演规则 |
| CWB 动态档案 cwb | 不定 | 02 本“动态-肖雨欣” | `[档案类型] / [已知信息.0] / [未知信息.0] / [剧情.0]` 等 |

判定条件（`src/optimize.js#detectTemplate`，按字段名识别，不读人物描写内容）：

- 含 `[档案类型]` 或 `[已知信息.` / `[剧情.` → `cwb`，**直接跳过不优化**。
- 含“动机”且含“剧情钩子”且含“行为规则” → `full`。
- 含“剧情功能”且不含“动机 / 剧情钩子 / 行为规则” → `simple`。
- 其他 → `unknown`，优化前必须人工确认模板，不得自动升版、不得自动补字段。

优化规则（用户已确认，简单版是故意的）：

- 先识别模板，再按**本模板自己的字段清单**检查：简单版缺“动机 / 剧情钩子 /
行为规则”不是问题，`checkTemplateFields()` 不计入。
- 简单版不自动升版为充分版；充分版不自动降版。升版只能由用户显式操作。
- 字段清单见 `src/templates.js`（`FULL_FIELDS / SIMPLE_FIELDS / FULL_ONLY_FIELDS / SIMPLE_ONLY_FIELDS`）。

## 7. 保存语义（诚实命名）

避开原插件的坑（诊断 §5.2 / §6 R3）：原插件 `writeDataConfirmed` 返回的只是
`local-applied`（本地已应用，未确认落盘），名字却叫 Confirmed，保存抛错也返回成功。

本插件：

- `store.applyLocal(mutator)`：只应用到内存 live 内容，返回 `{ state: 'local-applied'}`，
绝不叫 confirmed。
- `store.saveConfirmed(mutator)`：先 `applyLocal`，再调宿主保存；宿主明确返回成功标记
才返回 `{ state: 'confirmed'}`，否则返回 `local-applied / save-failed / host-unavailable`。
宿主内部磁盘错误插件侧不可观测，`host.js` 对此有注释，不夸大保证。
- 宿主不可用时（测试 / 脱离酒馆）用内存兜底，行为与上面一致，只是永远到不了 confirmed。
- 破坏性操作（删除、整体替换大纲）必须走 `saveConfirmed`，普通写入可走 `applyLocal`，
但 UI 上要如实显示状态，不得把 `local-applied` 显示成“已保存”。

## 8. 与原插件的对照：抄了什么原理，避了什么坑

| 方面 | 原插件（构画） | 本插件 v0.1 |
|---|---|---|
| 点/线/面 | 日程 / 事件线 / 大纲，存 chat_metadata | 同原理，但每条记录带 worldBookId，按世界书切分 |
| 间 | 局外聊天，可应用点/线/面卡片 | 同原理，加作用域过滤；v0.1 不接 LLM |
| 线阶段 | 起线/延展/成形/收束/淡出五阶段 | 照抄（字段级借鉴，非代码复制） |
| 点类型 | main / hidden / bond | 照抄 |
| 入口 | `index.js` 9,895 行上帝模块 | 入口只组装，<200 行，业务全在 `src/` |
| 宿主调用 | `getContext()` 159 处，16 个文件 | 唯一入口 `src/host.js`，业务域不碰宿主 |
| 保存 | `writeDataConfirmed` 返回 local-applied | 诚实命名：`applyLocal` / `saveConfirmed`，见 §7 |
| 构建 | Rolldown 打包，源码与 1.26 MB 产物双轨 | 无构建，manifest 的 js 直接指 `index.js`（ESM 源码加载） |
| 每域模板 | 每域一套 repository/schema/render，保存逻辑各写一套 | 借鉴分域，但校验与存储共用 `src/validate.js` + `src/store.js` |
| 交叉 | 无 | 新增，见 §3 |
| 优化模式 / 隐藏条目 | 无 | 新增，见 §5 |

## 9. 文件清单（v0.1）

```
manifest.json index.js style.css package.json DESIGN.md README.md
src/host.js src/scope.js src/store.js src/validate.js src/templates.js
src/point.js src/lines.js src/outline.js src/crossover.js src/space.js src/optimize.js
test/scope.test.js test/templates.test.js test/crossover.test.js test/store.test.js
```

## 10. 未定项清单

1. **线是自动生成还是手动映射？** v0.1 只提供手动创建/绑定的数据层；
自动读世界书生成线清单（按 SS/SSS 主女主或目录里的故事线名）还是手动配
“世界书 → 线”映射表，未定。自动生成时不得把 CWB 档案当成线。
2. **交叉后是否合流？** v0.1 默认事件后两条线各自继续走，从共享结果往下接；
合流分支（之后一段剧情两条线一起演）未定，数据层已留 `storylineIds` 扩展点。
3. **时间线是共享还是平行？** 交叉事件默认同一天是同一个校园里的同一天
（否则共享结果无从谈起）；平时各线是否共享同一条时间轴，未定。
若为平行，交叉事件需显式标注“例外交汇”。
4. **除点线面/交叉/间外还要不要其他模块？** 棱（小剧场）、坐标（收藏楼层）、
暗账、记忆、轴/历法，原插件都有；新插件 v0.1 不做，是否要、要哪些、是否也按
世界书切分，未定。
5. **隐藏方向条目的宿主读取方式**：v0.1 设计为经 `getWorldBookEntries` 直接读原始条目；
真机上若宿主过滤掉 disable 的条目，需改用“key 永不触发 + disable=false”的
备用方案，待真机验证。
6. **三条以上故事线交叉**：v0.1 只支持恰好两条；三条同场需放宽 `storylineIds` 校验，未定。
7. **方向条目的备份与回退**：v0.1 只约定“写回前备份”，备份存储位置与回退 UI 未定。
