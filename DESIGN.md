# 故事线规划（storyline-planner）v1.0 设计

> 新插件，不是原仓库的改版。原插件是 SillyTavern 插件「构画」（ST-SevenDaysCal v3.10.2，
> 源码 31,982 行，`index.js` 9,895 行）；本插件只借用它的原理——点/线/面 + 间，
> 其余按用户需求重新设计。原仓库 `~/workspace/sources/ST-SevenDaysCal/` 只读参考，
> 诊断见 `~/workspace/ST-SevenDaysCal-refactor-diagnosis.md`。
> v1.0 相对 v0.1：接通真实 LLM、自动生成线清单、完整 UI 面板、备份回退、
> 方向条目自动生成与读取回退、交叉 3+ 线与合流、轻量版其他模块、导入导出。
> §10 的 7 条未定项已全部收口（见 §10）。
> v1.0.1：初始化不再只认 jQuery，浮动按钮加紫色底色（深色主题可见）。
> v1.0.2：设置抽屉里注册“故事线规划”栏 + settings.html，第二个面板入口。
> v1.0.3：修“入口有了、点开没反应”（见 §13）。

## 0. 总览

服务对象：校园后宫角色卡，100+ 女主，多条故事线，主角赵冠宇。
每条故事线一本世界书，玩哪条只开那本。

v1.0 做到的事：

1. 点/线/面按世界书切分作用域，只显示已开世界书绑定的内容。
2. 交叉事件：两条及以上线的人同时参加同一个事件，共享结果，视角分开；可选合流一段。
3. 间：保留局外聊天，但按世界书过滤，接真实宿主 LLM 生成可应用的点/线/面卡片；
   生成不可用时降级为手动草稿模式，不假装已生成。
4. 优化/规划模式：开关切换，开着才能改角色资料；每本世界书一条隐藏方向条目，
   可按点线面自动生成草稿，用户确认后才写进世界书；写回前自动备份，可一键回退。
5. 自动生成线清单：读世界书自动识别主线与分支线（草稿，用户确认后才写入），
   手动“世界书 → 线”映射表可覆盖自动结果。
6. 轻量版其他模块：棱（小剧场）、坐标（收藏楼层）、记忆（每线一份摘要）、
   暗账（批注池）、轴/历法（共享校园日历）、时间旅行（快照）、导入导出。
7. 避开原插件的坑：入口只组装、宿主调用收敛、保存语义诚实、无打包。

不做（v1.0 明确不做）：移动端专项适配；自动把简单版升版（永远不做）；
不经用户确认的任何写回；脱离宿主的独立模型调用（不存任何 API key）。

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

存储根：`chatMetadata['storyline-planner']`，`{ version: 1, byWorldBook, bindings, optimizeMode,
backups, snapshots, mappings, theater, coordinates, memory, ledger, calendar, spaceHistory,
directionEntries }`，`byWorldBook[worldBookId] = { points, lines, outlines, crossovers }`。
见 `src/store.js`（v0.1 存档读到时自动补齐 v1.0 新增键，不丢已有数据）。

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
storylineIds: [A, B, ...], worldBookIds: [A, B, ...],   // v1.0：至少两条，不设上限
shared: { date, location, outcome, participants: [{ name, storylineId, role}]},
perspectives: { [storylineId]: { seen, unknown, attitudeChange }},
merge: { enabled: false, continuation: '' },           // v1.0 合流选项，默认关闭
createdAt}
```
- 共享事实只写一份：`shared`（时间、地点、**结果 outcome**、在场人物）是各线共用的唯一事实。
- 每条线各自的视角：`perspectives[A] / perspectives[B]`，写本线人物看到什么、
不知道什么、事后态度怎么变。视角可以不同，结果不能不同。
- 共享结果一致性：`checkSharedOutcomeConsistency()` 发现同一事件的多份记录
outcome 不同即报错。正常情况下插件只存一份，检查是防“复制多份后各自改”。
- 注入：`crossoverInjectionText(event, storylineId)` 只给本线视角 + 共享事实
（合流开启时再加合流后续），不给其他线的视角细节。
- 事件后默认各线各自继续走，从共享结果往下接；合流是可选的、按事件勾选的（见 §10-2）。

### 方向条目（direction entry，见 §5）

### 备份（backup）与快照（snapshot）
- 备份 `{ id, worldBookId, characterName, template, kind, originalContent, createdAt }`，
上限 50 份，超了删最旧的。见 `src/backup.js`。
- 快照 `{ id, label, createdAt, data }`，`data` 是整份存储数据的深拷贝，上限 20 张。
见 `src/snapshot.js`。

## 3. 交叉事件模型（续）

创建流程（v1.0 手动创建 + 自动检测候选）：

1. 手动：在交叉页填标题、参与的线（至少两条）、共享事实与各线视角；合流可选。
2. 自动检测：`detectCrossoverCandidates()` 扫已开世界书，找出重名人物、重名事件、
   同日期的点，列成候选（见 `src/detect.js`）；用户确认后才建成交叉事件。
3. 保存时校验：至少两条线、不重复、共享结果必填、参与者的 `storylineId` 必须在参与线里、
   合流开启时合流后续必填。
4. 各条线的点列表里都出现该事件（同一 id，不是复制多份）；改共享事实时各边同步变。

## 4. 间的作用域规则与 LLM 接入

- 间只读当前作用域：调用方先 `filterByScope` 再拼上下文，`src/space.js` 不做二次放宽。
- 间能生成可应用的卡片，种类只有三种：`point / line / outline`。
卡片自带 `worldBookId`，校验通过后才是 `draft`，应用时写回对应世界书的子集。
- 卡片应用不直接写存储、不调宿主：`applyCardToWorldBook()` 只返回待写入数据，
由调用方经 `store.applyWorldBook()` 落盘，避免间绕过存储门面。
- v1.0 接真实 LLM（见 `src/host.js#generate` 与 `src/prompts.js`）：
  - 优先 `getContext().generateQuietPrompt(prompt, false)`，即宿主已配好的模型，
    插件不写死模型名、不存任何 API key；其次试 `generateRaw`（单字符串参数，
    再试 `{ prompt }` 对象参数）；两者都没有 / 抛错 / 返回空时返回
    `{ ok:false, error, mode:'manual-draft' }`，UI 显示手动草稿模式并附提示词。
  - 提示词只含作用域过滤后的资料（点线面的标题/阶段/日期/结果）与角色包
    （姓名 / 身份 / 等级 / 模板字段名，不含描写内容）；输出合同要求只返回 JSON，
    解析用 `extractJsonBlock()`（先找 ```json 代码块，再找第一个完整 `{...}`）；
    line 接受 `{"lines":[...]}` 或直接一个线对象（可收敛的局部差异不拒整批）。
  - 生成结果永远是 draft，须经 `createCard` 校验、用户确认后才写回。
- 间的讨论历史按世界书分组存在 `store.spaceHistory`，不由 `space.js` 以外的地方写。

## 5. 优化/规划模式与隐藏条目

- 开关切换：`store.optimizeMode`。关着是正常玩（只读）；开着才能改角色资料、改方向条目。
UI 层必须拦截：开关关着时编辑入口不可点，不只靠提示。
- 改角色资料：先识别模板（见 §6），按原模板字段改（`applyOptimizeEdit`），改完出对照
（`diffFields`，只列变化字段）、先备份原条目、确认后经宿主 `saveWorldInfo` 写回。
简单版绝不升版：改本模板没有的字段直接拒绝。
- 隐藏方向条目：每本世界书一条，记录该故事线的发展方向。
内容：当前节点 / 下一步 / 节奏 / 目标 / 禁区 / 交叉共享事件。
生成器见 `src/optimize.js#buildDirectionEntry`（纯函数，不写世界书）与
`buildDirectionDraft`（按当前点线面生成草稿，不编造没有的字段）。
隐藏机制（双重）：
1. 条目 `disable: true`，宿主不注入；
2. `key` 用永不触发的 token `__slp-direction-9f3a7c2e__:<storylineId>`，
即使被启用也不会被关键词命中（测试：key 不出现在任何正常聊天文本里）。
插件只通过 `host.getWorldBookEntries()` / `loadWorldBookEntries()` 直接读原始条目
（可读到 disable 的条目），绝不走“注入后提示词”那条路。
`shouldInjectEntry()` 对方向条目永远返回 false。
在编辑器里条目标注“故事线规划-插件管理条目”，请勿手动删除或改 key。
注意：本条目在世界书编辑器列表里仍可见（灰显），“隐藏”指不注入主聊天、不触发，
不是在编辑器里彻底隐身——世界书 JSON 里存在的条目做不到后者。
- 方向条目由谁写：v1.0 可按点线面自动生成草稿（也可 AI 生成，见 `space.js`），
人工确认后才由 `host.ensureDirectionEntry()` 写进世界书。
- 读取回退检测（§10-5 收口，见 `host.js#ensureDirectionEntry` 与
`optimize.js#resolveDirectionEntryMode`）：
  1. 先按标准方案（disable:true）写，立刻重读验证；
  2. 重读找到了 → 方案 `direct`，继续用标准方案；
  3. 重读找不到 → 宿主可能过滤了 disable 条目，改用备用方案重写
     （`buildDirectionEntryFallback`：disable:false + 同一个永不触发 key），
     再重读确认；仍找不到时状态记为 `saved-unverified`，UI 提示用户去世界书
     编辑器里核对。生效方案记在 `store.directionEntries[worldBookId].mode`。
  注意：“重读找不到”也可能是“从未写过”，所以检测是“写一次、读一次、再决定”，
  不是“读不到就直接认定被过滤”。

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
`applyOptimizeEdit()` 收到本模板没有的字段直接拒绝（测试：简单版加“动机”失败）。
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
- 破坏性操作（删除、整体替换大纲、整本替换导入、恢复快照）必须走 `saveConfirmed`，
普通写入可走 `applyLocal`，但 UI 上要如实显示状态，不得把 `local-applied` 显示成“已保存”。
- 世界书条目写回（角色资料、方向条目）走 `host.saveWorldBookEntries()`（宿主
`saveWorldInfo`），成功与否按宿主是否抛错判断；写回前先备份原条目进 `store.backups`。

## 8. 自动生成线清单（v1.0 新增，见 src/autogen.js）

- 输入：一本世界书的原始条目（经 `host.loadWorldBookEntries` 读到）。
- 主线识别（优先级）：CWB 目录条目里的故事线名（例「CWB目录｜___故事线02 肖雨欣」
→ 主女主肖雨欣；肖雨欣等级只是 S，仍是主线）→ 第一个 SS/SSS → 等级最高者
（SSS > SS > S > A > B > C），同级取条目顺序在前者。
- 其他 SS/SSS 角色各得一条主等级分支线；配角按“剧情功能”里的功能类型各得一条分支线；
没有剧情功能的配角不自动成线（记入 skipped，可手动建线）。
- CWB 目录 / 动态档案、隐藏方向条目、非角色条目（无“姓名:”字段）一律跳过，
记入 skipped，绝不当成线。
- 手动“世界书 → 线”映射表（`store.mappings[worldBookId]`，面板里可编辑）：
`rename` 改名、`ignore` 跳过某角色、`lines` 追加显式指定的线；同名冲突时手动优先。
- 输出永远是草稿（`status:'draft'`，`needsConfirm:true`），点草稿每条线一个“开局”点，
线没有 `when` 时日期留空、标 `needsDate`，不编造日期；用户确认后才由
`plugin.confirmLineDrafts()` 经 `saveConfirmed` 写回。

## 9. 轻量版其他模块（v1.0 新增，全部按世界书切分）

| 模块 | 文件 | 轻量版做法 |
|---|---|---|
| 棱（小剧场） | `src/theater.js` | 按线生成短场景草稿（可 AI 生成、可手填）；`inject` 永远 false，不注入主聊天，不改点线面 |
| 坐标 | `src/coords.js` | 收藏楼层/标签 `{ worldBookId, lineId, floorId, label }`，按线分组，只收藏不改聊天 |
| 记忆 | `src/memory.js` | 每条线一份抽取式摘要（当前节点 + 线阶段 + 最近 3 个点 + 交叉事件标题）+ 可查的要点；不存全文、不做大记忆库 |
| 暗账 | `src/ledger.js` | 批注池 note / grab / reconcile，按线隔离；抓取只按线名关键词从最近聊天挑；对账只做去重 |
| 轴/历法 | `src/calendar.js` | 共享校园日历 `{ startDate, currentDate }`，各线共用同一天；日期检测支持 YYYY-MM-DD 与 “M月D日” |
| 时间旅行 | `src/snapshot.js` | 整份存储数据的快照，可恢复到某一张（恢复走 saveConfirmed） |
| 导入导出 | `src/io.js` | 按世界书导出/导入 JSON，含点线面 + 交叉 + 方向条目记录 + 轻量模块数据；merge 跳过冲突并报告，replace 整体替换（先自动拍快照） |

## 10. 未定项收口（v1.0 全部决定）

1. **线是自动生成还是手动映射？——两者都要，自动为主、手动覆盖。**
   默认自动读世界书生成（§8，主线按 SS/SSS 与目录故事线名识别，CWB 绝不当成线），
   出草稿、用户确认后才写入；同时保留手动“世界书 → 线”映射表（改名/跳过/追加），
   同名冲突时手动优先。理由：100+ 女主多线，纯手动建线工作量太大；但自动结果
   一定有错判（例如 08 本胡月媚 SS 与姜雪见 SSS 并存），所以必须能手动覆盖，
   且自动结果不直接写入。
2. **交叉后是否合流？——默认分开、可选合流。**
   默认事件后各线各自继续走，从共享结果往下接；用户可在事件上勾选“合流一段”，
   合流期间两条线共享同一段后续（`merge.continuation`，开启时必填）。
   理由：大多数交叉只是同场事件，合流是少数情况；默认合流会把两条线的后续绑死，
   改动成本太高。
3. **时间线是共享还是平行？——共享校园时间轴。**
   同一天就是同一天，交叉事件就是同日共享事件；平时各线共用同一条时间轴
   （`src/calendar.js` 只有一份日历）。理由：共享结果要求同一天是同一个校园里的
   同一天，否则“共享结果”无从谈起；平行时间线要另加“例外交汇”标注，
   复杂度与收益不成正比。
4. **除点线面/交叉/间外还要不要其他模块？——要，轻量版，全部按世界书切分。**
   见 §9：棱/坐标/记忆/暗账/轴历法/时间旅行/导入导出都要，但都做轻量版——
   不复制原插件的大记忆库、不做向量检索、不做自动全量抓取；每个模块都按
   世界书（或线）隔离，作用域规则与点线面一致。
5. **隐藏方向条目的宿主读取方式——写一次、读一次、再决定（见 §5）。**
   先按标准方案（disable:true）写，立刻重读；读到用标准方案，读不到改用备用方案
   （disable:false + 永不触发 key）重写并记录方案。检测逻辑在
   `host.ensureDirectionEntry`，纯判定在 `optimize.resolveDirectionEntryMode`。
   真机上仍需验证宿主到底过滤不（见 README 真机验证清单）。
6. **三条以上故事线交叉——支持，不设上限。**
   `storylineIds` 校验放宽为至少两条、不重复；视角按每条线各一份；合流后续仍为
   各线共享的一份。理由：用户已确认多线同场是真实需求，数据层本来就留了扩展点。
7. **方向条目的备份与回退——写回前自动备份，备份页可查看、一键回退。**
   任何写回世界书之前（角色资料、方向条目），先把原条目存进 `store.backups`
   （带时间、角色名、模板类型），上限 50 份；备份列表里可查看原文、可一键回退
   （回退经宿主写回）；破坏性操作（删除、整体替换大纲、整本替换导入、恢复快照）
   必须走 `saveConfirmed`。

## 11. 与原插件的对照：抄了什么原理，避了什么坑

| 方面 | 原插件（构画） | 本插件 v1.0 |
|---|---|---|
| 点/线/面 | 日程 / 事件线 / 大纲，存 chat_metadata | 同原理，但每条记录带 worldBookId，按世界书切分 |
| 间 | 局外聊天，可应用点/线/面卡片 | 同原理，加作用域过滤；v1.0 接宿主 LLM，不可用时手动草稿模式 |
| LLM 调用 | 自配 API（url/key）POST 到 `/api/backends/chat-completions/generate` | 走宿主已配好的模型（`generateQuietPrompt` 优先），不存 key |
| 世界书读写 | `loadWorldInfo` / `saveWorldInfo` 直接读写原始条目 | 同原理，代码自己写；方向条目加读取回退检测 |
| 线阶段 | 起线/延展/成形/收束/淡出五阶段 | 照抄（字段级借鉴，非代码复制） |
| 点类型 | main / hidden / bond | 照抄 |
| 入口 | `index.js` 9,895 行上帝模块 | 入口只组装，业务全在 `src/`，面板在 `src/ui/` |
| 宿主调用 | `getContext()` 159 处，16 个文件 | 唯一入口 `src/host.js`，业务域不碰宿主 |
| 保存 | `writeDataConfirmed` 返回 local-applied | 诚实命名：`applyLocal` / `saveConfirmed`，见 §7 |
| 构建 | Rolldown 打包，源码与 1.26 MB 产物双轨 | 无构建，manifest 的 js 直接指 `index.js`（ESM 源码加载） |
| 每域模板 | 每域一套 repository/schema/render，保存逻辑各写一套 | 借鉴分域，但校验与存储共用 `src/validate.js` + `src/store.js` |
| 交叉 | 无 | 新增，见 §3；v1.0 支持 3+ 线与合流 |
| 优化模式 / 隐藏条目 | 无 | 新增，见 §5；v1.0 有备份回退与读取回退 |
| 棱/坐标/暗账/记忆/轴 | 全量实现 | 轻量版，见 §9 |

## 12. 文件清单（v1.0）

```
manifest.json index.js style.css package.json DESIGN.md README.md
src/host.js src/scope.js src/store.js src/validate.js src/templates.js src/prompts.js
src/point.js src/lines.js src/outline.js src/crossover.js src/space.js src/optimize.js
src/autogen.js src/detect.js src/backup.js src/calendar.js src/theater.js src/coords.js
src/memory.js src/ledger.js src/snapshot.js src/io.js
src/ui/dom.js src/ui/panel.js src/ui/lists.js src/ui/crossover-ui.js src/ui/space-ui.js
src/ui/optimize-ui.js src/ui/direction-ui.js src/ui/backup-ui.js src/ui/extras-ui.js src/ui/io-ui.js
test/scope.test.js test/templates.test.js test/crossover.test.js test/store.test.js
test/autogen.test.js test/crossover3.test.js test/detect.test.js test/backup.test.js
test/io.test.js test/direction.test.js test/host-generate.test.js test/extras.test.js
test/browser-init.test.js
settings.html
```

## 13. 入口与点击流程（v1.0.3）

面板有两个入口，都通向同一个 `openPanel`：

1. **浮动按钮**：页面右下角紫色「故事线」按钮（`#slp-fab`），点一下打开、再点收起。
2. **设置抽屉**：酒馆设置抽屉 `#extensions_settings` 里的「故事线规划」栏
   （`.slp-settings-section`），点标题展开，点「打开故事线面板」按钮打开。
   这一栏有两条来源——`index.js` 的 `registerSettingsSection` 注入，
   和 ST 载入 `settings.html`——两边用同一个类名标记去重，只留一个。

v1.0.3 之前“点开没反应”的四个根因（都在模拟酒馆 DOM 里复现过，见
`test/browser-init.test.js` 的注释）：

1. `settings.html` 的按钮用内联 `onclick`，宿主载入设置抽屉时可能剥掉/不执行。
   修：按钮只带 `.slp-settings-open-btn` 类，不用内联 onclick。
2. JS 注入的设置栏完全没有自己的折叠处理，点标题展开全靠宿主抽屉处理器——
   宿主只在抽屉初次加载时绑定，后注入的栏点标题没反应，里面的按钮根本点不到。
   修：`installSettingsDelegation` 在 document 级装一次委托，折叠用内联 style
   切换（不依赖宿主的绑定时机和 `.open` 类约定），同时覆盖 JS 注入的栏和
   settings.html 载入的栏。
3. `init` 里 `if (#slp-fab 已存在) return` 会跳过后面的 `registerSettingsSection`。
   修：浮动按钮挂载改成幂等的 `ensureFloatingButton`，已存在就返回 true，
   不再提前 return；`__slpInitialized` 守卫只在插件创建成功后才置位，
   创建失败时延迟重试还能再试。
4. `openPanel` 在 `#slp-root` 不存在时静默返回，`mountPanel` 抛错时没有任何可见反馈。
   修：root 不存在就现场创建；挂载失败时在容器里显示错误文字并写 console.error。
   延迟重试（1.5 秒 / 5 秒）改调幂等的 ensure 函数，不再调被守卫挡掉的 init。

验证：`test/browser-init.test.js` 用 jsdom 模拟 ST 页面（无 jQuery / 有 jQuery 两种），
把 `index.js` 当 ES 模块真实加载执行，用真实 DOM click 事件点每一条入口
（浮动按钮、设置栏标题、设置栏按钮、settings.html 按钮），并覆盖宿主 context
为 null 时点开面板不报错。jsdom 只用于测试，不进生产代码、不进 package.json。
