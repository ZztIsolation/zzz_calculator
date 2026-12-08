# 前端布局契约

状态：现行 Vue/Naive UI 布局规则。核对日期：2026-11-18；基准提交：`9d51640c23697a849bdd3674b7f645a30c9f76b0`。

目标不是让所有内容保持单行，而是在真实可用宽度内完整、可操作地呈现业务文字和控件。保存、草稿和冲突行为见[长期回归契约](regression-contract.md#目录与维护)。

## 共享布局类

- `ui-layout-scope` 或 `data-layout-surface` 建立 `inline-size` 容器；弹窗、抽屉、主从面板和嵌套编辑器按这个容器响应。
- `ui-master-detail` 使用 `280-340px + 剩余空间`；容器不足760px时自动堆叠。
- `ui-field-grid` 使用 `repeat(auto-fit, minmax(min(100%, 144px), 1fr))`；comfortable变体基础宽度180px。
- `ui-field--wide` 占两个轨道，`ui-field--full` 占整行；窄容器不得产生隐式溢出轨道。
- `ui-field`、`data-layout-field`、`metric`、`maintenance-field`、`custom-field` 和 `compact-field` 继承字段收缩、标签换行和Naive UI控件宽度规则。

## 表单和内容

- 表单标签、当前值、校验错误、状态提示和命令按钮不得使用隐藏裁切维持单行。中文标签可自然换行；不可分割长文本使用 `overflow-wrap:anywhere`。
- 输入框、数值步进器和选择器必须留在所属字段边界内，字段和网格子项设置 `min-width:0`。
- 密集列表可用省略号，但必须通过 `title`或tooltip提供完整名称；表单标签和关键结果不得省略。
- 技能组定义、技能行、效果规则、计算事件、Buff修饰器和Core/Potential成长表各自保持稳定字段布局，不能按动态字段数量猜列数。桌面编辑区和倍率表独立滚动，移动端业务字段单列且删除按钮不占字段轨道。
- 维护表单允许读取技术ID进行审计，但用户操作使用中文名称和可读关联。自动来源不重复要求管理员输入。

## 默认循环与维护弹窗

角色表单只展示管理员默认循环摘要；完整配置在影画页签的主从弹窗内编辑：左侧是方案、目标事件列表和事件摘要，右侧是当前事件详情。长事件列表和详情各自滚动，页脚的取消/应用始终可见。

弹窗打开使用JSON兼容草稿；取消不改角色草稿，应用后才标记变更，角色级保存才写入API。复制影画方案要重建事件ID并重映射选中目标；删除事件保留有效目标，最后一个事件不可删除。

默认循环中静态只读值使用正常文本色，不用低对比度禁用控件伪装只读。管理员模式按目录提供的 `stunned` 和事件计数展示；普通用户模式仍可逐事件调整允许的字段。

## 响应式与滚动

页面顶栏、整页工作台列数等由浏览器宽度决定的结构可用 `@media`。弹窗、抽屉、卡片、侧栏和维护编辑器内部必须用 `@container`或内容驱动网格，不能用viewport宽度猜自身可用宽度。

表格、图表、导航条和事件列表可在明确的局部容器滚动，但横向溢出不能传递到页面或弹窗外层。添加复杂表单时给最外层添加`data-layout-surface`，给关键字段添加`data-layout-field`。

**吸顶与顶栏高度。** `webapp/src/styles/tokens.css` 将 `--app-topbar-height` 固定为 `56px`。吸顶偏移必须由该变量派生，不得写死像素：工作台右栏吸顶使用 `calc(var(--app-topbar-height) + 18px)`，仅在视口宽度大于 `1280px` 时吸顶，较窄时改为静态定位（`WorkbenchResultColumn.vue`）。顶栏在窄屏换行时同步更新该变量的机制尚未实现，不能把它当作现有布局保证。新增吸顶、三栏等高或栏内滚动不属于当前契约。

## 顶栏导航

- 顶栏导航是单一胶囊容器；当前页用滑块标示，滑块与链接同处容器，窄屏局部滚动时随内容一起滚动。首帧或测量完成前，由链接自身的静态选中底色兜底，避免闪烁。
- 切页时只用 `transform` 播放滑块（平移 + 横向缩放）；链接坐标在导航尺寸变化、导航项增删（功能开关）和最终路由变化时重新测量，切页过程不读取布局。
- `prefers-reduced-motion: reduce` 下关闭滑块与链接过渡，并跳过切页前的动画等待。
- ≤900px 时导航条是独立的横向滚动容器；链接宽度由文字内容决定，不得被压扁或裁切，页面不得因此产生横向溢出；局部滚动沿用“响应式与滚动”规则。
- 验收入口：`webapp/src/App.test.ts`、`webapp/e2e/theme.e2e.ts`、`webapp/e2e/navigation-assertions.ts`；覆盖六个入口逐一点击、路由与 `aria-current`、滑块对齐、320/360/390px 滚动与减少动画偏好。

## 深色模式与颜色变量

- 顶栏账号信息左侧提供主题按钮，以电脑、太阳、月亮表示跟随系统、浅色、深色；点击按此顺序循环。提示语与无障碍名称同时说明当前模式与下一模式，键盘焦点必须可见。
- 默认跟随系统；偏好保存在浏览器本地 `zzz-calculator.webapp.theme.v1`，跨刷新保留，不绑定账号。无效值按跟随系统处理；存储不可用时本次切换仍生效。
- 手动浅色/深色写入 `<html data-theme>`，优先于系统；跟随系统时移除属性，由 `prefers-color-scheme` 和一次系统监听同步 CSS 与 Naive UI。
- 挂载前同步恢复偏好，Naive UI 深色主题同步导入；不单独下载主题或等待加载超时。这会减少挂载时主题不一致，但不保证脚本执行前完全没有闪烁，也不宣称首屏减包收益。
- 组件背景、文字、边框及状态色使用 `tokens.css` 的语义变量；Naive UI 配置集中在 `webapp/src/runtime/theme-overrides.ts`，共享字体、圆角和尺寸。保留固定品牌/图表配色时仍需验证两种主题的可读性。
- 重要属性名称和命中副词条保留既有橙色高亮，普通数值保持中性；主题切换不改变计算、排序或角色配置。
- 验收入口：`webapp/src/runtime/theme.test.ts`、`webapp/src/App.test.ts` 与 `webapp/e2e/theme.e2e.ts`。覆盖真实点击、键盘、系统变化、刷新、路由和已打开弹窗，以及桌面和窄屏下的颜色对比与控件可达性。

## 驱动盘仓库与设置

- 驱动盘仓库工具栏保持“扫描”为唯一主按钮，批量导入/导出常驻；不提供“刷新库存”按钮，切回浏览器标签页时自动重读当前账号库存，覆盖其他标签页改写数据的场景。
- 生效中的筛选条件以“已筛选”标签展示，可单独清除或全部清除；标签宽度受容器限制并允许换行，长搜索词或 ID 不得造成页面横向溢出。
- 设置页中不可撤销的操作集中放在页面末尾的“危险操作”区，并说明执行前先导出完整备份；其他区域不再放置“清除网页数据”。
- 验收入口：`webapp/src/views/DiscsView.test.ts`（工具栏、筛选标签、切回标签页重载）、`webapp/src/views/SettingsView.test.ts`（危险区位置）、`webapp/e2e/layout.e2e.ts`（320px 长查询无横向溢出）。

## 工作台

**结构与代码组织**

- 工作台使用普通页面滚动布局。计算页右栏（面板 → 结果条 → 伤害白盒）由 `webapp/src/components/workbench/WorkbenchResultColumn.vue` 承载，主视图只负责布局与状态；右栏的 props/emit 契约变化需同步主视图与测试。
- “限定 4 件套 / 额外 2 件套”弹窗由 `OptimizerSetChoiceModal.vue` 承载：草稿只在点击“应用限制”时提交；打开时草稿取当前已生效选择，**不预填首套**（尊重玩家已有选择）；至少选一套时“应用限制”才可用；套装弹窗必须呈现已保存的空选择，并保留“至少选择一套”的提示与禁用状态（约束语义见[优化器回归约定](regression-contract.md#优化器)）。
- 工作台共用区块样式（surface / section / header / body / panel-subtitle 等）集中在全局 `webapp/src/styles/workbench.css`，由 `main.ts` 引入；组件内不得再定义同名规则，避免两套样式源。
- 展开/收起统一用 `ExpandToggle`（`aria-expanded` + 箭头翻转 + 主题焦点框），放在被展开内容上方或标题行；左栏「局内 Buff」、事件摘要与 Buff 弹窗均使用它。
- 左栏事件摘要与已启用 Buff 用 `.workbench-inset-list`（每行左名称、右数值），已启用数量用 `.workbench-count-badge` 小徽标。

**左栏交互**

- 「局内 Buff」默认收起，标题栏显示已启用数量与“选择 Buff”按钮；展开状态刷新后保留，错误提示始终可见。已启用 Buff 在展开区按来源分组（代理人 / 音擎 / 驱动盘等）。
- 事件摘要默认收起，展开/收起开关固定在标题行，展开后位置不变。
- 驱动盘方案来源使用主题分段控件（`radiogroup`、方向键、禁用项跳过），无优化结果时禁用对应项。

**结果区**

- 面板区用一张表展示「属性 / 局外 / 局内」的原始数值，不计算、不展示差值或增益标记；某一侧数据尚未就绪时该侧显示 `—`，不得用 0 或负数冒充结果。
- 结果条把评分与“有效副词条（含/不含穿透值）”分开呈现；没有优化结果时沿用当前方案的评分口径。
- 伤害白盒的乘区推导默认折叠，仅“最终伤害”默认展开；标题行可单独展开/收起，工具栏提供“全部展开 / 全部收起”，按钮位置固定并带 `aria-expanded`。
- 技能等级支持“全 Lv12 / 全满级”快捷设置：按类别取最接近目标或最高档，只写有变化的类别并一次持久化；这是用户显式操作，不覆盖未被点按的旧配置。

**驱动盘布局**

- 优化结果、自选驱动盘、已有套装三种工作台视图统一按两列三行展示槽位：上排 `1、6`，中排 `2、5`，下排 `3、4`。从左上向下，再沿逆时针方向依次为 1 至 6 号位。
- 窄屏仍保持这组槽位关系，不改成单列或按数字逐行排列。卡片内部按实际容器宽度压缩、换行；卡片、锁定控件和词条不得越出自身边界，也不得造成页面横向滚动。
- 优化结果方案选择区在方案数字选择器左侧展示“一键锁定”按钮，整套属于当前角色时切换为可点击的“一键解锁”。按钮处理当前选中方案，具体预约、冲突确认、缺盘和已锁状态遵循[一键锁定约定](regression-contract.md#本地数据与账号)。
- 槽位顺序仅改变展示，盘 ID、实际槽位、自选配置、已有套装引用和优化结果排序保持原有语义。

**驱动盘分析弹窗**

- 副词条差异视图在精确表格上方提供边际收益条形图：按“每加一条副词条”的伤害提升从大到小排序，最长条为 100%；仅最佳项常驻显示数值，其余项在悬停或键盘聚焦时显示。
- 条形使用主题强调色，聚焦框使用主题焦点色；同名属性（如攻击力百分比与固定值）必须补 `%` 或“（固定）”区分。
- 弹窗内图表与表格不得造成横向溢出；精确数值表必须保留，不能用图形替代原始数据。

**Buff 选择弹窗**

- 弹窗宽度固定为 `min(1280px, calc(100vw - 16px))`，高度固定为可用高度（`100vh/100dvh - 32px`）；切换页签不改变外框尺寸，列表内部滚动，取消/应用始终可见。
- 每行显示一个 Buff；已选默认展开、未选默认收起，可单独展开详情，摘要通过 title 保留完整效果和说明。
- 打开弹窗或切换页签时已选项置顶；勾选时不立即改变顺序，页签显示各类已选数量。
- 按实际效果提供筛选，队友音擎额外按特性筛选；切换页签或重新打开时重置筛选；适用技能超过三个时可折叠查看。
- 展开、筛选和排序只改变展示；取消丢弃草稿，应用成功后才保存选择和参数。

**工作台验收入口**：`webapp/src/views/WorkbenchView.test.ts`（结果栏顺序、弹窗接线）、`webapp/src/components/workbench/OptimizerSetChoiceModal.test.ts`、`WorkbenchSegmentedControl.test.ts`、`webapp/src/components/ExpandToggle.test.ts`、`webapp/src/utils/workbenchPreferences.test.ts`（Buff 收起状态持久化）、`webapp/src/utils/activeBuffGroups.test.ts`、`webapp/src/components/PanelStatTable.test.ts`（无数据占位、不推导差值）、`DamageWhiteBox.test.ts`（折叠/全部展开）、`OptimizerResultSelector.test.ts`、`webapp/src/stores/build.test.ts`（批量设置一次持久化）、`DriveDiscAnalysisModal.test.ts`、`BuffPickerModal.test.ts`、`webapp/e2e/layout.e2e.ts`（右栏布局）。

## 自动验收

运行 `npm run test:layout`。Playwright在桌面、125%缩放桌面、390x844及更窄移动端检查：

- 页面和受保护容器无意外横向滚动；
- 工作台分栏顺序、宽屏左右栏吸顶高度、结果条吸顶不压顶栏；
- 维护字段、事件摘要和控件没有越过最近容器；
- 标签的 `scrollWidth/scrollHeight`不超过可见尺寸；
- Naive UI输入、数值和选择控件没有越界；
- 默认循环弹窗可以访问全部事件，取消/应用页脚可见；
- `已流逝秒数`和长中文压力文案完整显示；
- 保存、刷新和重新打开后字段仍是预期值。

具体浏览器场景维护在 [layout.e2e.ts](../webapp/e2e/layout.e2e.ts) 和 [agent-maintenance.e2e.ts](../webapp/e2e/agent-maintenance.e2e.ts)。

### 外观截图对比

外观（颜色、间距、字号等）不再用“在源码里查 CSS 字符串”的单元测试锁定，改为截图对比：

- 场景维护在 [pages.visual.ts](../webapp/e2e-visual/pages.visual.ts)，配置为 `webapp/playwright.visual.config.ts`，覆盖计算页、驱动盘页、账号页、设置页、Buff 弹窗和计算配置弹窗，各有桌面浅色、桌面深色和 390 宽三组基线。
- 运行 `npm --prefix webapp run test:visual` 对比；确认界面变化符合预期后，用 `npm --prefix webapp run test:visual:update` 更新基线。
- 截图与操作系统、字体有关，基线按平台保存在 `e2e-visual/__screenshots__/<平台>/`。默认 `test:layout` 与 CI 不运行截图对比；要在 CI 中启用，需先在 CI 同平台生成基线。
- 行为与布局约束（吸顶、不越界、按钮层级等）仍由 `layout.e2e.ts` 实测；单元测试只检查结构、数据与交互逻辑。

### 工作台代码组织

- 计算页各栏共用的区块样式（`.workbench-surface`、`.workbench-section`、吸顶栏等）在全局 `webapp/src/styles/workbench.css`，页面与拆出的子组件共用。
- 拆出的子组件放在 `webapp/src/components/workbench/`：右侧结果栏 `WorkbenchResultColumn`、套装限制弹窗 `OptimizerSetChoiceModal`。自选驱动盘统一使用 `DriveDiscPickerModal`。
- Buff、计算配置、优化配置和词条分析四个大弹窗通过 `useLazyDialog`（`webapp/src/composables/useLazyDialog.ts`）按需加载，不进入计算页首屏，浏览器空闲时预取。弹窗组件先以关闭状态挂载、再打开，弹窗内“打开时初始化草稿”的 watch 才会触发；新增体积较大的弹窗沿用这一方式。
- 展开/收起统一用 `ExpandToggle`（蓝色箭头＋可选文字，展开后翻转），放在被展开内容的上方或标题行，展开后位置不变。左栏的事件摘要和已启用 Buff 用 `.workbench-inset-list`（每行左名称、右数值），数量用 `.workbench-count-badge` 小徽标，不用换行乱排的圆角标签。
- Naive UI 组件按页面拆分打包，不再整包进入首屏；深色主题按需加载，深色模式下在挂载前等它就绪（最多 1.5 秒）。
