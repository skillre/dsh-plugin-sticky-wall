# 便签墙 · 关联画布与预览交互：设计与实施计划

> **状态**：设计定稿；0.11.1 / 0.12.0 / 0.13.0 已实现并推送 tag；0.14.0 鼠标连线模式完成（本地待发布）
> **依据**：0.11.0 源码与运行时（2026-12-07）
> **目标版本**：0.11.1（预览交互）/ 0.12.0（关联核心）/ 0.13.0（布局与打磨）/ 0.14.0（鼠标连线的可发现性）
> **已决议**：
> 1. 点击便签时默认高亮 **1 跳邻居**；不默认整条连通分量。
> 2. 当前版本先做**无向**关联；方向与关系类型的字段只预留，不暴露 UI。
> 3. 按 0.11.1 / 0.12.0 / 0.13.0 三组拆版，不合并发布。
>
> 本文是实现与验收的唯一口径。实现与本文冲突时，先改本文，再改代码。
> 本文件是仓库内部文档，不随 npm 包发布（`package.json#files` 不含它）。

---

## 1. 目标

### 1.1 三个用户需求（原话）

1. 做成类似无限画布的能力：能够手动连线或通过 Agent 操作，把不同便签关联起来；视觉上能看到连接线；点击某一便签时高亮相关便签与连线、淡化其他无关联便签。同时优化布局设计、便签的散落设计、交互体验。
2. 在预览状态下，双击预览中的内容，直接进入编辑模式。
3. 单独的预览按钮统一放到右下角。

### 1.2 用户可验收的行为

- 从一张便签拖线到另一张，松手后出现连接线；重启 DSH、换窗口打开，线还在。
- 点击一张有邻居的便签：它自己和直接邻居、相关连线高亮，其余便签与连线淡化；点空白恢复。
- 点击一张**没有任何关联**的便签：只出现选中环，**不淡化整墙**。
- 对 Agent 说「把 A 和 B 关联起来」会调用 `sticky_wall` 的 `link`；说「A 关联了哪些」能通过 `links` / `read` 拿到标题级结果。
- 打开已有便签先看到渲染后的正文；双击正文直接进入编辑，光标还在原来的位置。
- 编辑态右下角有「预览」，预览态右下角有「编辑」，头部不再出现这些按钮。
- 删除一张便签后，它的连线一并消失；归档便签的连线保留，但在归档隐藏时不画。
- 旧版本（0.11.x）打开新墙不会坏；新版本打开旧墙不需要迁移。

### 1.3 非目标（刻意不做）

- 不做知识库：不做正文 backlink、双链引用、标签层级、关系类型体系。
- 不做常驻力导向布局；不因为"建立了关联"自动搬动便签。
- 不在 0.12 做箭头、关系标签编辑、连线样式编辑；数据可预留。
- 不把关系写进便签的 `.md`（见 3.1 的决策理由）。
- 不新增依赖、不新增 DSH 服务依赖；本功能不需要新的 DSH API。

---

### 1.4 0.14.0：鼠标连线模式

### 问题

0.12.0 已经有「拖连接点建边」，0.13.0 还加了 `Shift + 拖动卡片` 与选择器，但连接点是卡片右缘一个 22px 的按钮，且默认 `opacity: 0`，只有悬停才出现。实际使用中它读起来像装饰，用户最自然的手势——按住一张便签拖到另一张——执行的是**移动卡片**。功能存在，但不可发现；用户因此提出「要支持鼠标连线的方式关联」。

### 决策

不做成"整墙默认都是连线"：那会让移动卡片失效。增加一个显式的**连线模式**，并在模式外仍保留连接点/`Shift + 拖动`/选择器三条路径。

| 项 | 行为 |
|---|---|
| 入口 | 画布 dock 的链条图标（`aria-label=连线模式`，`aria-pressed`），位于整理按钮之后 |
| 模式内 | 从**卡片任意位置**按下即开始拉线；整张卡片显示 crosshair；连接点保持全亮 |
| 拉线过程 | 复用 0.12 的 pointer loop：虚线橡皮筋、目标卡片 `data-link-target` 环、松手建边；不产生 React 每帧渲染 |
| 提示 | dock 上方浮动提示条「从任意便签拖到另一张即可连线 · Esc 退出」；提示条自带「退出」按钮 |
| 退出 | `Esc`（仅在没有打开便签纸/选择器时），或点提示条「退出」，或再点 dock 按钮；切到网格/列表自动退出 |
| 模式外 | 行为完全不变：拖卡片移动、拖连接点建边、`Shift + 拖动`建边、点连接点开选择器 |
| 连接点 | 默认 `opacity .32`（不再是 0），悬停/聚焦为 1；连线模式下始终为 1 |

### 不变量

- 不新增请求字段、不修改 `links.json`、不修改 Host；纯客户端交互。
- 连线模式走同一条 pointer loop，拖线期间不 `setState`；目标环仍直接写 DOM。
- 提示条在 `.skw-canvas` 内，`pointerdown` 必须 `stopPropagation`，否则「退出」按钮会顺带触发画布平移。
- `Esc` 的逻辑顺序：先取消进行中的拉线，再退出连线模式；有 sheet 打开时不抢 `Esc`。
- 模式只属于画布；离开画布时清掉，避免回到画布后误把拖卡片当拉线。

### 验收

- 单元：点 dock 进入模式后，从卡片 body（不是连接点）pointerdown/move/up 能建边，且卡片没有 `data-dragging`；`Esc` 能退出并移除提示条。
- 真实浏览器：进入模式后从可见卡片 body 拖到另一张，曲线数 +1，提示条仍在；点「退出」后 `data-link-mode` 与提示条消失。
- `npm run check` 全绿；真实浏览器 UI 检查全部通过。

---

## 2. 现状与约束

| 现有事实 | 对本功能的硬约束 |
|---|---|
| 磁盘是唯一真相：一张便签一个 `.md`；每次请求重新读盘 | 关系数据必须可被外部编辑、可被轮询发现；不能做内存缓存 |
| `revision` 是 `.md` 目录指纹（`fingerprintOf()`，`src/store.ts`） | 关系若存独立文件，**必须并进指纹**；否则前台 4 秒轮询永远看不到关系变化 |
| 没有服务端推送；`list` 返回快照，`revision` 只做便宜比对 | 关系必须随 `list` 一次返回，不能另开请求，否则会出现"便签新了、线旧了" |
| 画布是零尺寸 `.skw-world` 上一次 `translate3d(pan) scale(zoom)`；卡片 `left/top + rotate()`；拖动与缩放逐帧写 DOM，不进 React | 线必须画在 world 坐标系里；拖动中不能靠 React 每帧重算整张图 |
| 卡片高度是 `estimateHeight()` 的文字行数估算，渲染盒子被强制成该高度 | 端点只能用估算盒计算，不能量 DOM 实际高度 |
| 卡片有 ±12° 倾角（整理后 ±3.4°） | 端点要按**旋转矩形**裁切，不能连中心点 |
| 卡片 `pointerdown` 即拖拽；空白 `pointerdown` 即平移；卡片 `overflow: hidden` | 新增选中/拖线必须重排指针优先级；卡片边缘的连接点**只能画在卡片内部**，悬挂在外侧会被裁掉 |
| Composer 已有 reader/writer 两态；编辑器隐藏时保持挂载，`hidden → false` 自动恢复焦点（`src/client/editor.tsx` 的 `wasHidden` 效果） | 双击进编辑几乎零成本：`setPreview(false)` 即可 |
| footer 右侧 `padding-right: 30px` 已避开 22px 的 resize 握把（`src/client/styles.ts`） | 预览按钮移到 footer 右下不会压住握把 |
| README 目前把「没有分组、图层、连线或吸附对齐」写入已知限制 | 三个版本的 README / README.en / CHANGELOG 必须同步更新；这是定位扩展，不是补丁 |
| 测试是 jsdom + 真实 pointer 事件辅助函数；`npm run check` = typecheck + test + pack:check | 新交互要能用 DOM 事件驱动测试；不能引入浏览器专属 API 作为测试前提 |

---

## 3. 数据模型：`links.json`

### 3.1 方案选择

| 方案 | 做法 | 结论 |
|---|---|---|
| A. 写在便签 frontmatter（`links: [id]`） | 关系作为单张便签的属性 | **否决**。关系天然双向，而文件只能单边持有：写 A 还是 B？两边都写需要双文件同步（竞态、半成功）；只写一边则 `read B` 看不到关系。0.11.x 会把 `links` 当 unknown 字段保留，但数组在 `extra` 重序列化时会被加引号，降级再升级有格式风险 |
| B. 墙面级 `links.json` | 便签目录里一个 JSON 索引，记录所有边 | **采用**。关系是画布对象而不是便签属性，语义正确；单点增删、天然对称；可放 label / 方向 / 样式；旧版本完全不认识这个文件，降级安全；`read` 与 backlink 只需读一个小文件 |
| C. 正文 `[[id]]` wikilink | 解析正文里的链接 | **否决**。与「速记板不是知识库」冲突；手动拖线不会产生正文；解析器、渲染、编辑都要改，反而最重 |

一句话：**便签是内容，关联是画布。**

### 3.2 文件位置与格式

位置：`notesDir/links.json`（与 `.md` 同级）。不存在 = 空图，不主动创建空文件。

```json
{
  "version": 1,
  "links": [
    { "from": "<note-id>", "to": "<note-id>", "label": "" }
  ]
}
```

- `version`：格式版本。当前只认 `1`；读到更高版本时按空图处理并挂 `linksError`，**绝不覆盖原文件**。
- `links`：边数组。`label` 可选，空串等价于没有；v1 只读展示，不提供编辑（Agent 可写）。
- 序列化稳定：按无向边的规范键排序后输出，同一份图永远产出同样字节，避免无意义 mtime 变化。

### 3.3 不变量

1. `links.json` 是关系的唯一真源；任何 `.md` 都不写关系字段。
2. 无向语义下，同一对便签只允许一条边；`from` / `to` 保留书写方向（为将来的箭头留位），不影响语义。
3. 边的两个端点必须是存在的便签 id（可以是归档）；悬空边**读取时过滤**，不自动写回。
4. 关系的增删**不改变便签的 `updatedAt`**，不影响「按更新」排序，也不写任何 `.md` 文件。
5. 关系的写入原子、串行；读取 fail-soft，损坏的关系数据不拖垮整面墙。
6. `revision` 必须覆盖 `links.json`；它的值与便签目录指纹合成，且永不为 0。

### 3.4 限额（写进 `LIMITS`）

| 键 | 值 | 说明 |
|---|---|---|
| `links` | 2000 | 一面墙的边总数 |
| `linksPerNote` | 64 | 单张便签的度数上限 |
| `linkLabel` | 80 | label 字符数 |
| `linksFileBytes` | 1 MiB | 超过则跳过读取，不交给 JSON 解析器 |

超限不静默截断：返回稳定错误码，UI 显示可行动的错误文案。

### 3.5 写入与损坏兜底

- 写入沿用便签的「同目录临时文件 + `rename`」原子写；临时文件名不以 `.md` 结尾，崩溃残留不会被当成便签。
- 读取前先 `lstat`：超限直接拒绝读；`ENOENT` 视为空图。
- JSON 解析失败、结构非法、版本更新：可用的边照常返回，并附 `linksError`（稳定短码：`malformed` / `newer-version` / `oversized` / `unreadable` / `too-many`），日志只报一次；**不覆盖原文件**。前四种状态下写入一律拒绝（`links-unreadable`），用户修复或移除文件后才能继续改关联；`too-many` 是读取截断标记，新建会撞总量上限（`link-limit`），unlink 仍可把墙减回限额内。
- 空 `links: []` 合法。

### 3.6 revision 指纹

`snapshot()` 与 `revision()` 都必须包含 `links.json` 的元数据（`name/size/mtimeMs/ctimeMs/ino`），与便签文件一起喂给 `fingerprintOf()`：

```ts
const files = await this.scan()                 // 只含 .md，保持现有语义
const linksFile = await this.statLinksFile()    // ScannedFile | null
const fingerprint = fingerprintOf(
  linksFile === null ? files : [...files, linksFile].sort(byName),
)
```

注意：

- `scan()` 不能把 `links.json` 当便签；`idOfFile()` 已经只认 `<id>.md`，需要回归测试锁住这一点。
- `snapshot` 内部读完关系后，用**同一次** `lstat` 得到的结果参与指纹，避免一次请求里"内容与指纹来自两个时刻"。跨请求的竞态由下一次轮询兜底，与现有便签语义一致。
- `snapshot()` 返回 `links`；`list` 路由原样透传。

### 3.7 删除剪枝与悬空边

- `remove` / `clearArchived` 删除文件成功后，从 `links.json` 中去掉以被删 id 为端点的边；索引变化一次写一次。
- 剪枝写失败**不让删除请求失败**：记日志，悬空边由后续读取过滤。下次任何关系写入会顺带清掉它们。
- 归档**不剪枝**：归档便签的文件还在，恢复后线应回来；只是默认视图不画。
- 读取时按「目录里存在的 id 集合」过滤；这个集合由 `scan()` 得到，包含归档便签，不包含被跳过的超大/损坏文件。

### 3.8 并发

- 所有关系写操作走 store 现有的 mutation chain，与便签写入串行。
- 两个 DSH 实例指向同一目录时，`links.json` 仍是最后写入者胜（和便签整文件写入的语义一致）；README 已有的警告扩展到 `links.json`。
- 外部手改 `links.json` 是允许的：revision 会变，前台下次轮询重新读取；结构错误时 fail-soft。

### 3.9 升级 / 降级兼容

| 场景 | 行为 |
|---|---|
| 0.11.x 读新目录 | `links.json` 不是 `.md`，被 `scan()` 忽略；便签完全正常 |
| 0.12+ 读旧目录 | 没有 `links.json` = 空图；不迁移、不写文件 |
| 旧版本写了便签后再升级 | 便签格式未变（没有新 frontmatter 字段），关系不受影响 |
| 0.12+ 降级到旧版本再升回 | `links.json` 原样保留；旧版本不会碰它 |
| 归档便签的关系 | 保留；默认视图不画，恢复归档后重新出现 |

---

## 4. 协议与 Host 接口

### 4.1 共享类型（`src/types.ts`）

```ts
/** 一条无向关联；from/to 保留书写方向，v1 不渲染箭头。 */
export interface Link {
  from: string
  to: string
  /** 可选备注；v1 只展示，不提供编辑。 */
  label?: string
}

export interface WallSnapshot {
  notes: Note[]
  counts: WallCounts
  links: Link[]
  /** 关系文件读取失败时的稳定短码；正常时不存在。 */
  linksError?: string
  revision: number
  notesDir: string
  domain: { name: string; version: number }
}

export type WallRequest =
  | { action: 'link'; from: string; to: string; label?: string }
  | { action: 'unlink'; from: string; to: string }
  | /* 现有 action 不变 */

export interface LinkResult { action: 'link'; link: Link }
export interface UnlinkResult { action: 'unlink'; removed: boolean }
```

`domain.version` 从 `2` 升到 `3`（快照形状有新增字段）；客户端不依赖版本号做硬拒绝。

### 4.2 Transport（`src/transport.ts`）

- `requestSchema` 增加两个 `.strict()` 分支；`from`/`to` 用现有 id 规则（1–128，仅 `[A-Za-z0-9_-]`）；`label` 上限 `LIMITS.linkLabel`。
- `dispatch` 增加：
  - `link` → `{ action: 'link', link: await actions.link(...) }`
  - `unlink` → `{ action: 'unlink', removed: await actions.unlink(...) }`
- `WallActions` 增加 `link(from, to, label?)`、`unlink(from, to)`。
- 错误码（沿用 `sticky-wall/` 前缀）：
  - `link-self`：自环
  - `link-limit`：总数或单便签度数超限
  - `not-found`：端点不存在（复用）
  - `bad-request`：结构/长度非法（现有）

### 4.3 Store（`src/store.ts`）

新增（具体命名可调整，语义固定）：

```ts
async link(from: string, to: string, label?: string): Promise<Link>
async unlink(from: string, to: string): Promise<boolean>
async linksOf(id?: string): Promise<Link[]>            // 全图或某便签的入+出
async neighboursOf(id: string): Promise<Note[]>        // 供工具 read 用，按需读邻居文件
```

行为：

- `link`：校验 id 格式与两端口存在（`lstat` 便签文件，归档也算存在）；自环拒绝；已存在同一对时返回原边（label 不同则更新 label）；检查总数与两端度数；原子写索引。
- `unlink`：无向匹配；不存在时返回 `false`（幂等，不报错），存在时删除并返回 `true`。
- `snapshot`：读 notes + 读关系 + 过滤悬空边 + 指纹一次完成；返回 `links` 与可选 `linksError`。
- `removeNow` / `clearArchivedNow`：删除成功后剪枝；失败只记日志。
- `revision()`：按 3.6 合成指纹。
- `close()`：关系写入同样排队在 mutation chain 上，关闭时 drain。

### 4.4 Agent 工具（`src/index.ts`）

`sticky_wall` 参数与动作新增：

| 动作 | 参数 | 行为 |
|---|---|---|
| `link` | `from`, `to`, 可选 `label` | 建立无向关联；重复调用幂等 |
| `unlink` | `from`, `to` | 断开；不存在视为已完成 |
| `links` | 可选 `id` | 无 `id` 列全图；有 `id` 列该便签的邻居（带标题） |
| `read`（增强） | 现有 | 结果追加 `links`（邻居 id + 标题 + label） |
| `arrange`（增强，0.13） | 可选 `group` | 按关联聚拢整理 |

`renderWall()` 新增人类可读输出，例如：

```text
Linked "会议纪要" (2f3a…) ↔ "风险清单" (7b1c…).
2 links:
- 会议纪要 ↔ 风险清单
- 会议纪要 ↔ 下周计划
```

同时更新工具 `description`，明确告诉模型「关联是墙面数据，用 link/unlink 管理；不要手改 links.json」。

`isConcurrencySafe`：`link` / `unlink` 为 false；`links` / `read` 为 true。

---

## 5. 画布交互

### 5.1 选择模型

```ts
type Selection =
  | { kind: 'note'; id: string }
  | { kind: 'link'; key: string }   // 无向规范键：idA < idB ? `${idA}|${idB}` : ...
  | null
```

| 操作 | 结果 |
|---|---|
| 单击卡片（未拖动、不是按钮） | 选中卡片；相关 = 1 跳邻居 |
| 双击卡片 | 保持现状：打开便签（reader） |
| 单击连线 | 选中连线；两端高亮；dock 出现「断开关联」；`Delete/Backspace` 同样生效 |
| 点空白 | 清除选择；空白拖动仍是平移 |
| `Escape` | 清除选择；拖线中则取消拖线 |
| 搜索/筛选/归档开关导致选中项不可见 | 自动清除选择 |
| 焦点便签无可见邻居 | 只显示选中环，**不淡化其他卡片** |

选择是**视图状态**，不落盘、不跨窗口同步。

### 5.2 指针状态机

优先级（从高到低）：连接点 → 卡片工具栏 → 连线 → 卡片 → 空白。

```text
pointerdown
  ├─ .skw-link-handle          → link-drag（stopPropagation + preventDefault）
  ├─ .skw-note-tools button    → 现有按钮行为（现有 stopPropagation）
  ├─ .skw-link-hit            → 记录候选边，不进入平移
  ├─ .skw-note                → card-drag（现有；Shift 按下时改为 link-drag）
  └─ 空白                     → pan（现有）

pointermove
  ├─ link-drag：超过 8px 后画橡皮筋、查找命中目标（每帧最多一次）
  ├─ card-drag：现有逻辑，不变
  └─ pan：现有逻辑，不变

pointerup
  ├─ link-drag：命中合法目标 → api.link；否则取消
  ├─ card-drag：未超阈值 → 视为 click；超阈值 → 现有 move 落盘
  └─ pan：未超阈值 → 视为 click → 清除选择
```

两个必须处理的细节：

1. **click 抑制**：拖拽结束后浏览器仍会补一个 `click`。在 `pointerup` 里用一次性守卫（置位后在下一个 task/rAF 清除）消费掉这次 click，避免"一拖完就选中/清除"。
2. **点击与按钮**：卡片工具栏按钮目前只在 `pointerdown` 上 `stopPropagation`；卡片新增的 `onClick` 需要再判断 `event.target.closest('button')`，否则点置顶会同时选中卡片。

### 5.3 创建关联

四条通道：

1. **连接点拖线（主路径）**：卡片悬停 / 聚焦时，右边缘内部出现 10px 连接点（命中区 ~24px；因卡片 `overflow: hidden`，只能在内部，不悬挂）。按住拖出曲线；经过另一张卡片时目标加 `data-link-target="true"`（直接写 DOM，不触发 React 渲染）；松手建边。
2. **连接点单击**：不拖、直接点连接点 → 打开「关联选择器」（见 5.3.1）。
3. **`Shift + 拖动卡片`**：不移动卡片，直接从卡片拖线；满足老用户不找连接点的习惯。
4. **Agent**：`sticky_wall` 的 `link`。

规则：

- 目标不能是自己；不能是当前不可见的便签；重复边视为幂等。
- 拖线中 `Escape` 取消；松手在空白或原卡片上取消。
- 建边期间显示 `pendingEdge` 虚线路径，直到 reload 后真实边出现（避免"松手后先消失再出现"的闪断）；失败则清除并显示现有错误通道。
- 最小拖拽距离 8px，避免点击抖动误建边。

#### 5.3.1 关联选择器（`LinkPicker`）

- 触发：连接点单击；0.13 增加卡片工具栏入口、Composer「关联」区块、列表/网格徽标。
- 结构：`role="dialog"` + 可搜索的便签列表（排除自己与不可见项），每项显示颜色点、标题/首行摘要、标签。
- 键盘：打开时焦点在搜索框；`↑/↓` 移动、`Enter` 选择、`Escape` 取消。
- 选择后：乐观建立虚线 pending 边 → `api.link` → reload；失败走全局错误横幅。
- 长列表复用现有 `Markdown`/卡片样式中最轻的 DOM，不引入虚拟列表（上限 400）。

### 5.4 删除关联

- 选中连线后：dock 出现「断开关联」；`Delete/Backspace` 同样触发（焦点不在输入框/编辑器内时）。
- Composer 的「关联」区块（0.13）里每个邻居 chip 带 `×`。
- 删除便签时的确认文案补充「这会同时断开 N 条关联」；N 由客户端从 `links` 计算。
- 断开无确认（关系易重建）；不做撤销，未来再评估。

### 5.5 高亮 / 淡化视觉规格

派生状态：

```ts
const visibleIds = new Set(visible.map(n => n.id))
const visibleLinks = links.filter(l => visibleIds.has(l.from) && visibleIds.has(l.to))
const adjacency = Map<id, Set<id>>             // 无向
const focusedId = selection?.kind === 'note' ? selection.id : null
const neighbourIds = focusedId ? adjacency.get(focusedId) ?? new Set() : null
const dim = neighbourIds !== null && neighbourIds.size > 0
```

| 元素 | 正常 | related | focus | dim |
|---|---|---|---|---|
| 卡片 | 现状 | 1px 强调色描边 | 2px 描边 + 轻微提亮 | `opacity: .30` + `filter: saturate(.6)` |
| 连线 | tertiary、0.45 | 强调色、1.8px | 2.4px + 端点圆点 | `opacity: .10` |
| 端点 | 2.5px 圆点 | 实心强调色 | 实心 + 光晕 | 隐藏 |

- 过渡 150ms；**只对 opacity/filter/box-shadow 做 transition，绝不动 transform**（现有拖拽性能约定的红线）。
- dim 的卡片仍可点击（切换焦点），不设 `pointer-events: none`。
- 有向/标签数据存在时，选中边才显示 label；正常状态隐藏 label 以降低噪音。
- 密度保护：可见边 > 120 时，正常态线权降到 0.25、卡片不默认淡化；只有选中时才点亮。阈值用 CSS 变量 + `data-density` 落在 `.skw-canvas` 上。
- 遮罩：`.skw-centre` 的羽化底板会自然遮住穿过中间的线，不做额外避让。

### 5.6 边的几何

每张卡片的几何盒（world 坐标）：

```ts
interface EdgeBox {
  cx: number; cy: number                 // 卡片中心 = layout.x + w/2, layout.y + h/2
  halfWidth: number; halfHeight: number  // WIDTH_PX[width]/2, estimateHeight(note,width)/2
  rotate: number                         // 度
}
```

端点：

1. 把「卡片中心 → 对方中心」的方向向量旋转 `-rotate`，进入卡片局部坐标。
2. 与矩形求交：`t = min(halfWidth / |dx|, halfHeight / |dy|)`（分量为 0 时取 `Infinity`）。
3. 交点旋转回世界坐标。
4. 沿两心方向各退 6px，给线留呼吸；退让后若越过对方中心则回退到交点。

避免两端在对方内部时"负线"：`dist < 12px` 时直接使用两心方向 6px 的短线段。

曲线：二次贝塞尔（`Q`），中点沿法线偏移

```text
bend = (0.06 + 0.06 * unit(pairKey)) * dist * sign(unit(pairKey + ':side'))
mid  = 两点中点 + 法线 * bend
d    = `M x1 y1 Q midX midY x2 y2`
labelPoint = 0.25 * p1 + 0.5 * mid + 0.25 * p2
```

`unit(text)` 是现有 `layout.ts` 里的确定性哈希工具；同一对便签永远同一弧度，符号按哈希决定，整墙像手绘而不是尺子画。

### 5.7 渲染与图层

- 在 `.skw-world` 里、卡片之前放 `<svg class="skw-links">`；`left/top/width/height` 取所有可见边（含控制点）的包围盒 + 16px padding，`viewBox` 与 world 坐标一致。
- 线在卡片下方：进入卡片边界即消失；SVG 根 `pointer-events: none`，每条边额外一条透明命中路径（14px 屏幕宽度）设 `pointer-events: stroke`。
- **缩放补偿**：CSS transform 作用在 world 上，SVG 的 `vector-effect: non-scaling-stroke` 抵消不了祖先缩放。线宽、端点半径、dash、label 字号、命中宽度都必须按 `1 / camera.zoom` 写：
  - 线宽 `clamp(0.8, 1.6 / zoom, 3)`
  - 选中线 `2.4 / zoom`
  - 端点 `2.5 / zoom`
  - 命中 `14 / zoom`
  - label `11 / zoom`；`zoom < 0.55` 且未选中时隐藏
  - pending 虚线 `4/zoom 3/zoom`
- label 用 `paint-order: stroke` + 底色描边保证在线上可读；不旋转文字。
- 选中/related 状态写在 `<g>` 的 data 属性上，由 CSS 过渡 opacity；不重建 DOM。
- 拖拽期间：被拖卡片的 incident 边降到 0.08（或整体淡出），落点 reload 后重算。**不要在 pointer loop 里每帧重算整张图**；后续若需要"线跟手"，只对被拖卡片的那几条边逐帧写 `d`。
- 相机 tween 期间 `zoom` state 只在起止更新，线宽可能瞬时偏粗/细一档，收尾即正确；wheel 缩放每事件更新 state，无此问题。需要在 35% / 42% / 100% / 200% 四档实机确认。

### 5.8 React 数据流与性能

```ts
const [links, setLinks] = useState<Link[]>([])
const [linksError, setLinksError] = useState('')
// reload(): 从同一个 snapshot 设置 notes / counts / links / linksError
```

- 邻接表、可见边、tone 映射全部 `useMemo`，依赖 `links` / `visible` / `selection`。
- `NoteCard` 增加一个 `tone` prop（normal/related/focus/dim）；memo 仍生效。400 张的一次性 tone 切换目标 < 50ms；若实测掉帧，再退化为在 world 上写 `data-focus` 并用 DOM 批量写 `data-tone`，不重渲染列表。
- 边几何只在 `links` / `notes` 布局 / `zoom` 变化时重算；纯函数模块便于单测。
- 400 便签 + 2000 边的目标：焦点切换 < 50ms；拖拽保持 60fps（拖拽路径本来就不进 React）；首屏 world 渲染不新增可感知延迟。
- `pendingEdge`、link-drag 的每帧状态放 ref，避免拖线时整墙重渲染。

### 5.9 其他视图

- 网格 / 列表不画线；卡片 / 行在度数 > 0 时显示 `↔ N` 徽标，hover 显示前几个邻居标题。
- 0.13 起徽标可点击，打开关联选择器或 Composer 的关联区块。
- 列表视图仍按原排序逻辑，不按图重排。

### 5.10 无障碍

- SVG 图层 `aria-hidden="true"`；关系通过以下方式对读屏可见：
  - 卡片 `aria-label` 追加「，N 条关联」；
  - Composer 的关联列表；
  - 连线命中路径可聚焦：`tabIndex=0`、`role="button"`、`aria-label="A 与 B 的关联"`；`Enter` 选中，`Delete` 断开。
- 连接点拖线不是唯一路径：选择器保证键盘/触屏可达。
- `Escape` 取消拖线/清除选择，`Delete` 只作用于选中的连线；输入框内不拦截。
- dim 只通过视觉实现，不隐藏 DOM，不改变焦点顺序。

---

## 6. 布局与散落

### 6.1 原则

1. **建立关联不移动便签。** 用户摆的位置归用户；只有显式「整理」才动布局。
2. 整理仍是确定性的、无重叠的、避开中心留白的；现有轮廓打包算法不推翻。
3. 关联是整理的优化项，不是前提；没有关联的墙必须与现在完全一致。

### 6.2 0.12：新便签落点

- 从记录框新建：保持现状（`findFreeLayout` 绕当前中心留白找空位）。
- 带关联创建（0.13 的 `create links`）：以第一个被关联便签的中心为锚点找最近空位，再叠加原有的留白/碰撞/边界约束；找不到时回退到记录框附近。
- 选择器建边、拖线建边都不移动任何卡片。两张便签距离远时线自然长，这是事实，不偷偷拉近。

### 6.3 0.13：「整理（按关联）」

新增 `arrange({ group: true })`，作为 dock 溢出菜单里的独立命令，**不替换**默认「整理」：

1. 连通分量分组；组间按总面积降序、组内最小 id 稳定排序。
2. 组内从度数最高的节点做 BFS（同度数按面积降序、id 升序），让关联邻居在放置顺序上相邻。
3. `pick()` 的评分链在 framing `score` 之后、墙形 `shape` 之前插入一个 **affinity 次级项**：候选槽位到「已放置的关联邻居质心」的距离越小越好。放在 shape 之后时实测只能降 16–28%，提前到 shape 之前才稳定超过 30%，同时 framing 仍是第一优先级。
4. 保留原有碰撞检测、中心留白、墙居中与确定性。

验收指标（测试用合成图）：

- 两次整理结果逐字节一致；
- 所有 footprint 不重叠、不进入中心留白；
- 12 条边 / 20 节点的合成图，平均边长比默认整理下降 ≥ 30%；
- 取景 zoom 不劣化超过 5%。

达不到指标时回退：只保留「按分量排序」，去掉 affinity 项；默认整理完全不动。

**为什么不直接上力导向**：力导向与确定性、无重叠、中心留白三件事同时冲突，对孤立便签的散布也不友好。将来作为只读「关系视图」再单独评估，不写回位置。

### 6.4 视觉散落

- 整理倾角维持 ±3.4°；不加大，避免连线起点视觉歪斜。
- 线曲率在 6%–12% 之间由边键确定，避免所有线同弯。
- 端点圆点 + 选中光晕，让线读起来像画出来的关系。
- 有 label 时只在中点放小 chip；不旋转文字。
- 密度保护见 5.5；避免一眼蜘蛛网。

---

## 7. 预览交互（0.11.1）

### 7.1 双击预览内容进入编辑

现状：`Composer` 的 `preview` state 在 `src/client/view.tsx`；预览区是 `.skw-preview-box`；正文编辑器在预览时保持挂载、`display: none`，取消隐藏时 `MarkdownEditor` 的 `wasHidden` 效果会恢复焦点（且保留选区）。

实现：

```tsx
{preview && (
  <div
    className="skw-preview-box skw-preview-fill"
    title={t('editorPreviewHint')}
    onDoubleClick={(event) => {
      // 预览里的 Markdown 链接仍是链接：双击它不进入编辑
      if ((event.target as HTMLElement).closest('a')) return
      setPreview(false)
    }}
  >
    {draft.body.trim() === '' ? <p className="skw-preview-empty">{t('bodyPlaceholder')}</p> : <Markdown source={draft.body} />}
  </div>
)}
```

- 标题行、标签行可选同样挂双击（同属预览内容）；正文优先。
- 不需要新的 `focus()` API，也不需要 ref：现有 hidden→visible 效果就是为此写的。
- 触屏 double-tap 在主流浏览器映射为 dblclick，天然可用。
- 代价：预览里双击选词会进入编辑。这是明确的产品取舍；单击拖选复制仍可用。新增 `editorPreviewHint`（中英）说明。

验收：

- 打开已有便签（reader）→ `fireEvent.doubleClick(.skw-preview-box)` → `.skw-ed-root` 可见、`.skw-preview-box` 消失、`.skw-ed-input` 是 `document.activeElement`。
- 预览里的 `<a>` 双击不切换。
- 输入法组合期间不误触（现有 `isComposingEvent` 思路；双击本身不涉及输入法，测试可略）。

### 7.2 「预览」按钮统一到右下角

现状：

- `.skw-sheet-head` 右侧有一个 `预览`（仅编辑态显示）。
- `.skw-sheet-foot` 编辑态是 `取消 / 保存`，预览态是 `关闭 / 编辑`。
- footer 已有 `padding-right: 30px` 避开 22px 的 resize 握把。

调整：

| 状态 | 头部 | 底部按钮（右对齐） |
|---|---|---|
| 编辑 | 只有标题 / 操作名 | `取消` … `预览` `保存` |
| 预览 | 只有标题 / 操作名 | `关闭` … `编辑` |

- 头部不再放任何操作按钮；预览/编辑切换永远在右下同一个位置。
- `预览` 用 `skw-btn skw-btn-quiet`，`保存` 保持 primary；`预览` 在 `保存` 左侧，避免抢走主操作的终点位置。
- 如果要求**严格贴住右下角**，可把 `预览` 做成图标按钮放在 `保存` 右侧（此时需额外让 footer 的 `padding-right` 再让出按钮宽度）；默认方案是「右下按钮簇」，不牺牲主操作在末端的位置。
- 不改变快捷键 `⌘/Ctrl + Enter` 保存；可选增加 `⌘/Ctrl + P` 切预览（非必需）。
- 现有测试用 `getByRole('button', { name: copy('editorPreview') })` 或 footer 文本查找，移动位置不会挂；需要更新 `tests/view.spec.tsx` 里"预览 lives in the sheet head"的注释，并新增位置断言。

---

## 8. 可执行任务拆解

> 状态按各版本任务表维护。估时是单人、熟悉代码库的粗估，用于排期，不是承诺。
> 每个任务完成即自测；每个版本最后统一跑 `npm run check`。

### 8.1 版本 0.11.1 — 预览交互（patch）

| ID | 任务 | 依赖 | 估时 | 状态 |
|---|---|---|---|---|
| T1101 | 预览双击进入编辑 | 无 | 1h | 完成 |
| T1102 | 预览按钮移到 footer 右下 | 无 | 1h | 完成 |
| T1103 | 文档、CHANGELOG、版本与发布 | T1101, T1102 | 0.5h | 进行中：待打标签推送 |

#### T1101 · 预览双击进入编辑

- 改动：`src/client/view.tsx`、`src/client/text.ts`（新增 `editorPreviewHint` 中英）、`tests/view.spec.tsx`。
- 要点：见 7.1；不新增 ref、不改编辑器组件；`a` 元素守卫；可给预览容器加 `title` 提示。
- 测试：
  - reader → 双击正文 → editor 可见且获得焦点；
  - 双击预览中的链接不切换；
  - 新建便签（writer）双击行为不变（不存在预览区）。
- 验收：`npx vitest run tests/view.spec.tsx` 通过；键盘焦点/光标位置不被破坏。

#### T1102 · 预览按钮移到右下角

- 改动：`src/client/view.tsx`、`tests/view.spec.tsx`（注释与位置断言）。
- 要点：删除 `.skw-sheet-head` 里的预览按钮；编辑态 footer 增加 `预览` 于 `保存` 左侧；预览态 footer 保持 `关闭 / 编辑`。
- 测试：
  - 打开便签 → 头部无 button；
  - footer 中存在 `预览` 且点击后进入预览；
  - 预览态 footer 的 `编辑` 回到编辑；
  - 新便签同样可以从 footer 预览。
- 验收：现有 `sheetButton(copy('editorPreview'))` 路径仍可用；无样式回退（footer 不被握把压住）。

#### T1103 · 0.11.1 收尾

- 改动：`README.md`、`README.en.md`（正文功能条目补"双击预览正文进入编辑；预览/编辑在右下角"）、`CHANGELOG.md`、`package.json`（`npm version patch`）、`lib/`（`npm run build` 后提交）。
- 验证：`npm run check`；临时 `DSH_HOME`/隔离 profile 手工确认，不装进用户 profile。
- 发布：按 `RELEASING.md`，`npm version patch && git push --follow-tags`。

### 8.2 版本 0.12.0 — 关联核心（minor）

| ID | 任务 | 依赖 | 估时 | 状态 |
|---|---|---|---|---|
| T1201 | `links.json` 模型模块与单测 | 无 | 2h | 完成 |
| T1202 | Store 集成：读取/指纹/增删/剪枝 | T1201 | 4h | 完成 |
| T1203 | 协议与客户端 API | T1202 | 2h | 完成 |
| T1204 | Agent 工具 `link/unlink/links`、`read` 增强 | T1202 | 3h | 完成 |
| T1205 | 边长几何纯函数与单测 | 无 | 3h | 完成 |
| T1206 | 连线图层与样式（缩放补偿/密度） | T1205, T1203 | 4h | 完成 |
| T1207 | 选中 / 高亮 / 淡化状态机 | T1203, T1206 | 3h | 完成 |
| T1208 | 拖线 / 选择器 / 断开交互 | T1207 | 5h | 完成 |
| T1209 | 文档、无障碍、性能验证与发布 | T1201–T1208 | 4h | 完成（本地待发布） |

#### T1201 · `src/links.ts`

- 新增文件；纯函数、无 fs：
  - `LINKS_FILE_NAME`、`LINKS_VERSION`
  - `parseLinksFile(text): { links: Link[]; error?: 'malformed' | 'newer-version' }`
  - `serializeLinksFile(links): string`（稳定排序、尾随换行）
  - `normalizeLink(raw): Link | null`（id 校验、label 截断/拒绝、自环丢弃）
  - `edgeKey(from, to): string`（无向规范键）
  - `dedupeLinks` / `pruneLinks(links, existingIds)`
- 新增 `tests/links.spec.ts`：round-trip、未知版本、坏 JSON、重复边、自环、label 上限、剪枝、稳定序列化。
- 验收：`npx vitest run tests/links.spec.ts`；typecheck。

#### T1202 · Store 集成

- 改动：`src/store.ts`、`src/types.ts`（若 T1201 未放）、`tests/store-links.spec.ts`、`tests/store.spec.ts`（补充"非 .md 文件不是便签"）。
- 要点：
  - `statLinksFile()` / `readLinksFile()`（fail-soft、限额、单次日志）；
  - `snapshot()` 返回 `links` / `linksError`；
  - `revision()` 合成指纹；
  - `link` / `unlink` / `linksOf` / `neighboursOf`；
  - `removeNow` / `clearArchivedNow` 剪枝，失败不阻断删除；
  - mutation chain 串行；不写任何 `.md`。
- 测试：
  - 建/删/重开仍在；幂等；自环拒绝；不存在端点拒绝；限额；
  - 外部手改 `links.json` → revision 变化；
  - 删除便签剪枝；归档保留；悬空过滤；
  - 坏 JSON → 空图 + `linksError`，原文件未被覆盖；
  - link 操作不改便签 mtime / `updatedAt`。
- 验收：`npx vitest run tests/store-links.spec.ts tests/store.spec.ts`。

#### T1203 · 协议与客户端 API

- 改动：`src/types.ts`、`src/transport.ts`、`src/client/api.ts`、`tests/transport.spec.ts`。
- 要点：`WallRequest` 分支；zod `.strict()`；错误码；`WallSnapshot.links` 在 `api.list` 中规整为数组、`linksError` 规整为字符串；新增 `api.link/unlink`。
- 同步更新测试夹具：`tests/view.spec.tsx` 的 `snapshot()` 辅助函数与 `WallSnapshot` 构造点要补 `links: []`，否则类型检查会挂在所有 view 测试上。
- 测试：合法/非法 link 请求、unlink 幂等、list 带 links、旧 Host 无 links 时客户端为空数组不崩。
- 验收：`npx vitest run tests/transport.spec.ts`。

#### T1204 · Agent 工具

- 改动：`src/index.ts`、`tests/plugin.spec.ts`。
- 要点：动作枚举、参数、`execute` 分支、`renderWall`、`description`、`isConcurrencySafe`；`read` 返回邻居（id/title/label）。
- 测试：工具 schema 包含新动作；`link` 渲染文本；`read` 带邻居；错误路径。
- 验收：`npx vitest run tests/plugin.spec.ts`。

#### T1205 · `src/client/edges.ts`

- 新增纯函数：
  - `cardBoxOf(note, layout): EdgeBox`
  - `boundaryPoint(box, towardX, towardY, gap): Point`
  - `linkGeometry(a, b, key): { d, mid, start, end }`
  - `linkBounds(geometries): Box`
  - `curvatureOf(key, dist): number`（确定性）
- 单测：水平/垂直/旋转 12°/两心重合/极短边/端点退让；同一 key 结果稳定。
- 验收：`npx vitest run tests/edges.spec.ts`。

#### T1206 · 连线图层与样式

- 新增 `src/client/link-layer.tsx`；改 `src/client/view.tsx`、`src/client/styles.ts`。
- 要点：
  - world 内 SVG、viewBox 包围盒、线在卡片下；
  - `zoom` 补偿的线宽/端点/dash/命中/label；
  - `data-density`、`data-tone`、选中态；
  - pending 虚线由上层传入；
  - 空图时不渲染 SVG 或渲染空层（不要留下可点击的大透明面）。
- 测试：有 links 时 path 数正确；viewBox 包含端点；低 zoom 下 label 不渲染；密度属性。
- 验收：400 卡实机四档缩放截图检查；无卡片被线遮挡正文。

#### T1207 · 选中与高亮

- 改动：`src/client/view.tsx`（selection state、NoteCard tone、事件）、`src/client/styles.ts`。
- 要点：5.1 / 5.2 / 5.5；0 关联例外；筛选自动清除；click 抑制；按钮 click 守卫。
- 测试：
  - 点击卡片 → `data-tone` 正确；
  - 点空白 → 全部 normal；
  - 0 关联便签 → 无 dim；
  - 搜索过滤后选中项消失 → 选择清空；
  - 拖拽结束不误选（按现有 drag 测试补一条）。
- 验收：现有 drag/pan/filter 测试全绿。

#### T1208 · 拖线、选择器与断开

- 改动：`src/client/view.tsx`、`src/client/styles.ts`、`src/client/text.ts`、`tests/view.spec.tsx`。
- 要点：
  - 卡片内右边缘连接点（不悬挂）；
  - link-drag 状态机、目标高亮直接写 DOM、pending 边、Escape 取消；
  - Shift+拖动；
  - `LinkPicker`（搜索、键盘、Escape）；
  - dock 的「断开关联」、Delete/Backspace；
  - 失败走现有错误横幅/错误文本。
- 测试：选择器建边（可靠）；`elementFromPoint` mock 下拖线建边；Delete 断开；Escape 取消；重复建边幂等。
- 验收：不破坏卡片拖拽/平移；触屏无需悬停也能通过选择器完成。

#### T1209 · 0.12.0 收尾

- 验证记录（2026-12-07）：`npm run check` 597–598 条全绿；隔离 profile 真实浏览器 **61/61**（含 link-picker 建边、选中两端、dock 断开三项）；400 卡片 + 500 边的几何重算（60 轮）平均 **0.41 ms/帧**；卡片无障碍名带关联度数。
- 文档：README / README.en 功能列表、数据与权限表（新增 `links.json` 说明）、已知限制（删掉"没有连线"，补关系文件的手改与多实例警告）、Agent 工具动作。
- `CHANGELOG.md` 0.12.0；`docs/DESIGN-links.md` 勾掉已实现项；`npm run build` 提交 `lib/`。
- 验证：`npm run check`；隔离 profile 手工矩阵（35%/42%/100%/200% 缩放、深浅色、中英、触屏宽度、删除/归档、外部改 links.json）。
- 发布：`npm version minor && git push --follow-tags`。

### 8.3 版本 0.13.0 — 布局与打磨（minor）

| ID | 任务 | 依赖 | 估时 | 状态 |
|---|---|---|---|---|
| T1301 | 聚类整理 `arrangeLayouts({ group })` | T1202 | 5h | 完成 |
| T1302 | 协议/工具/Store 的 `group` 与 `create links` | T1301 | 3h | 完成 |
| T1303 | Composer「关联」区块 | T1203, T1207 | 3h | 完成 |
| T1304 | 网格/列表徽标、键盘 `L`、连线可聚焦 | T1207 | 3h | 完成 |
| T1305 | 视觉打磨：label、动画、reduced-motion、深色 | T1206 | 3h | 完成 |
| T1306 | 性能与回归验证、文档、发布 | T1301–T1305 | 4h | 完成（本地 tag v0.13.0） |

#### T1301 · 聚类整理

- 改动：`src/layout.ts`、`tests/layout.spec.ts`。
- 要点：6.3 的分组 + BFS 排序 + affinity 次级评分；`group` 缺省 false，默认整理行为逐字节不变。
- 实测：默认整理与改动前逐字节一致（0/1/3/14/40/100 卡对比）；合成图平均边长下降：20 卡/12 边 42.3%，40/30 31.4%，80/60 31.2%。
- 测试：确定性、无重叠、留白、平均边长指标、旧测试全绿。
- 验收：指标达成或按回退方案只保留分组排序。

#### T1302 · `create links` 与锚点落位

- 改动：`src/types.ts`、`src/store.ts`、`src/transport.ts`、`src/index.ts`、`src/layout.ts`。
- 要点：
  - `create` 请求可选 `links: string[]`；先校验端点存在，再创建；
  - 落点以第一个关联便签为锚点找空位（`findFreeLayout` 增加 anchor 选项）；
  - 关系写入与便签创建的失败顺序：先写关系索引再写便签，便签写失败则回滚刚加的关系；崩溃留下的悬空边由读取过滤；
  - 工具 `create` 暴露 `links`；`arrange group` 透传。
- 测试：工具 create 带 links → 关系存在且落点在锚点附近；非法端点不创建便签；`arrange group` 经 RPC 生效。
- 验收：`npx vitest run tests/store.spec.ts tests/transport.spec.ts tests/plugin.spec.ts`。

#### T1303 · Composer「关联」区块

- 改动：`src/client/view.tsx`、`styles.ts`、`text.ts`、测试。
- 要点：预览态与编辑态的关联列表（邻居标题 chip）；点击切换便签（有未保存草稿先走现有放弃确认）；`×` 断开；`+ 关联` 打开选择器；读屏可读。
- 验收：键盘可完成「打开 A → 跳到邻居 B → 返回」；草稿保护不被绕过。

#### T1304 · 其他视图与键盘

- 卡片/行度数徽标；`L` 打开关联选择器；SVG 边 `tabIndex` + `Enter` 选中 + `Delete` 断开；`aria-label` 补度数。
- 验收：不劫持输入框内的按键；列表/网格徽标不破坏瀑布流布局。

#### T1305 · 视觉打磨

- label 展示（选中/高 zoom）；建边 draw-in 动画；`prefers-reduced-motion` 关闭动画；密度阈值调参；深色主题对比度检查；必要时更新 `docs/preview*.svg`（可选）。
- 验收：深浅色实机截图；无闪烁；线宽四档一致。

#### T1306 · 0.13.0 收尾

- 验证记录（2026-12-07）：`npm run check` **616 条全绿**；实际浏览器 0.13.0 包 **61/61**；默认整理与改动前逐字节一致，聚类整理平均边长下降 31%–42%。
- 性能压测（400 便签 / 500+ 边）、全量回归、README/CHANGELOG、`npm run build` 提交 `lib/`、`npm version minor`、打标签发布。

### 8.4 依赖关系

```text
0.11.1
  T1101, T1102 → T1103

0.12.0
  T1201 → T1202
  T1202 → T1203
  T1202 → T1204
  T1205 → T1206
  T1203 → T1206 → T1207
  T1203 → T1207
  T1207 → T1208
  T1201–T1208 → T1209

0.13.0
  T1201, T1202 → T1301 → T1302
  T1203 → T1303
  T1203, T1207 → T1304
  T1206 → T1305
  T1301–T1305 → T1306
```

### 8.5 每个版本的完成定义（DoD）

1. `npm run check` 全绿（typecheck + test + pack:check）。
2. 新增测试覆盖本文列出的验收项；旧测试无未解释的修改。
3. `README.md` / `README.en.md` 同步（功能、数据、限制）。
4. `CHANGELOG.md` 按现有格式写清 What / Why / 兼容性。
5. `npm run build` 产物 `lib/` 已提交（仓库现有约定）。
6. 用临时 `DSH_HOME` / 隔离 profile 手工验证，**不装进用户自己的 profile**。
7. 不改 DSH 安装、不新增依赖、不使用 `file:`/`link:`/`workspace:` 依赖。

---

## 9. 测试计划

### 9.1 单元测试

| 文件 | 覆盖 |
|---|---|
| `tests/links.spec.ts` | 解析/序列化/规范化/限额/稳定排序/坏数据 |
| `tests/store-links.spec.ts` | 持久化、幂等、剪枝、悬空、revision、fail-soft、不写 `.md` |
| `tests/transport.spec.ts` | 新 action 的 schema 与 dispatch |
| `tests/plugin.spec.ts` | 工具动作、渲染文本、read 邻居 |
| `tests/edges.spec.ts` | 旋转矩形端点、曲线、包围盒、确定性 |
| `tests/layout.spec.ts` | 聚类整理确定性/无重叠/指标；默认整理不变 |

### 9.2 交互测试（jsdom）

- 预览双击进入编辑并聚焦；
- 预览按钮位置与切换；
- 点击卡片高亮/淡化、0 关联例外、空白清除、Escape；
- 选择器建边/断开；Delete 断开；重复幂等；
- 搜索/筛选导致选中项消失时清空；
- 既有拖拽/平移/相机测试不回归。

拖线本身在 jsdom 里缺少布局与 `elementFromPoint` 的真实实现：用 mock `document.elementFromPoint` + 已知卡片 DOM 驱动；测试目标是状态机分支，不是像素。

### 9.3 手工 / 性能矩阵

- 400 便签 + 500 条边：拖动、缩放、选中切换流畅度；打开面板时间无明显劣化。
- 缩放 35% / 42% / 100% / 200%：线宽、端点、标签、命中一致。
- 深色 / 浅色；中文 / 英文；窄窗口（侧栏占宽）下 dock 与 footer 不溢出。
- 触屏模拟：连接点、选择器可用。
- 外部手改 `links.json`：窗口重获焦点后线更新；改坏 JSON 不崩、不覆盖。

---

## 10. 发布与回滚

### 10.1 发布命令（沿用 `RELEASING.md`）

```sh
npm run check
npm run build                  # 提交 lib/（仓库约定）
npm version patch|minor
git push --follow-tags
```

版本语义：0.11.1 是 patch；0.12.0 / 0.13.0 是 minor（新增能力，无破坏性变更）。

### 10.2 回滚

- 0.11.1：普通回退；无数据变化。
- 0.12.0：回退到 0.11.x 后便签完全正常，`links.json` 被忽略；重新升级后关系还在。`links.json` 是普通文本，备份/回滚就是复制文件。
- 0.13.0：回退后默认整理恢复旧行为；`links.json` 仍在；已按关联整理过的位置保持现状（位置本来就是用户数据，不会被回滚）。

### 10.3 文档清单

- `README.md` / `README.en.md`：功能条目、数据表、已知限制、Agent 动作。
- `CHANGELOG.md`：每版一条 What/Why/兼容性。
- `docs/DESIGN-links.md`：本文件；实现后勾状态、记录偏差。
- 可选：`docs/preview*.svg` 加入连线的示意（详情页展示）。

---

## 11. 风险登记

| 风险 | 等级 | 触发点 | 对策 |
|---|---|---|---|
| 指针状态机回归（选中/拖拽/平移互相干扰） | 高 | 5.2 | 先实现状态机与 click 抑制，再写视觉；用现有 pointer 测试辅助函数补分支 |
| 缩放下线宽/标签失真 | 中 | 5.7 | `1/zoom` 补偿；四档实机验收 |
| 关系数据与便签不一致 | 中 | 3.6–3.7 | 读取过滤 + 删除剪枝 + revision + 原子写；损坏不覆盖 |
| 边太多形成视觉噪音 | 中 | 5.5 | 密度阈值、默认低对比、选中点亮、label 按需 |
| 聚类整理破坏取景/确定性 | 中 | 6.3 | 独立命令、指标测试、可回退到只排序 |
| 用户手动摆位被自动挪动 | 中 | 6.1 | 除显式整理外不移动；带关联创建仅在"本来就要找空位"时靠近锚点 |
| 降级/升级数据损坏 | 低 | 3.9 | 便签格式不变；`links.json` 独立；端到端回归 |
| 文档与产品定位不一致 | 低 | 1.3 | 三版文档同步；明确"关联是画布，不是知识库" |

---

## 12. 决议记录

| 日期 | 决议 | 说明 |
|---|---|---|
| 2026-12-07 | 关系存 `links.json`，不写 frontmatter | 见 3.1 |
| 2026-12-07 | 高亮默认 1 跳 | 选中便签的直连邻居；不默认整条连通分量 |
| 2026-12-07 | v1 关系无向 | 数据保留 `from`/`to` 与可选 `label`；不渲染箭头、不提供 label 编辑 |
| 2026-12-07 | 版本拆分 0.11.1 / 0.12.0 / 0.13.0 | 预览交互、关联核心、布局与打磨分开 |
| 2026-12-07 | 默认整理不因关联改变 | 「整理（按关联）」是 0.13 的独立命令 |
