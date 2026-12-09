/** 列表页「自选 / 自定义分组」本地存储与字段映射（列表页维护、详情页复用） */
export interface FavoriteGroupStoreConfig {
  /** 自选列表 localStorage 键；null 表示该品类列表页不支持自选 */
  selectedStorageKey: string | null;
  /** 自定义分组 tabs localStorage 键；null 表示该品类列表页不支持自定义分组 */
  customTabsStorageKey: string | null;
  /** 自定义分组标的 localStorage 键；null 表示该品类列表页不支持自定义分组 */
  customItemsStorageKey: string | null;
  /** 标的唯一标识字段名（如「代码」「指数代码」「基金代码」） */
  idField: string;
  /** 标的名称字段名（如「名称」「指数简称」「symbol」） */
  nameField: string;
  /** 品类名称，用于详情页操作提示文案（股票/指数/期货/基金） */
  itemLabel: string;
}

/**
 * 全局可配置参数统一入口。
 *
 * 约定：
 * - 只放「跨页面复用 / 影响回测与展示口径」的参数，改这里即可全局生效；
 * - 页面内一次性 UI 文案、分页 pageSize、局部抽样步长、设计颜色等仍留在各自页面/组件。
 */
export const appConfig = {
  /**
   * 功能模块开关：关闭后整块隐藏对应功能（组件、入口按钮与相关文案均不展示）。
   */
  features: {
    /**
     * MACD 相关功能：详情页「MACD 技术指标」、列表页「最低 MACD 柱下一周期月K标记」导出入口、
     * 使用手册与 RSI 知识页中的 MACD 文案。默认关闭、不展示。
     */
    macd: true,
  },

  /**
   * 全局主题与响应式布局配置。
   * 主题模式支持浅色 / 暗黑两档，用户选择持久化到 localStorage。
   */
  theme: {
    /** 主题模式持久化键（index.html 首屏脚本需与之一致，避免刷新闪白） */
    storageKey: 'financial-workbench-theme',
    /** 默认主题模式：light = 浅色 */
    defaultMode: 'light' as 'light' | 'dark',
    /** 品牌主色 */
    primaryColor: '#2f6bff',
    /** 全局卡片圆角 */
    borderRadius: 10,
    /** 侧边栏展开宽度（px） */
    siderWidth: 232,
    /** 侧边栏收起宽度（px） */
    siderCollapsedWidth: 80,
    /** 移动端断点（px）：小于该值使用抽屉式导航 */
    mobileBreakpoint: 768,
  },

  /**
   * 列表页「自选 / 自定义分组」存储配置：列表页负责读写，详情页「加入自选 / 加入分组 / 移出分组」
   * 复用同一份 localStorage 数据，保证两处完全互通。
   */
  favoriteGroups: {
    /** A 股个股：非交易时间列表（OutTrading） */
    aStock: {
      selectedStorageKey: 'OutTrading-selectedStocks',
      customTabsStorageKey: 'OutTrading-customTabs',
      customItemsStorageKey: 'OutTrading-customStocks',
      idField: '代码',
      nameField: '名称',
      itemLabel: '股票',
    },
    /** A 股指数列表 */
    aIndex: {
      selectedStorageKey: 'selectedIndices',
      customTabsStorageKey: 'IndexPage-customTabs',
      customItemsStorageKey: 'IndexPage-customIndices',
      idField: '指数代码',
      nameField: '指数简称',
      itemLabel: '指数',
    },
    /** 港股个股：非交易时间列表（HkOutTrading） */
    hkStock: {
      selectedStorageKey: 'HkOutTrading-selectedStocks',
      customTabsStorageKey: 'HkOutTrading-customTabs',
      customItemsStorageKey: 'HkOutTrading-customStocks',
      idField: '代码',
      nameField: '中文名称',
      itemLabel: '股票',
    },
    /** 港股指数列表 */
    hkIndex: {
      selectedStorageKey: 'HkIndexPage-selectedIndices',
      customTabsStorageKey: 'HkIndexPage-customTabs',
      customItemsStorageKey: 'HkIndexPage-customIndices',
      idField: '代码',
      nameField: '名称',
      itemLabel: '指数',
    },
    /** 外盘期货列表 */
    foreignFutures: {
      selectedStorageKey: 'futuresQuotes-selected',
      customTabsStorageKey: 'FuturesQuotes-customTabs',
      customItemsStorageKey: 'FuturesQuotes-customFutures',
      idField: 'code',
      nameField: 'symbol',
      itemLabel: '期货',
    },
    /** 开放式基金：仅自选，不支持自定义分组 */
    fund: {
      selectedStorageKey: 'selectedFunds',
      customTabsStorageKey: null,
      customItemsStorageKey: null,
      idField: '基金代码',
      nameField: '基金名称',
      itemLabel: '基金',
    },
  } satisfies Record<string, FavoriteGroupStoreConfig>,

  http: {
    /** 请求超时（毫秒） */
    timeoutMs: 120 * 1000,
    /**
     * 中证指数历史查询起始日：A 股最早交易日为 1990-12-19。
     * 接口在起始日早于指数首条真实数据时会补一条同值占位行，由 cleanCsindexHistory 统一剔除。
     */
    indexHistoryStartDate: '19901219',
  },

  batch: {
    /** 单个标的取数/计算失败后的重试次数（不含首次尝试） */
    fetchRetryCount: 1,
    /** 重试间隔（毫秒） */
    retryDelayMs: 500,
    /** 批量买点计算默认并发数（与 Worker 池上限一致） */
    concurrency: 4,
    /** 买入&卖出报告导出的批量并发数 */
    reportConcurrency: 8,
  },

  worker: {
    /** Worker 池上限（受限并发，避免一次性占满 CPU 核） */
    maxWorkers: 4,
  },

  rsi: {
    /** RSI 预热点数：前 N 个点为固定值 50（无统计意义），计算分位时剔除 */
    warmup: 6, // RSI6

    /** as-of 回测窗口（月数）：默认 120 个月 = 10 年 */
    asOfWindowMonths: 120,

    /** 最小有效样本门槛（月&季、周/月单周期共用）：默认 60 个 = 5 年 */
    minSampleCount: 60,

    /** 月&季 RSI6 百分位策略 */
    monthlyQuarterly: {
      /**
       * 星级 → 买入分位（月/季独立配置，各自需 ≤ 对应分位；星级越高越严格）
       * 默认月、季取相同值，保持原口径不变
       */
      levelRules: [
        { level: 5, monthlyPercentile: 2, quarterlyPercentile: 2 },
        { level: 3, monthlyPercentile: 5, quarterlyPercentile: 5 },
        { level: 1, monthlyPercentile: 10, quarterlyPercentile: 10 },
      ] as { level: number; monthlyPercentile: number; quarterlyPercentile: number }[],

      /**
       * 卖出星级 → 卖出分位（月/季独立配置，各自需 ≥ 对应分位；星级越高越严格）
       * ★1 为卖出触发档；★3/★5 仅用于标注卖出强度（颜色更深），不改变卖出动作。
       */
      sellLevelRules: [
        { level: 1, monthlyPercentile: 90, quarterlyPercentile: 90 },
        { level: 3, monthlyPercentile: 95, quarterlyPercentile: 95 },
        { level: 5, monthlyPercentile: 98, quarterlyPercentile: 98 },
      ] as { level: number; monthlyPercentile: number; quarterlyPercentile: number }[],
    },

    /** 周/月单周期 RSI6 百分位策略（分位各自独立） */
    singlePeriod: {
      weekly: {
        /** 周RSI6 买入分位（≤ 建仓） */
        buyPercentile: 1,
        /** 周RSI6 卖出分位（≥ 且收益率达标时卖出） */
        sellPercentile: 90,
      },
      monthly: {
        /** 月RSI6 买入分位（≤ 建仓/加仓） */
        buyPercentile: 3,
        /** 月RSI6 卖出分位（≥ 且收益率达标时卖出） */
        sellPercentile: 90,
      },
    },
  },

  chart: {
    /** 指数指标图（IndexMetrics） */
    indexMetrics: {
      /** 日频数据抽样步长（先算指标再抽样，仅影响展示密度） */
      dailySampleRate: 10,
      /** 日频判定阈值：相邻日期间隔中位数 ≤ 该天数即视为日频 */
      dailyGapThresholdDays: 10,
      /** 日频波动率年化系数：A 股每年约 252 个交易日（稀疏数据按 365/间隔 推断） */
      tradingDaysPerYear: 252,
      /** 波动率滚动窗口（观测点数）：日频约 1 个交易月 */
      dailyVolWindow: 20,
      /** 波动率滚动窗口（观测点数）：稀疏数据约 1 年 */
      sparseVolWindow: 12,
    },

    /** 日收益率分布图 */
    dailyReturn: {
      /** 正态分布直方图分箱数量 */
      binCount: 50,
      /** 涨幅榜 / 跌幅榜各取前 N 个交易日 */
      rankSize: 30,
    },

    /** 双指数比值对比图 */
    indexComparison: {
      /** 低区阈值：低于该分位填充绿色 */
      lowPercentile: 5,
      /** 高区阈值：高于该分位填充红色 */
      highPercentile: 95,
      /** 低区填充色 */
      lowColor: 'rgba(82, 196, 26, 0.62)',
      /** 高区填充色 */
      highColor: 'rgba(113, 8, 14, 1)',
      /** 累计年化收益率差图：至少持有满该自然日数才展示年化点，避免短窗口年化被极端放大 */
      annualizedMinDays: 365,
    },

    /** 大盘拥挤度高亮分位阈值 */
    congestionPercentile: 99,

    /** 详情页「各周期 RSI6·历史分位参考」展示的分位（升序，改这里即可调整列） */
    rsiPercentileRefs: [2, 5, 10, 90] as number[],

    /** 详情页「各周期 RSI6·历史分位参考」窗口定义 */
    rsiPercentileWindows: [
      { key: 'full', label: '全历史', years: null },
      { key: '10y', label: '近10年', years: 10 },
      { key: '5y', label: '近5年', years: 5 },
      { key: '3y', label: '近3年', years: 3 },
    ] as { key: 'full' | '10y' | '5y' | '3y'; label: string; years: number | null }[],

    /**
     * MACD 详情页峰值买点口径。
     *
     * 红色峰值买点属于右侧交易：峰值本身需要等待后续周期数据确认，存在确认延迟；
     * 默认最多延迟 n=1 个周期（峰值后下一根才确认买点），见 peakConfirmLags。
     * 仅月/季参与买点判定；日K数据过密、周K仅保留 MACD 图，均不标记。
     */
    macd: {
      /** MACD 参数（快线 / 慢线 / 信号线） */
      macdParams: { fastPeriod: 12, slowPeriod: 26, signalPeriod: 9 },
      /**
       * 月K最低柱标记的最小月K样本数：MACD 预热约等于「慢线 26 + 信号线 9」，
       * 默认 35 根；最低柱索引必须 ≥ 该门槛 - 1，否则不产生标记。
       * 详情页 MacdFilterMark 月K与「最低 MACD 柱月K标记」导出共用。
       */
      minMonthlyBars: 35,

      /**
       * 峰值判定时 DEA÷DIF 的固定上限。
       * 设为 Infinity 表示不设上限，所有高于显示下限的有效比值都参与峰值判定。
       */
      peakRatioCap: Infinity,
      /**
       * 峰值检测回看窗口（根）：月6 / 季4（季约 1 年）。
       * 仅月/季参与 MACD 买点判定；日K数据过密、周K仅保留 MACD 图，均不标记。
       * 同时作为 MACD 柱连续为负区间「最小柱标记」的区间长度门槛 n（仅月/季）。
       */
      peakWindows: { monthly: 6, quarterly: 4 } as Record<
        'monthly' | 'quarterly',
        number
      >,
      /**
       * 峰值确认滞后（根）：峰值后第 N 根才确认买点（as-of，不使用确认日之后的数据）。
       * 红色峰值买点为右侧交易，需等待下一周期数据判断，默认最多延迟 n=1 个周期；
       * 仅月/季参与买点判定（日K、周K不标记），月/季可分别配置。
       */
      peakConfirmLags: { monthly: 1, quarterly: 1 } as Record<
        'monthly' | 'quarterly',
        number
      >,
    },
  },
};
