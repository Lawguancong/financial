# UI 主题与响应式适配

## 何时使用

- 新增/调整全局主题：浅色、暗黑两档切换
- 调整 `MainLayout` 侧边栏、顶栏、内容区、页脚布局
- 为业务页面或共享组件补齐暗黑模式配色
- 处理移动端（< 768px）导航抽屉、单列布局、表格横向滚动、图表自适应
- 调整主题色、圆角、侧边栏宽度、移动端断点等全局视觉参数

## 核心架构

### 1. 全局配置

所有可调参数集中在 `Front-End/src/config/appConfig.ts` 的 `theme` 节点：

```ts
theme: {
  storageKey: 'financial-workbench-theme', // localStorage 键
  defaultMode: 'light',                    // light | dark
  primaryColor: '#2f6bff',
  borderRadius: 10,
  siderWidth: 232,
  siderCollapsedWidth: 80,
  mobileBreakpoint: 768,
}
```

`storageKey` 必须与 `Front-End/index.html` 首屏内联脚本中的键名一致，否则刷新会出现明暗闪烁。

### 2. 主题提供者

`Front-End/src/theme/ThemeProvider.tsx`：

- 维护 `mode`（`light | dark`）与 `resolved`（与 mode 一致，保留该字段便于组件按明暗分支）
- 把生效主题写入 `<html data-theme="light|dark">` 与 `color-scheme`，不做系统主题跟随
- 用 antd `ConfigProvider` 注入 `theme.defaultAlgorithm / darkAlgorithm` 与品牌 token
- 用 `@ant-design/plots` 的 `ConfigProvider` 注入 `common.theme = classic | classicDark`，让所有 G2 图表自动换主题
- 对外暴露 `useThemeMode()`，返回 `{ mode, resolved, isDark, setMode, toggleMode }`；组件内读取 antd token 时变量名统一用 `themeVars`，禁止用 `token`
- 首屏内联脚本只读 localStorage 的 `'dark'` 值，默认浅色，避免刷新闪白

`Front-End/src/main.tsx` 中用 `<ThemeProvider>` 包裹 `<AppRoutes />`。

### 3. CSS 变量

`Front-End/src/main.css` 定义两套变量（`:root` 与 `html[data-theme='dark']`）：

- 框架层：`--app-bg`、`--app-bg-gradient`、`--app-surface`、`--app-surface-muted`、`--app-border`、`--app-text`、`--app-text-secondary`、`--app-text-tertiary`、`--app-primary`、`--app-header-bg`、`--app-sider-bg`、`--app-shadow-*`、`--app-scrollbar`
- 列表/详情状态底色：`--app-tint-orange/gold/blue/green/purple/cyan`（浅色淡底，暗黑为低饱和透明色）、`--app-warning-border/text/strong`、`--app-neutral-tag-bg/border`
- 共享组件：`--cmp-*`（双指数比值对比图）、`--dr-*`（日涨跌幅分析）、`--chart-panel-*`（RSI/MACD 图表容器）

业务页面写样式时优先使用这些变量，不要在 JSX 里新增 `#fff`、`#333`、`#fafafa` 这类固定明色，否则暗黑模式会残留白底/深字。

### 4. 布局与响应式

`Front-End/src/layouts/MainLayout.tsx` + `main.css`：

- 桌面（≥ 768px）：固定深色侧栏 + 吸顶半透明顶栏 + 内容卡片
- 移动（< 768px）：隐藏侧栏，改为左侧 Drawer；顶栏保留菜单按钮、面包屑、标题、主题入口、使用手册
- 内容区统一使用 `.app-content-inner`，其内边距变量 `--app-content-padding` 供首页 Hero 负边距对齐
- 共享组件 `BuyPointActionGroup` 使用 `.buy-point-action-group`：桌面三列、移动单列（`minmax(0, 1fr)` 防止内容把轨道撑宽）
- 移动端全局表格容器横向滚动、Card 内边距收紧、Alert 字号缩小
- 详情页等不在菜单配置中的路由：按路径前缀匹配上级菜单，面包屑追加「> 详情」，顶栏标题显示「详情」

## 改动流程

1. 先读对应页面/组件现有内联颜色与宽度设置
2. 能复用现有 `--app-*` / 组件变量就复用；确需新色板时在 `main.css` 的两套变量中同时补齐
3. 检查 G2 图表：canvas 不识别 CSS 变量，图表配置里的颜色仍用具体色值；只有容器/说明文字用 CSS 变量
4. `Drawer`、`Modal` 等 antd 6 组件宽度优先用 `styles={{ wrapper: { width: ... } }}`，不要用已废弃的 `width` 属性
5. 移动端验证至少覆盖：首页、一个列表页、一个详情页；确认无横向滚动条、按钮文字不被压没、表格可横向滑动
6. 完成后运行：
   - `npx tsc --noEmit -p tsconfig.app.json`（过滤本次文件，仓库存在历史遗留报错）
   - `npm test`
   - `npx vite build --outDir dist-verify --emptyOutDir`（避免 `dist` 被 root 占用导致清理失败）

## 已知坑

- 只改 antd `ConfigProvider` 不够：JSX 里硬编码的 `background: '#fff'`、`color: '#333'` 不会跟随暗黑
- G2 tooltip 是 DOM，需在 `main.css` 用 `html[data-theme='dark'] .g2-tooltip` 单独覆盖
- canvas 不识别 CSS 变量：图表配置里的坐标轴标题/网格线/系列色仍写具体色值；中性元素用 `#8c8c8c` 这类明暗背景都可辨识的中间灰，语义色（红涨绿跌/系列色）保持不变
- MACD/RSI 等共享组件中的浅色渐变面板、说明底色要改用 `--chart-panel-*` / `--app-surface-muted`
- 列表页买点标签的淡色底（`#f6ffed/#e6f7ff/#f9f0ff/#e6fffb/#fff7e6`）必须改用 `--app-tint-*`，否则暗黑下会出现刺眼亮块
- antd `Progress` 的 `trailColor="#f0f0f0"`、`#e8e8e8` 等浅灰在暗黑下不协调，直接删除该属性走 antd 默认色
- 列表/详情页若把接口返回值直接塞进 Table 或 `useMemo`，接口异常返回 HTML/对象时会抛 `rawData.some is not a function` / `data.forEach is not a function` 导致整页空白；`setData` 前必须加 `Array.isArray` 守卫，并给出空状态提示
- `localStorage` 中主题键写入失败（隐私模式）时应静默回退，不影响页面
- 移动端网格列必须写 `minmax(0, 1fr)`，否则 `white-space: nowrap` 的按钮/标题会把网格撑出视口
