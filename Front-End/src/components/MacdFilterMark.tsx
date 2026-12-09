import React, { memo, useEffect, useMemo, useState, useTransition } from 'react';
import { Button, DatePicker, Empty, Space, Spin, Table, Tag } from 'antd';
import { CalendarOutlined, InfoCircleOutlined, RightOutlined } from '@ant-design/icons';
import { DualAxes } from '@ant-design/plots';
import moment from 'moment';
import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';
import {
  aggregateKLineByPeriod,
  calculateMACD,
  filterMacdBarMarksByMinIndex,
  findConfirmedPeaks,
  findMacdBarReboundMarks,
  mapConfirmedPeakRows,
} from '@/utils/stockUtils';
import type { KLineData } from '@/utils/stockUtils';
import { appConfig } from '@/config/appConfig';

type MacdType = 'stock' | 'index' | 'fund' | 'commodity';

interface MacdFilterMarkProps {
  /** 日 K 数据（只需 日期 + 收盘；基金场景下 收盘 为累计收益率） */
  data: KLineData[];
  /**
   * 标的类型：股票 / 指数 / 基金 / 大宗商品。
   * MACD 计算口径一致，仅影响价格/收益率文案（基金为「累计收益率」）。
   */
  type?: MacdType;
  /**
   * 可见周期，默认展示全部四周期（日/周/月/季）。
   * 基金等场景仅有月/季数据时，可传 ['monthly', 'quarterly']。
   */
  visiblePeriods?: MacdPeriodKey[];
}

type MacdPeriodKey = 'daily' | 'weekly' | 'monthly' | 'quarterly';

interface MacdPeriodMeta {
  key: MacdPeriodKey;
  /** 周期中文名，如「日K」 */
  label: string;
  /** 周期主题色（概览圆点） */
  color: string;
}

interface MacdRow extends KLineData {
  __MACD_DIF__: number;
  __MACD_DEA__: number;
  __MACD_BAR__: number;
  /** DEA − DIF（= −MACD柱 / 2） */
  __MACD_DEA_MINUS_DIF__: number;
  /** DEA ÷ DIF；DIF = 0 时为 null */
  __MACD_DEA_DIV_DIF__: number | null;
}

interface MacdPeriodResult {
  meta: MacdPeriodMeta;
  /** 当前（最后一根）DIF / DEA / MACD 柱 */
  latest: { dif: number; dea: number; bar: number; date: string } | null;
  /** 是否存在有效比值（DIF ≠ 0），无有效比值时不展示比值图例 */
  hasRatio: boolean;
  /** 峰值检测窗口；null 表示该周期不标记峰值（日K、周K） */
  peakWindow: number | null;
  /** 峰值确认滞后（根）；null 表示该周期不标记峰值（日K、周K） */
  peakConfirmLag: number | null;
  /** 红色峰值圆点对应的买点记录 */
  peakRows: MacdPeakRow[];
  /** 最低 MACD 柱下一周期价格线标记记录 */
  barMarkerRows: MacdBarMarkerRow[];
  /** 图表配置 */
  chartConfig: Record<string, unknown>;
}

/** 最低 MACD 柱下一周期价格线标记行（表格数据） */
interface MacdBarMarkerRow {
  /** 最低 MACD 柱日期 */
  minDate: string;
  /** 最低 MACD 柱值 */
  minBar: number;
  /** 最低 MACD 柱的收盘价/指数/累计收益率 */
  minClose: number;
  /** 连续负值区间长度 */
  runLength: number;
  /** 下一周期（确认）日期 */
  confirmDate: string;
  /** 下一周期收盘价/指数/累计收益率 */
  confirmClose: number;
  /** 下一周期 MACD 柱值 */
  confirmBar: number;
}

/** DEA÷DIF 峰值买点行（峰值列取峰值日数据；买入列取峰值后第 N 根确认日数据） */
interface MacdPeakRow {
  /** 峰值日期（图中红点位置） */
  peakDate: string;
  /** 峰值收盘价（基金为累计收益率） */
  peakClose: number;
  /** 峰值 DEA÷DIF */
  peakRatio: number;
  /** 峰值日 MACD 柱值 */
  macd: number;
  /** 峰值日 DEA */
  dea: number;
  /** 峰值日 DIFF */
  dif: number;
  /** 买入/确认日期（峰值后第 N 根） */
  buyDate: string;
  /** 买入收盘价（基金为累计收益率；确认日数据） */
  buyClose: number;
}

/** 可点击图例对应的数据系列键（MACD 柱的正/负两个图例共用 bar） */
type MacdLegendKey = 'bar' | 'dif' | 'dea' | 'deaMinusDif' | 'ratio' | 'price';

/** 图例项定义 */
interface MacdLegendItem {
  key: MacdLegendKey;
  label: string;
  color: string;
  symbol: string;
}

/** 策略/峰值参数取自 appConfig.chart.macd */
const {
  macdParams: MACD_PARAMS,
  peakWindows: RATIO_PEAK_WINDOWS,
  peakConfirmLags: RATIO_PEAK_CONFIRM_LAGS,
  peakRatioCap: RATIO_PEAK_CAP,
  minMonthlyBars: MACD_MIN_MONTHLY_BARS,
} = appConfig.chart.macd;

/** 本组件展示参数（颜色 / 样式 / 高度 / 留白） */
const MACD_COLORS = {
  dif: '#fa8c16',
  dea: '#1890ff',
  deaMinusDif: '#722ed1',
  deaDivDif: '#eb2f96',
  barUp: '#cf1322',
  barDown: '#3f8600',
  // 价格线在浅色/暗黑背景下都需可辨识，统一使用中性灰
  priceLine: '#8c8c8c',
  ratioPeak: '#ff4d4f',
  barMarker: '#d48806',
  priceMarker: '#08979c',
  barMarkerText: '#874d00',
  priceMarkerText: '#006d75',
};
const MACD_PERIOD_COLORS = {
  daily: '#80a02f',
  weekly: '#52c41a',
  monthly: '#1890ff',
  quarterly: '#7014fa',
};
const RATIO_DISPLAY_PERCENTILES = { low: 2, high: 98 };
const RATIO_DISPLAY_PADDING_RATIO = 0.05;
const PRICE_LINE_BASE_PADDING_RATIO = 0.05;
const PRICE_LINE_BOTTOM_PADDING_RATIO = 0.9;
const PRICE_LINE_STYLE = { lineWidth: 1.3, opacity: 0.7 };
const MACD_LINE_STYLE = { lineWidth: 1.5 };
const MACD_BAR_STYLE = { maxWidth: 12 };
const RATIO_LINE_STYLE = { lineWidth: 1, opacity: 0.35 };
const MACD_CHART_HEIGHT = 300;
const MARKER_STYLE = { radius: 5, strokeWidth: 1.5 };
const RATIO_PEAK_MARKER_STYLE = {
  radius: 4,
  strokeWidth: 2,
  textFontSize: 10,
  textOffsetAbove: -8,
  textOffsetBelow: 12,
};

/** 图表标题统一展示的参数口径 */
const MACD_TITLE = `MACD(${MACD_PARAMS.fastPeriod},${MACD_PARAMS.slowPeriod},${MACD_PARAMS.signalPeriod})`;

/** 图表配色：DIF / DEA / DEA−DIF / DEA÷DIF 折线，以及 MACD 柱正负色（A 股习惯：红涨绿跌） */
const DIF_COLOR = MACD_COLORS.dif;
const DEA_COLOR = MACD_COLORS.dea;
const DEA_MINUS_DIF_COLOR = MACD_COLORS.deaMinusDif;
const DEA_DIV_DIF_COLOR = MACD_COLORS.deaDivDif;
const MACD_BAR_UP_COLOR = MACD_COLORS.barUp;
const MACD_BAR_DOWN_COLOR = MACD_COLORS.barDown;
/** 指数 / 收盘价 / 累计收益率折线颜色 */
const INDEX_LINE_COLOR = MACD_COLORS.priceLine;

/** 图例排列：颜色块 + 线型符号 + 名称；每个周期图独立过滤 */
const MACD_LEGEND_ITEMS: MacdLegendItem[] = [
  { key: 'bar', label: 'MACD柱为正', color: MACD_BAR_UP_COLOR, symbol: '■' },
  { key: 'bar', label: 'MACD柱为负', color: MACD_BAR_DOWN_COLOR, symbol: '■' },
  { key: 'dif', label: 'DIFF', color: DIF_COLOR, symbol: '━' },
  { key: 'dea', label: 'DEA', color: DEA_COLOR, symbol: '━' },
  { key: 'deaMinusDif', label: 'DEA-DIF', color: DEA_MINUS_DIF_COLOR, symbol: '━' },
  { key: 'ratio', label: 'DEA÷DIF（独立缩放）', color: DEA_DIV_DIF_COLOR, symbol: '━' },
  { key: 'price', label: '价格线', color: INDEX_LINE_COLOR, symbol: '━' },
];

const MACD_PERIODS: MacdPeriodMeta[] = [
  { key: 'daily', label: '日K', color: MACD_PERIOD_COLORS.daily },
  { key: 'weekly', label: '周K', color: MACD_PERIOD_COLORS.weekly },
  { key: 'monthly', label: '月K', color: MACD_PERIOD_COLORS.monthly },
  { key: 'quarterly', label: '季K', color: MACD_PERIOD_COLORS.quarterly },
];

/**
 * DEA÷DIF 峰值检测参数统一取自 appConfig.chart.macd：
 * - peakWindows：回看窗口（月6 / 季4，季约 1 年）
 * - peakConfirmLags：峰值确认滞后（默认 1，即峰值后的第 1 根确认买点）
 * 红色峰值买点属于右侧交易：需等待下一周期数据确认，默认最多延迟 n=1 个周期。
 * 仅月/季参与买点判定；日K数据点过密、周K仅保留 MACD 图，均不标记峰值与最低柱。
 *
 * 金色/青色标记：MACD 柱连续为负区间长度至少为 peakWindows 根时，取整个区间的最小值；
 * 区间内或区间结束后出现高于该最小值的柱时，金色圆点标记最低 MACD 柱（保留原标记），
 * 青色圆点标记最低柱下一周期（confirmIndex）对应的价格线位置；每段一组。
 * 与红色峰值买点相互独立，仅做展示。日K、周K不标记。
 */

/** 各周期峰值确认滞后的最大值：用于顶部口径说明文案，避免写死延迟周期数 */
const MAX_PEAK_CONFIRM_LAG = Math.max(...Object.values(RATIO_PEAK_CONFIRM_LAGS));

/** 峰值窗口文案：月6 / 季4，季约 1 年；同时作为连续负值区间最小柱标记的 n */
const PEAK_WINDOW_TEXT = `月${RATIO_PEAK_WINDOWS.monthly} / 季${RATIO_PEAK_WINDOWS.quarterly}`;

/** 参与 MACD 买点判定（红色峰值买点 + 最低柱标记）的周期：仅月/季 */
type MacdPeakPeriodKey = 'monthly' | 'quarterly';
const isMacdPeakPeriod = (key: MacdPeriodKey): key is MacdPeakPeriodKey =>
  key === 'monthly' || key === 'quarterly';

/** 峰值标记配色 */
const RATIO_PEAK_COLOR = MACD_COLORS.ratioPeak;
/** 最低 MACD 柱的金色标记配色（保留原标记，已加深） */
const MACD_BAR_MARKER_COLOR = MACD_COLORS.barMarker;
/** 最低 MACD 柱下一周期在价格线上的青色标记配色（已加深） */
const PRICE_MARKER_COLOR = MACD_COLORS.priceMarker;
/** 两个标记的图例文字加深色 */
const MACD_BAR_MARKER_TEXT_COLOR = MACD_COLORS.barMarkerText;
const PRICE_MARKER_TEXT_COLOR = MACD_COLORS.priceMarkerText;

/** 构建最低 MACD 柱下一周期价格线标记表格列 */
const buildBarMarkerColumns = (priceLabel: string) => [
  {
    title: '最低MACD柱日期',
    dataIndex: 'minDate',
    key: 'minDate',
    width: 120,
    render: (text: string) => moment(text).format('YYYY-MM-DD'),
  },
  {
    title: '最低MACD柱',
    dataIndex: 'minBar',
    key: 'minBar',
    align: 'right' as const,
    width: 110,
    render: (value: number) => (
      <span
        style={{
          color: value >= 0 ? MACD_BAR_UP_COLOR : MACD_BAR_DOWN_COLOR,
          fontWeight: 600,
        }}
      >
        {value.toFixed(2)}
      </span>
    ),
  },
  {
    title: `最低柱${priceLabel}`,
    dataIndex: 'minClose',
    key: 'minClose',
    align: 'right' as const,
    width: 130,
    render: (value: number) => value?.toFixed(2),
  },
  {
    title: '连续负值柱数',
    dataIndex: 'runLength',
    key: 'runLength',
    align: 'right' as const,
    width: 110,
  },
  {
    title: '下一周期日期',
    dataIndex: 'confirmDate',
    key: 'confirmDate',
    width: 120,
    render: (text: string) => moment(text).format('YYYY-MM-DD'),
  },
  {
    title: `下一周期${priceLabel}`,
    dataIndex: 'confirmClose',
    key: 'confirmClose',
    align: 'right' as const,
    width: 140,
    render: (value: number) => value?.toFixed(2),
  },
  {
    title: '下一周期MACD',
    dataIndex: 'confirmBar',
    key: 'confirmBar',
    align: 'right' as const,
    width: 120,
    render: (value: number) => (
      <span
        style={{
          color: value >= 0 ? MACD_BAR_UP_COLOR : MACD_BAR_DOWN_COLOR,
          fontWeight: 500,
        }}
      >
        {value.toFixed(2)}
      </span>
    ),
  },
];

/** 构建红色峰值买点表格列（买入价格列标题随标的类型切换） */
const buildPeakTableColumns = (priceLabel: string) => [
  {
    title: '峰值日期',
    dataIndex: 'peakDate',
    key: 'peakDate',
    width: 110,
    render: (text: string) => moment(text).format('YYYY-MM-DD'),
  },
  {
    title: `峰值${priceLabel}`,
    dataIndex: 'peakClose',
    key: 'peakClose',
    align: 'right' as const,
    width: 120,
    render: (value: number) => value?.toFixed(2),
  },
  {
    title: `买入${priceLabel}（N根后）`,
    dataIndex: 'buyClose',
    key: 'buyClose',
    align: 'right' as const,
    width: 170,
    render: (value: number, row: MacdPeakRow) => (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-end',
          lineHeight: 1.4,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        <span style={{ fontWeight: 600 }}>{value?.toFixed(2)}</span>
        <span style={{ fontSize: 10, color: 'var(--app-text-secondary)' }}>
          {moment(row.buyDate).format('YYYY-MM-DD')}
        </span>
      </div>
    ),
  },
  {
    title: 'DEA÷DIF',
    dataIndex: 'peakRatio',
    key: 'peakRatio',
    align: 'right' as const,
    width: 110,
    render: (value: number) => (
      <span style={{ color: RATIO_PEAK_COLOR, fontWeight: 600 }}>{value.toFixed(2)}</span>
    ),
  },
  {
    title: 'MACD',
    dataIndex: 'macd',
    key: 'macd',
    align: 'right' as const,
    width: 100,
    render: (value: number) => (
      <span
        style={{
          color: value >= 0 ? MACD_BAR_UP_COLOR : MACD_BAR_DOWN_COLOR,
          fontWeight: 500,
        }}
      >
        {value.toFixed(2)}
      </span>
    ),
  },
  {
    title: 'DEA',
    dataIndex: 'dea',
    key: 'dea',
    align: 'right' as const,
    width: 100,
    render: (value: number) => (
      <span style={{ color: DEA_COLOR, fontWeight: 500 }}>{value.toFixed(2)}</span>
    ),
  },
  {
    title: 'DIFF',
    dataIndex: 'dif',
    key: 'dif',
    align: 'right' as const,
    width: 100,
    render: (value: number) => (
      <span style={{ color: DIF_COLOR, fontWeight: 500 }}>{value.toFixed(2)}</span>
    ),
  },
];

/** 样式常量：与 RsiFilterMark 的图表容器保持一致，保证同一详情页视觉统一 */
const chartContainerStyle: React.CSSProperties = {
  background: 'var(--chart-panel-bg)',
  border: '1px solid var(--chart-panel-border)',
  borderRadius: 8,
  padding: '12px 16px',
  boxShadow: 'var(--chart-panel-shadow)',
};
const chartLabelStyle: React.CSSProperties = {
  fontWeight: 600,
  fontSize: 14,
  marginBottom: 8,
  color: 'var(--chart-panel-text)',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
};
const sectionAccentStyle = (color: string): React.CSSProperties => ({
  display: 'inline-block',
  width: 4,
  height: 16,
  borderRadius: 2,
  background: color,
});
const sectionSubStyle: React.CSSProperties = {
  fontSize: 12,
  color: 'var(--chart-panel-subtext)',
  fontWeight: 400,
  marginLeft: 4,
};

/** 可折叠 Card（默认展开），折叠状态组件内部自管，避免父组件重渲染 */
const CollapsibleCard: React.FC<{
  title: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}> = ({ title, defaultOpen = true, children }) => {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div
      style={{
        border: '1px solid var(--app-border)',
        borderRadius: 8,
        background: 'var(--app-surface)',
        overflow: 'hidden',
      }}
    >
      <div
        onClick={() => setOpen((prev) => !prev)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '10px 14px',
          background: 'var(--app-surface-muted)',
          borderBottom: open ? '1px solid var(--app-border)' : 'none',
          cursor: 'pointer',
          userSelect: 'none',
        }}
      >
        <RightOutlined
          style={{
            fontSize: 12,
            color: 'var(--app-text-secondary)',
            transition: 'transform 0.2s ease',
            transform: open ? 'rotate(90deg)' : 'rotate(0deg)',
          }}
        />
        {title}
      </div>
      {open ? <div style={{ padding: '12px 14px' }}>{children}</div> : null}
    </div>
  );
};

/** 数值格式化：保留两位小数，空值显示 -- */
const formatValue = (value: number | null | undefined) =>
  typeof value === 'number' && Number.isFinite(value) ? value.toFixed(2) : '--';

/**
 * 构建单个周期的 MACD 图表配置。
 *
 * 使用 DualAxes 叠加三个同 X 视图：
 * - 主视图：DIF / DEA / DEA-DIF 三条折线，并优先负责 shared tooltip；
 * - 柱状视图：MACD 柱（以 0 为基准，正红负绿）；
 * - 比值视图：DEA/DIF 折线（实线），使用右侧独立 y 轴；DIF=0 时无定义，显示为断点。
 *
 * `hidden` 为当前周期被图例过滤掉的数据系列：对应折线/柱/比值不再绘制，
 * tooltip 优先挂在仍可见的主视图上（主视图全隐藏时依次回退到柱、比值）。
 *
 * 主视图与柱状视图使用相同的 y domain（包含 0），因此折线和柱状图的 0 轴严格对齐；
 * 比值视图不显示网格，避免与左轴网格重叠。
 */
const buildMacdChartConfig = (
  rows: MacdRow[],
  periodLabel: string,
  hidden: Set<MacdLegendKey>,
  peakWindow: number | null,
  peakConfirmLag: number,
  priceLineName: string,
  minMarkerIndex: number,
) => {
  const chartData = rows.map((row) => ({
    date: moment(row.日期).format('YYYY-MM-DD'),
    dif: row.__MACD_DIF__,
    dea: row.__MACD_DEA__,
    bar: row.__MACD_BAR__,
    deaMinusDif: row.__MACD_DEA_MINUS_DIF__,
    deaDivDif: row.__MACD_DEA_DIV_DIF__,
    // 价格线：指数/股票/商品为收盘价，基金为累计收益率
    price: Number(row.收盘),
  }));

  // 原有标记保留：金色圆点标在最低 MACD 柱。
  // 新增标记：青色圆点标在价格线上，x = 最低 MACD 柱的下一周期（confirmIndex），y = 该周期价格。
  // 两个标记只做展示，不参与红色峰值买点判定。
  const reboundMarks =
    peakWindow != null
      ? filterMacdBarMarksByMinIndex(
        findMacdBarReboundMarks(rows, peakWindow),
        minMarkerIndex,
      )
      : [];
  const macdBarMarkerData = reboundMarks.map((mark) => ({
    date: chartData[mark.index].date,
    bar: chartData[mark.index].bar,
  }));
  const priceMarkerData = reboundMarks
    .map((mark) => {
      const confirm = chartData[mark.confirmIndex];
      return confirm && Number.isFinite(confirm.price)
        ? { date: confirm.date, price: confirm.price }
        : null;
    })
    .filter((item): item is { date: string; price: number } => item != null);
  const barMarkerRows: MacdBarMarkerRow[] = reboundMarks.map((mark) => {
    const minRow = rows[mark.index];
    const confirmRow = rows[mark.confirmIndex];
    return {
      minDate: moment(minRow.日期).format('YYYY-MM-DD'),
      minBar: mark.bar,
      minClose: Number(minRow.收盘),
      runLength: mark.runLength,
      confirmDate: moment(confirmRow.日期).format('YYYY-MM-DD'),
      confirmClose: Number(confirmRow.收盘),
      confirmBar: mark.confirmBar,
    };
  });

  // 价格线：指数/股票/商品为收盘价，基金为累计收益率；独立右轴
  const priceData = chartData
    .filter((row) => Number.isFinite(row.price))
    .map((row) => ({ date: row.date, price: row.price }));
  let priceDomain: [number, number] | null = null;
  if (priceData.length > 0) {
    let min = priceData[0].price;
    let max = priceData[0].price;
    priceData.forEach(({ price }) => {
      if (price < min) min = price;
      if (price > max) max = price;
    });
    if (min === max) {
      min -= 1;
      max += 1;
    }
    const padding = (max - min) * PRICE_LINE_BASE_PADDING_RATIO || 1;
    // 底部额外留白把价格线整体向上平移，减少与 MACD 柱/线的重叠
    const bottomPadding = (max - min) * PRICE_LINE_BOTTOM_PADDING_RATIO;
    priceDomain = [min - padding - bottomPadding, max + padding];
  }

  // tooltip 按日期查表：hover 到任意一条折线时都能同时展示柱/DIFF/DEA/DEA-DIF/DEA÷DIF
  const barByDate = new Map(chartData.map((row) => [row.date, row.bar]));
  const difByDate = new Map(chartData.map((row) => [row.date, row.dif]));
  const deaByDate = new Map(chartData.map((row) => [row.date, row.dea]));
  const deaMinusDifByDate = new Map(chartData.map((row) => [row.date, row.deaMinusDif]));
  const deaDivDifByDate = new Map(chartData.map((row) => [row.date, row.deaDivDif]));
  const priceByDate = new Map(priceData.map((row) => [row.date, row.price]));

  // 折线数据转为长表：series=DIFF/DEA/DEA-DIF，value=对应数值；被图例过滤的系列不参与绘制
  const lineData = chartData.flatMap((row) => {
    const series: { date: string; series: string; value: number }[] = [];
    if (!hidden.has('dif')) series.push({ date: row.date, series: 'DIFF', value: row.dif });
    if (!hidden.has('dea')) series.push({ date: row.date, series: 'DEA', value: row.dea });
    if (!hidden.has('deaMinusDif')) {
      series.push({ date: row.date, series: 'DEA-DIF', value: row.deaMinusDif });
    }
    return series;
  });
  const lineVisible = lineData.length > 0;
  const barVisible = !hidden.has('bar');

  // 柱和折线共用同一 y domain（必须包含 0，柱才有正确的基准线）
  let yMin = 0;
  let yMax = 0;
  chartData.forEach((row) => {
    yMin = Math.min(yMin, row.bar, row.dif, row.dea, row.deaMinusDif);
    yMax = Math.max(yMax, row.bar, row.dif, row.dea, row.deaMinusDif);
  });
  // 单点或全 0 时补一个可用区间，避免零高度 domain
  if (yMin === yMax) {
    yMin -= 1;
    yMax += 1;
  }
  const yDomain = [yMin, yMax];

  // 比值使用独立缩放（右侧轴让给价格线，比值轴隐藏）：忽略 DIF=0 的 null 点。
  // DIF 接近 0 时比值会急剧放大，若用全量 min/max 会把正常区间压成一条直线，
  // 因此显示范围取 2%~98% 分位（tooltip 仍展示真实值），并开启 clip 裁剪越界尖峰。
  const ratios = chartData
    .map((row) => row.deaDivDif)
    .filter((value): value is number => value != null && Number.isFinite(value));
  let ratioMin = 0;
  let ratioMax = 0;
  if (ratios.length > 0) {
    const sortedRatios = [...ratios].sort((a, b) => a - b);
    const low = sortedRatios[
      Math.floor((sortedRatios.length - 1) * (RATIO_DISPLAY_PERCENTILES.low / 100))
    ];
    const high = sortedRatios[
      Math.ceil((sortedRatios.length - 1) * (RATIO_DISPLAY_PERCENTILES.high / 100))
    ];
    ratioMin = Math.min(0, low);
    ratioMax = Math.max(0, high);
    const padding = (ratioMax - ratioMin) * RATIO_DISPLAY_PADDING_RATIO || 1;
    ratioMin -= padding;
    ratioMax += padding;
  }
  const ratioDomain = [ratioMin, ratioMax];

  // 超出显示范围的比值钳制到上下边界（不置空），保证 DEA÷DIF 线在极端时段也连续可见；
  // tooltip 仍展示真实比值。
  const ratioPlotData = chartData.map((row) => ({
    date: row.date,
    ratioPlot:
      row.deaDivDif == null
        ? null
        : Math.min(ratioMax, Math.max(ratioMin, row.deaDivDif)),
  }));

  const ratioVisible = ratios.length > 0 && !hidden.has('ratio');

  // 峰值检测只用“可参与买点判定”的比值：
  // - 低于显示下限或高于固定上限 RATIO_PEAK_CAP（默认 100，DIF≈0 时可达成百上千）的极端值不参与，避免压制正常峰值；
  // - 略超 98% 分位的有效峰值（如季K 2024-06 的 1.91）仍可参与。
  const peakCap = Math.max(ratioMax, RATIO_PEAK_CAP);
  const trueRatios = chartData.map((row) => row.deaDivDif);
  const peakSource = trueRatios.map((ratio) =>
    ratio != null && ratio >= ratioMin && ratio <= peakCap ? ratio : null,
  );
  const confirmedPeaks =
    peakWindow != null
      ? findConfirmedPeaks(peakSource, peakWindow, peakConfirmLag, {
        requirePositive: true,
        // 确认回落用真实比值：显示裁剪产生的 null 不应阻止有效峰值确认
        confirmValues: trueRatios,
      })
      : [];
  const peakData = confirmedPeaks.map(({ peakIndex }) => {
    const trueRatio = peakSource[peakIndex] as number;
    const clampedRatio = Math.min(ratioMax, Math.max(ratioMin, trueRatio));
    return {
      date: chartData[peakIndex].date,
      ratioPeak: clampedRatio,
      label: trueRatio.toFixed(2),
      atTop: clampedRatio >= ratioMax - 1e-9,
    };
  });
  const peakRows: MacdPeakRow[] = mapConfirmedPeakRows(rows, confirmedPeaks).map(
    ({ peakIndex, confirmIndex, peakRow, confirmRow }) => ({
      // 峰值列：图中红点位置的真实数据
      peakDate: chartData[peakIndex].date,
      peakClose: peakRow.收盘,
      peakRatio: peakSource[peakIndex] as number,
      macd: chartData[peakIndex].bar,
      dea: chartData[peakIndex].dea,
      dif: chartData[peakIndex].dif,
      // 买入列：峰值后第 N 根确认日的数据（as-of）
      buyDate: chartData[confirmIndex].date,
      buyClose: confirmRow.收盘,
    }),
  );

  // shared tooltip：优先主折线，其次柱，最后比值；确保任意过滤组合下仍可查看数值
  const tooltipHost: 'line' | 'bar' | 'ratio' | null = lineVisible
    ? 'line'
    : barVisible
      ? 'bar'
      : ratioVisible
        ? 'ratio'
        : null;
  const tooltipConfig = {
    title: (datum: { date: string }) => moment(datum.date).format('YYYY-MM-DD'),
    items: [
      (datum: { date: string }) => ({
        name: priceLineName,
        color: INDEX_LINE_COLOR,
        value: formatValue(priceByDate.get(datum.date)),
      }),
      (datum: { date: string }) => ({
        name: 'MACD柱',
        color:
          (barByDate.get(datum.date) ?? 0) >= 0 ? MACD_BAR_UP_COLOR : MACD_BAR_DOWN_COLOR,
        value: formatValue(barByDate.get(datum.date)),
      }),
      (datum: { date: string }) => ({
        name: 'DIFF',
        color: DIF_COLOR,
        value: formatValue(difByDate.get(datum.date)),
      }),
      (datum: { date: string }) => ({
        name: 'DEA',
        color: DEA_COLOR,
        value: formatValue(deaByDate.get(datum.date)),
      }),
      (datum: { date: string }) => ({
        name: 'DEA-DIF',
        color: DEA_MINUS_DIF_COLOR,
        value: formatValue(deaMinusDifByDate.get(datum.date)),
      }),
      (datum: { date: string }) => ({
        name: 'DEA÷DIF',
        color: DEA_DIV_DIF_COLOR,
        value: formatValue(deaDivDifByDate.get(datum.date)),
      }),
    ],
  };

  /** 左轴配置：主折线可见时由主折线承担；主折线全隐藏时由柱状图承担，避免只剩柱时没有 y 轴 */
  const leftAxisConfig = {
    y: {
      title: `${periodLabel} · ${MACD_TITLE}`,
      grid: { line: { style: { lineDash: [3, 3] } } },
      label: { style: { fontSize: 11 } },
    },
  };

  const children: Record<string, unknown>[] = [];

  // 比值线放在最前面：先绘制（位于底层），避免密集实线遮挡柱和 DIFF/DEA
  if (ratioVisible) {
    children.push({
      data: ratioPlotData,
      type: 'line' as const,
      yField: 'ratioPlot',
      style: {
        stroke: DEA_DIV_DIF_COLOR,
        lineWidth: RATIO_LINE_STYLE.lineWidth,
        opacity: RATIO_LINE_STYLE.opacity,
      },
      scale: { y: { key: 'ratioY', independent: false, domain: ratioDomain } },
      // 右侧轴让给价格线；DEA÷DIF 保持独立缩放但不显示轴，峰值标签仍展示真实值
      axis: false,
      tooltip: tooltipHost === 'ratio' ? tooltipConfig : false,
    });
  }

  if (lineVisible) {
    children.push({
      data: lineData,
      type: 'line' as const,
      yField: 'value',
      colorField: 'series',
      style: { lineWidth: MACD_LINE_STYLE.lineWidth },
      scale: {
        y: { domain: yDomain },
        color: {
          domain: ['DIFF', 'DEA', 'DEA-DIF'],
          range: [DIF_COLOR, DEA_COLOR, DEA_MINUS_DIF_COLOR],
        },
      },
      axis: leftAxisConfig,
      tooltip: tooltipHost === 'line' ? tooltipConfig : false,
    });
  }

  if (barVisible) {
    children.push({
      data: chartData,
      type: 'interval' as const,
      yField: 'bar',
      style: {
        fill: (datum: { bar: number }) =>
          datum.bar >= 0 ? MACD_BAR_UP_COLOR : MACD_BAR_DOWN_COLOR,
        maxWidth: MACD_BAR_STYLE.maxWidth,
      },
      scale: { y: { domain: yDomain } },
      // 主折线全部隐藏时，由柱状图承担左 y 轴，避免只剩柱时没有刻度
      axis: lineVisible ? { y: false } : leftAxisConfig,
      tooltip: tooltipHost === 'bar' ? tooltipConfig : false,
    });
  }

  // 价格线：独立右轴，放在柱状图上层；隐藏 price 图例时不绘制
  if (priceDomain && !hidden.has('price')) {
    children.push({
      data: priceData,
      type: 'line' as const,
      yField: 'price',
      style: {
        stroke: INDEX_LINE_COLOR,
        lineWidth: PRICE_LINE_STYLE.lineWidth,
        opacity: PRICE_LINE_STYLE.opacity,
      },
      scale: { y: { key: 'priceY', independent: true, domain: priceDomain } },
      axis: {
        y: {
          position: 'right' as const,
          title: priceLineName,
          grid: false,
          label: { style: { fill: INDEX_LINE_COLOR, fontSize: 10 } },
        },
      },
      tooltip: false,
    });

    // 青色圆点：最低 MACD 柱的下一周期（confirmIndex），标在价格线上
    if (priceMarkerData.length > 0) {
      children.push({
        data: priceMarkerData,
        type: 'point' as const,
        yField: 'price',
        style: {
          fill: PRICE_MARKER_COLOR,
          stroke: '#ffffff',
          lineWidth: MARKER_STYLE.strokeWidth,
          r: MARKER_STYLE.radius,
        },
        scale: { y: { key: 'priceY', independent: true, domain: priceDomain } },
        axis: false,
        tooltip: false,
      });
    }
  }

  // 原有金色标记保留：最低 MACD 柱，放在价格线上层，避免被价格线遮挡
  if (barVisible && macdBarMarkerData.length > 0) {
    children.push({
      data: macdBarMarkerData,
      type: 'point' as const,
      yField: 'bar',
      style: {
        fill: MACD_BAR_MARKER_COLOR,
        stroke: '#ffffff',
        lineWidth: MARKER_STYLE.strokeWidth,
        r: MARKER_STYLE.radius,
      },
      scale: { y: { domain: yDomain } },
      axis: false,
      tooltip: false,
    });
  }

  // 峰值标记放在最后（最上层）：红圈 + 峰值数值，与比值线共用右侧 y 轴
  if (ratioVisible && peakData.length > 0) {
    children.push({
      data: peakData,
      type: 'point' as const,
      yField: 'ratioPeak',
      style: {
        fill: '#ffffff',
        stroke: RATIO_PEAK_COLOR,
        lineWidth: RATIO_PEAK_MARKER_STYLE.strokeWidth,
        r: RATIO_PEAK_MARKER_STYLE.radius,
      },
      scale: { y: { key: 'ratioY', independent: false, domain: ratioDomain } },
      axis: false,
      tooltip: false,
    });
    children.push({
      data: peakData,
      type: 'text' as const,
      yField: 'ratioPeak',
      textField: 'label',
      style: {
        fill: RATIO_PEAK_COLOR,
        fontSize: RATIO_PEAK_MARKER_STYLE.textFontSize,
        fontWeight: 600,
        textAlign: 'center',
        // 峰值达到显示范围顶部时把数值放到圆点下方，避免被画布上边缘裁掉
        textBaseline: (datum: { atTop: boolean }) => (datum.atTop ? 'top' : 'bottom'),
        dy: (datum: { atTop: boolean }) =>
          datum.atTop
            ? RATIO_PEAK_MARKER_STYLE.textOffsetBelow
            : RATIO_PEAK_MARKER_STYLE.textOffsetAbove,
      },
      scale: { y: { key: 'ratioY', independent: false, domain: ratioDomain } },
      axis: false,
      tooltip: false,
    });
  }

  return {
    chartConfig: {
      xField: 'date',
      height: MACD_CHART_HEIGHT,
      autoFit: true,
      clip: true,
      // 区间切换需要频繁重绘，关闭入场动画以减少卡顿
      animate: false,
      legend: false,
      tooltip: { showCrosshairs: true, shared: true },
      // x 轴配置放在顶层，确保各 mark 的 x guide 一致（否则后面 mark 的 axis 配置会覆盖/关闭 x 轴）
      axis: {
        x: {
          labelFormatter: (value: string) => moment(value).format('YYYYMMDD'),
          label: { style: { fontSize: 11 } },
        },
      },
      children,
    },
    peakRows,
    barMarkerRows,
  };
};

/**
 * MACD 技术指标（日/周/月/季）。
 *
 * 计算口径：DIF = EMA(收盘,快线) − EMA(收盘,慢线)，DEA = EMA(DIF,信号线)，MACD 柱 = 2 × (DIF − DEA)；
 * 默认快/慢/信号线为 12/26/9，可在 appConfig.chart.macd.macdParams 配置。
 * 图表额外展示两条派生线：DEA-DIF（= −MACD柱/2）与 DEA÷DIF（独立缩放、隐藏轴，DIF=0 时为断点）；
 * 另叠加指数/收盘价/累计收益率价格线（右侧独立轴），最低 MACD 柱的下一周期在该线上用青色圆点标记。
 * 买点标记（红色峰值买点、金色最低柱、青色下一周期）仅月/季启用；日K、周K只展示 MACD 图。
 * 周/月/季 MACD 均先由日 K 聚合为对应周期收盘价，再按同一参数独立计算。
 */
const MacdFilterMark: React.FC<MacdFilterMarkProps> = ({
  data,
  type = 'stock',
  visiblePeriods,
}) => {
  /** 价格/收益率文案：基金为累计收益率 */
  const priceLabel = type === 'fund' ? '累计收益率' : '收盘价';

  /** 价格线名称：指数显示「指数」，基金显示「累计收益率」，其余「收盘价」 */
  const priceLineName = type === 'index' ? '指数' : type === 'fund' ? '累计收益率' : '收盘价';

  /** 可见周期：默认全部四周期（日/周/月/季） */
  // 用签名作为依赖，避免父组件传入内联数组时每次渲染都重建周期列表、触发 MACD 重算
  const visiblePeriodsSignature =
    visiblePeriods === undefined ? '__all__' : visiblePeriods.join(',');
  const visibleMacdPeriods = useMemo(
    () =>
      visiblePeriods === undefined
        ? MACD_PERIODS
        : MACD_PERIODS.filter((meta) => visiblePeriods.includes(meta.key)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visiblePeriodsSignature],
  );

  /** 各周期被图例隐藏的数据系列（每个周期图独立过滤） */
  const [hiddenByPeriod, setHiddenByPeriod] = useState<Record<MacdPeriodKey, MacdLegendKey[]>>({
    daily: [],
    weekly: [],
    monthly: [],
    quarterly: [],
  });

  /** 点击图例切换某周期某个系列的显示/隐藏 */
  const toggleLegend = (periodKey: MacdPeriodKey, key: MacdLegendKey) => {
    setHiddenByPeriod((prev) => {
      const current = prev[periodKey];
      const next = current.includes(key) ? current.filter((item) => item !== key) : [...current, key];
      return { ...prev, [periodKey]: next };
    });
  };

  /** 样本区间（受控，null = 全部数据）；先裁剪样本，再重算 MACD/峰值 */
  const [sampleRange, setSampleRange] = useState<[Dayjs | null, Dayjs | null] | null>(null);
  const hasSampleRange = Boolean(sampleRange?.[0] || sampleRange?.[1]);

  /**
   * 实际参与计算的区间：选择日期后先让选择器立即响应，再把重算放到 transition 中，
   * 避免 G2 图表重绘阻塞日期面板交互（与 RsiFilterMark 的 loading 体验一致）。
   */
  const [appliedRange, setAppliedRange] = useState<[Dayjs | null, Dayjs | null] | null>(null);
  const [, startTransition] = useTransition();

  useEffect(() => {
    if (sampleRange === appliedRange) return;
    const timer = setTimeout(() => {
      startTransition(() => setAppliedRange(sampleRange));
    }, 0);
    return () => clearTimeout(timer);
  }, [sampleRange, appliedRange]);

  /** 区间已变更但图表尚未重算完成 */
  const isComputing = sampleRange !== appliedRange;

  /** 数据自身日期边界：开始不得早于最早日期，结束不得晚于最晚日期 */
  const dataDateBounds = useMemo(() => {
    if (!data?.length) return null;
    let min = Infinity;
    let max = -Infinity;
    data.forEach((item) => {
      const time = moment(item.日期).valueOf();
      if (!Number.isFinite(time)) return;
      if (time < min) min = time;
      if (time > max) max = time;
    });
    return Number.isFinite(min) && Number.isFinite(max) ? { min, max } : null;
  }, [data]);

  /** 区间内的样本数据（含首尾两日）；后续 MACD/峰值均基于该数据重算 */
  const filteredData = useMemo(() => {
    const start = appliedRange?.[0];
    const end = appliedRange?.[1];
    if (!data?.length || (!start && !end)) return data;
    const startMs = start ? start.startOf('day').valueOf() : -Infinity;
    const endMs = end ? end.endOf('day').valueOf() : Infinity;
    return data.filter((item) => {
      const time = moment(item.日期).valueOf();
      return time >= startMs && time <= endMs;
    });
  }, [data, appliedRange]);

  /** 区间内样本摘要：样本点数与首尾日期 */
  const sampleRangeStats = useMemo(() => {
    if (!filteredData?.length) return null;
    const first = filteredData[0]?.日期;
    const last = filteredData[filteredData.length - 1]?.日期;
    const format = (value?: string) =>
      value && moment(value).isValid() ? moment(value).format('YYYY-MM-DD') : '--';
    return { count: filteredData.length, first: format(first), last: format(last) };
  }, [filteredData]);

  /** 只清除开始日期，保留结束日期（变为「结束日期及之前」的单边区间） */
  const clearSampleStart = () => {
    setSampleRange((prev) => (prev?.[1] ? [null, prev[1]] : null));
  };

  /** 只清除结束日期，保留开始日期（变为「开始日期及之后」的单边区间） */
  const clearSampleEnd = () => {
    setSampleRange((prev) => (prev?.[0] ? [prev[0], null] : null));
  };

  /** MACD 计算只依赖裁剪后的样本：切换图例时无需重算指标 */
  const macdRowsByPeriod = useMemo<Partial<Record<MacdPeriodKey, MacdRow[]>> | null>(() => {
    if (!filteredData?.length || !visibleMacdPeriods.length) return null;

    const result: Partial<Record<MacdPeriodKey, MacdRow[]>> = {};
    visibleMacdPeriods.forEach((meta) => {
      const periodData =
        meta.key === 'daily'
          ? filteredData
          : aggregateKLineByPeriod({ dailyData: filteredData, period: meta.key });
      result[meta.key] = calculateMACD({ data: periodData, ...MACD_PARAMS }) as MacdRow[];
    });
    return result;
  }, [filteredData, visibleMacdPeriods]);

  const periodResults = useMemo<MacdPeriodResult[]>(() => {
    if (!macdRowsByPeriod) return [];

    return visibleMacdPeriods.flatMap((meta) => {
      const rows = macdRowsByPeriod[meta.key];
      if (!rows?.length) return [];
      const last = rows[rows.length - 1];
      const periodKey = meta.key;
      const peakWindow = isMacdPeakPeriod(periodKey) ? RATIO_PEAK_WINDOWS[periodKey] : null;
      const peakConfirmLag = isMacdPeakPeriod(periodKey)
        ? RATIO_PEAK_CONFIRM_LAGS[periodKey]
        : null;
      // 月K最低柱需位于 MACD 预热门槛之后；季K不受此限制
      const minMarkerIndex =
        periodKey === 'monthly' ? Math.max(0, MACD_MIN_MONTHLY_BARS - 1) : 0;
      const { chartConfig, peakRows, barMarkerRows } = buildMacdChartConfig(
        rows,
        meta.label,
        new Set(hiddenByPeriod[meta.key]),
        peakWindow,
        peakConfirmLag ?? 1,
        priceLineName,
        minMarkerIndex,
      );
      return [
        {
          meta,
          latest: {
            date: moment(last.日期).format('YYYY-MM-DD'),
            dif: last.__MACD_DIF__,
            dea: last.__MACD_DEA__,
            bar: last.__MACD_BAR__,
          },
          hasRatio: rows.some((row) => row.__MACD_DEA_DIV_DIF__ != null),
          peakWindow,
          peakConfirmLag,
          peakRows,
          barMarkerRows,
          chartConfig,
        },
      ];
    });
  }, [macdRowsByPeriod, visibleMacdPeriods, hiddenByPeriod, priceLineName]);

  /** 买点表列：买入价格列标题随 type 切换 */
  const peakTableColumns = useMemo(() => buildPeakTableColumns(priceLabel), [priceLabel]);
  /** 最低 MACD 柱下一周期价格线标记表格列 */
  const barMarkerColumns = useMemo(() => buildBarMarkerColumns(priceLineName), [priceLineName]);

  /** 图例项：价格线名称随 type 动态显示 */
  const macdLegendItems = useMemo(
    () =>
      MACD_LEGEND_ITEMS.map((item) =>
        item.key === 'price' ? { ...item, label: priceLineName } : item,
      ),
    [priceLineName],
  );

  /** 样本区间控件：空数据/空区间时也保留，便于重新选择 */
  const sampleRangeControl = (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        padding: '10px 14px',
        borderRadius: 10,
        background: hasSampleRange
          ? 'linear-gradient(90deg, rgba(114, 46, 209, 0.08) 0%, rgba(24, 144, 255, 0.04) 100%)'
          : 'var(--app-surface-muted)',
        border: `1px solid ${hasSampleRange ? 'rgba(114, 46, 209, 0.3)' : 'var(--app-border)'}`,
      }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 28,
              height: 28,
              borderRadius: 8,
              fontSize: 14,
              color: hasSampleRange ? '#fff' : 'var(--app-text-secondary)',
              background: hasSampleRange
                ? 'linear-gradient(135deg, #722ed1 0%, #1890ff 100%)'
                : 'var(--app-surface-muted)',
              border: hasSampleRange ? 'none' : '1px solid var(--app-border)',
            }}
          >
            <CalendarOutlined />
          </span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <span
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 13,
                fontWeight: 600,
                color: 'var(--app-text)',
              }}
            >
              样本区间
              <Tag
                color={hasSampleRange ? 'purple' : undefined}
                style={{ marginInlineEnd: 0, fontSize: 11, lineHeight: '18px' }}
              >
                {hasSampleRange ? '已启用' : '全部数据'}
              </Tag>
            </span>
            <span style={{ fontSize: 11.5, color: 'var(--app-text-secondary)', whiteSpace: 'nowrap' }}>
              {isComputing
                ? '计算中…'
                : sampleRangeStats
                  ? `${sampleRangeStats.count.toLocaleString()} 个样本点 · ${sampleRangeStats.first} ~ ${sampleRangeStats.last}`
                  : '暂无可用样本'}
            </span>
          </div>
        </div>
        <div
          style={{
            flex: '1 1 auto',
            display: 'flex',
            justifyContent: 'flex-end',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <DatePicker.RangePicker
            allowClear
            allowEmpty={[true, true]}
            size="small"
            value={sampleRange}
            placeholder={['开始日期', '结束日期']}
            style={{ width: 'min(280px, 100%)' }}
            onChange={(dates) => setSampleRange(dates ?? null)}
            disabledDate={(current) => {
              if (!current || !dataDateBounds) return false;
              return (
                current.isBefore(dayjs(dataDateBounds.min), 'day') ||
                current.isAfter(dayjs(dataDateBounds.max), 'day')
              );
            }}
          />
          <Button
            type="link"
            size="small"
            disabled={!sampleRange?.[0]}
            onClick={clearSampleStart}
            style={{ padding: 0, fontSize: 12 }}
          >
            清除开始
          </Button>
          <Button
            type="link"
            size="small"
            disabled={!sampleRange?.[1]}
            onClick={clearSampleEnd}
            style={{ padding: 0, fontSize: 12 }}
          >
            清除结束
          </Button>
        </div>
      </div>
      <div
        style={{
          display: 'flex',
          gap: 6,
          paddingTop: 8,
          borderTop: '1px dashed rgba(114, 46, 209, 0.18)',
          fontSize: 12,
          lineHeight: 1.7,
          color: 'var(--app-text-secondary)',
        }}
      >
        <InfoCircleOutlined style={{ color: '#722ed1', marginTop: 3 }} />
        <span>
          选择区间后先裁剪样本，再基于样本重算 MACD（月/季同时重算峰值）；买点按「峰值后第 N 根确认」的
          <span style={{ color: 'var(--app-text)', fontWeight: 600 }}> as-of 口径</span>
          生成，不使用区间外数据，也不使用确认日之后的数据。
        </span>
      </div>
    </div>
  );

  if (!data?.length) {
    return (
      <Space orientation="vertical" size={16} style={{ width: '100%' }}>
        {sampleRangeControl}
        <Empty description="暂无数据" style={{ margin: '24px 0' }} />
      </Space>
    );
  }

  if (!filteredData.length) {
    return (
      <Space orientation="vertical" size={16} style={{ width: '100%' }}>
        {sampleRangeControl}
        <div style={{ fontSize: 13, color: 'var(--app-text-secondary)' }}>所选样本区间内暂无数据，请调整日期范围</div>
      </Space>
    );
  }

  if (!periodResults.length) {
    return (
      <Space orientation="vertical" size={16} style={{ width: '100%' }}>
        {sampleRangeControl}
        <Empty description="暂无可见周期" style={{ margin: '24px 0' }} />
      </Space>
    );
  }

  return (
    <Space orientation="vertical" size={16} style={{ width: '100%' }}>
      {sampleRangeControl}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: 10,
          padding: '11px 16px',
          borderRadius: 8,
          background: 'linear-gradient(90deg, rgba(24, 144, 255, 0.08) 0%, rgba(24, 144, 255, 0.02) 100%)',
          border: '1px solid rgba(24, 144, 255, 0.2)',
          borderLeft: '3px solid #1890ff',
        }}
      >
        <InfoCircleOutlined style={{ color: '#1890ff', fontSize: 15, marginTop: 2 }} />
        <span style={{ fontSize: 12.5, lineHeight: 1.8, color: 'var(--app-text-secondary)' }}>
          <span style={{ color: 'var(--app-text)', fontWeight: 600 }}>{MACD_TITLE}</span>：
          DIF（快线）= <span style={{ color: DIF_COLOR, fontWeight: 600 }}>EMA({priceLabel},{MACD_PARAMS.fastPeriod}) − EMA({priceLabel},{MACD_PARAMS.slowPeriod})</span>，
          DEA（慢线）= <span style={{ color: DEA_COLOR, fontWeight: 600 }}>EMA(DIF,{MACD_PARAMS.signalPeriod})</span>，
          MACD 柱 = <span style={{ color: MACD_BAR_UP_COLOR, fontWeight: 600 }}>2 × (DIF − DEA)</span>；
          <span style={{ color: DEA_MINUS_DIF_COLOR, fontWeight: 600 }}>DEA−DIF = −MACD柱/2</span>（紫线）；
          <span style={{ color: DEA_DIV_DIF_COLOR, fontWeight: 600 }}>DEA÷DIF</span>（粉色实线，独立缩放、不显示轴，
          DIF=0 时无定义、显示为断点；显示范围按 {RATIO_DISPLAY_PERCENTILES.low}%~{RATIO_DISPLAY_PERCENTILES.high}% 分位，超出范围的比值钳制到上下边界以保证曲线连续，
          tooltip 仍为真实值）；
          <span style={{ color: INDEX_LINE_COLOR, fontWeight: 600 }}>{priceLineName}</span>（灰色线，右侧独立轴）；
          <span style={{ color: RATIO_PEAK_COLOR, fontWeight: 600 }}>红圈 + 数值</span>
          标记 DEA÷DIF 的顶部峰值：当前值为过去 N 根内最高且为正值（{PEAK_WINDOW_TEXT} 根，季约 1 年），
          峰值后第 M 根确认买点（M 取各周期 peakConfirmLags；as-of；红色峰值买点属于右侧交易，需等待下一周期数据确认，当前最多延迟 {MAX_PEAK_CONFIRM_LAG} 个周期）；仅月/季标记，日K数据过密、周K仅保留 MACD 图不标记；
          买点表列出买点日（确认日）的指标值，并附峰值日期与峰值比值；
          <span style={{ color: MACD_BAR_MARKER_COLOR, fontWeight: 600 }}>金色圆点</span>标记最低 MACD 柱，
          <span style={{ color: PRICE_MARKER_COLOR, fontWeight: 600 }}>青色圆点</span>标记在{priceLineName}线上：
          连续为负区间长度至少为 n（n 取各周期 peakWindows：{PEAK_WINDOW_TEXT} 根；仅月/季标记，日K与周K不标记；月K最低柱还须从第 {MACD_MIN_MONTHLY_BARS} 根月K起（含）才标记，季K不受此限制），取整个区间的最小值（并列取最早一根）；区间内或区间结束后出现高于该最小值的柱时，金色圆点标在该最低 MACD 柱，青色圆点标在该柱下一周期（确认柱）对应的{priceLineName}值；每段一组；
          DIF 上穿 DEA 为<span style={{ color: MACD_BAR_UP_COLOR, fontWeight: 600 }}>金叉</span>，
          下穿为<span style={{ color: MACD_BAR_DOWN_COLOR, fontWeight: 600 }}>死叉</span>；
          柱由负转正/正转负反映动能切换。周/月/季 MACD 分别按对应周期最后一个交易日的{priceLabel}独立计算。
        </span>
      </div>

      {isComputing ? (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            padding: '48px 0',
            borderRadius: 8,
            background: 'var(--chart-panel-bg)',
            border: '1px solid var(--app-border)',
          }}
        >
          <Spin size="large" />
          <span style={{ fontSize: 13, color: 'var(--app-text-secondary)' }}>
            MACD 指标与峰值重算中，请稍候…
          </span>
        </div>
      ) : (
        <>
          <CollapsibleCard
            title={
              <>
                <span style={sectionAccentStyle('#1890ff')} />
                <span>概览</span>
                <span style={sectionSubStyle}>各周期 MACD 最新值与更新时间</span>
              </>
            }
          >
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: 8,
              }}
            >
              {periodResults.map(({ meta, latest }) => (
                <div
                  key={meta.key}
                  style={{
                    minWidth: 0,
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: `${meta.color}0f`,
                    border: `1px solid ${meta.color}40`,
                    borderLeft: `3px solid ${meta.color}`,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                    <span
                      style={{
                        display: 'inline-block',
                        width: 8,
                        height: 8,
                        borderRadius: '50%',
                        background: meta.color,
                        boxShadow: `0 0 6px ${meta.color}80`,
                      }}
                    />
                    <span style={{ fontSize: 14, color: 'var(--app-text-secondary)', fontWeight: 600 }}>{meta.label}</span>
                    <span style={{ fontSize: 11, color: 'var(--app-text-secondary)' }}>
                      {latest ? latest.date : '--'}
                    </span>
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, 1fr)',
                      columnGap: 8,
                      fontSize: 12,
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    <div>
                      <div style={{ color: 'var(--app-text-secondary)', fontSize: 11 }}>DIF</div>
                      <div style={{ color: DIF_COLOR, fontWeight: 600 }}>{formatValue(latest?.dif)}</div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--app-text-secondary)', fontSize: 11 }}>DEA</div>
                      <div style={{ color: DEA_COLOR, fontWeight: 600 }}>{formatValue(latest?.dea)}</div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--app-text-secondary)', fontSize: 11 }}>MACD柱</div>
                      <div
                        style={{
                          color:
                            latest && latest.bar < 0 ? MACD_BAR_DOWN_COLOR : MACD_BAR_UP_COLOR,
                          fontWeight: 600,
                        }}
                      >
                        {formatValue(latest?.bar)}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </CollapsibleCard>

          <CollapsibleCard
            title={
              <>
                <span style={sectionAccentStyle('#8c8c8c')} />
                <span>技术指标详情</span>
                <span style={sectionSubStyle}>日 / 周 / 月 / 季 MACD 走势</span>
              </>
            }
          >
            <Space orientation="vertical" size={12} style={{ width: '100%' }}>
              {periodResults.map(
                ({ meta, chartConfig, hasRatio, peakRows, peakWindow, peakConfirmLag, barMarkerRows }) => {
                  const hiddenSet = new Set(hiddenByPeriod[meta.key]);
                  const allHidden =
                    (['bar', 'dif', 'dea', 'deaMinusDif', 'price'] as MacdLegendKey[]).every(
                      (key) => hiddenSet.has(key),
                    ) && (!hasRatio || hiddenSet.has('ratio'));

                  return (
                    <div key={meta.key} style={chartContainerStyle}>
                      <div style={chartLabelStyle}>
                        <span
                          style={{
                            display: 'inline-block',
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            background: meta.color,
                            boxShadow: `0 0 6px ${meta.color}80`,
                          }}
                        />
                        {meta.label} · {MACD_TITLE}
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          gap: 12,
                          marginBottom: 8,
                          fontSize: 11,
                          fontWeight: 400,
                          color: 'var(--app-text-secondary)',
                        }}
                      >
                        {macdLegendItems.filter((item) => item.key !== 'ratio' || hasRatio).map(
                          (item, index) => {
                            const isHidden = hiddenSet.has(item.key);
                            return (
                              <span
                                key={`${item.key}-${index}`}
                                role="button"
                                tabIndex={0}
                                title="点击显示/隐藏该系列"
                                onClick={() => toggleLegend(meta.key, item.key)}
                                onKeyDown={(event) => {
                                  if (event.key === 'Enter' || event.key === ' ') {
                                    event.preventDefault();
                                    toggleLegend(meta.key, item.key);
                                  }
                                }}
                                style={{
                                  cursor: 'pointer',
                                  userSelect: 'none',
                                  opacity: isHidden ? 0.35 : 1,
                                  textDecoration: isHidden ? 'line-through' : 'none',
                                  transition: 'opacity 0.15s ease',
                                }}
                              >
                                <span style={{ color: item.color }}>{item.symbol}</span> {item.label}
                              </span>
                            );
                          },
                        )}
                        {!hiddenSet.has('bar') && peakWindow != null && (
                          <span
                            style={{
                              color: MACD_BAR_MARKER_TEXT_COLOR,
                              fontSize: 12,
                              fontWeight: 700,
                            }}
                          >
                            <span style={{ color: MACD_BAR_MARKER_COLOR }}>●</span>{' '}
                            连续 {peakWindow} 根以上为负区间的最低 MACD 柱
                          </span>
                        )}
                        {!hiddenSet.has('price') && peakWindow != null && (
                          <span
                            style={{
                              color: PRICE_MARKER_TEXT_COLOR,
                              fontSize: 12,
                              fontWeight: 700,
                            }}
                          >
                            <span style={{ color: PRICE_MARKER_COLOR }}>●</span>{' '}
                            最低 MACD 柱下一周期的{priceLineName}线标记
                          </span>
                        )}
                        <span style={{ color: 'var(--app-text-tertiary)' }}>点击图例可显示/隐藏</span>
                      </div>
                      {allHidden ? (
                        <div
                          style={{
                            height: MACD_CHART_HEIGHT,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            border: '1px dashed var(--app-border)',
                            borderRadius: 6,
                            background: 'var(--app-surface)',
                            fontSize: 12,
                            color: 'var(--app-text-secondary)',
                          }}
                        >
                          已隐藏全部系列，点击上方图例恢复
                        </div>
                      ) : (
                        <DualAxes {...chartConfig} />
                      )}
                      {peakWindow != null && (
                        <div style={{ marginTop: 12 }}>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'baseline',
                              flexWrap: 'wrap',
                              gap: 6,
                              marginBottom: 6,
                            }}
                          >
                            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--app-text-secondary)' }}>
                              红色峰值买点（{meta.label}）
                            </span>
                            <span style={{ fontSize: 11, color: 'var(--app-text-secondary)' }}>
                              过去 {peakWindow} 根内最高且为正值的 DEA÷DIF 峰值；峰值列取红点当日数据，
                              买入列取峰值后第 {peakConfirmLag ?? 1} 根（确认日）数据；
                              红色峰值买点属于右侧交易，需等待下一周期数据确认，最多延迟 {peakConfirmLag ?? 1} 个周期
                            </span>
                          </div>
                          {peakRows.length > 0 ? (
                            <Table<MacdPeakRow>
                              dataSource={peakRows}
                              columns={peakTableColumns}
                              rowKey={(row) => `${row.peakDate}-${row.buyDate}`}
                              size="small"
                              bordered
                              pagination={false}
                              scroll={{ x: 840 }}
                            />
                          ) : (
                            <div style={{ fontSize: 12, color: 'var(--app-text-secondary)' }}>暂无峰值买点</div>
                          )}
                        </div>
                      )}

                      {peakWindow != null && (
                        <div style={{ marginTop: 12 }}>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'baseline',
                              flexWrap: 'wrap',
                              gap: 6,
                              marginBottom: 6,
                            }}
                          >
                            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--app-text-secondary)' }}>
                              最低 MACD 柱下一周期{priceLineName}线标记（{meta.label}）
                            </span>
                            <span style={{ fontSize: 11, color: 'var(--app-text-secondary)' }}>
                              金色圆点=最低 MACD 柱；青色圆点=下一周期{priceLineName}线；
                              每段连续负值区间只标记一次
                            </span>
                          </div>
                          {barMarkerRows.length > 0 ? (
                            <Table<MacdBarMarkerRow>
                              dataSource={barMarkerRows}
                              columns={barMarkerColumns}
                              rowKey={(row) => `${row.minDate}-${row.confirmDate}`}
                              size="small"
                              bordered
                              pagination={false}
                              scroll={{ x: 960 }}
                            />
                          ) : (
                            <div style={{ fontSize: 12, color: 'var(--app-text-secondary)' }}>
                              暂无最低 MACD 柱标记
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
            </Space>
          </CollapsibleCard>
        </>
      )}
    </Space>
  );
};

export default memo(MacdFilterMark);
