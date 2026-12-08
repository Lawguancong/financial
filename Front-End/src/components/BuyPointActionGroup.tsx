import React, { useState } from 'react';
import { Modal, Popover } from 'antd';
import moment from 'moment';
import { CalculatorOutlined, FileExcelOutlined, InfoCircleOutlined, LineChartOutlined, RiseOutlined } from '@ant-design/icons';
import { appConfig } from '@/config/appConfig';

const {
  asOfWindowMonths: RSI_ASOF_WINDOW_MONTHS,
  minSampleCount: MQ_MIN_SAMPLE_MONTHS,
  monthlyQuarterly: {
    levelRules: MQ_LEVEL_RULES,
    sellLevelRules: MQ_SELL_LEVEL_RULES,
  },
  singlePeriod: { weekly: WEEKLY_RSI_CONFIG, monthly: MONTHLY_RSI_CONFIG },
} = appConfig.rsi;
const SINGLE_PERIOD_MIN_SAMPLE_COUNT = appConfig.rsi.minSampleCount;
const [MQ_LEVEL_5, MQ_LEVEL_3, MQ_LEVEL_1] = MQ_LEVEL_RULES;
const [MQ_SELL_LEVEL_1, MQ_SELL_LEVEL_3, MQ_SELL_LEVEL_5] = [...MQ_SELL_LEVEL_RULES].sort(
  (a, b) => a.level - b.level,
);
/** 月/季分位相同时展示一个值，不同时展示「月x/季y」 */
const formatMqLevelPct = (rule: { monthlyPercentile: number; quarterlyPercentile: number }): string =>
  rule.monthlyPercentile === rule.quarterlyPercentile
    ? `${rule.monthlyPercentile}%`
    : `月${rule.monthlyPercentile}%/季${rule.quarterlyPercentile}%`;
/** as-of 窗口折算年数（仅用于文案展示，实际口径仍按月数配置） */
const RSI_ASOF_WINDOW_YEARS = RSI_ASOF_WINDOW_MONTHS / 12;
/** 月K 最低 MACD 柱标记口径（与详情页 MacdFilterMark 共用配置） */
const MACD_PARAMS = appConfig.chart.macd.macdParams;
const MACD_MONTHLY_WINDOW = appConfig.chart.macd.peakWindows.monthly;
const MACD_MIN_MONTHLY_BARS = appConfig.chart.macd.minMonthlyBars;


/**
 * 「计算推荐买点 / 导出买入&卖出报告 / 导出买入计划 / 最低 MACD 柱月K标记」四按钮 公共组件
 *
 * 前三个按钮单行等宽排列，第四个按钮在下方占满整行；各按钮右侧 info 图标，鼠标悬停（或键盘聚焦）
 * 时以浮层展示完整规则文案，不再常驻占用页面高度。个股 / 指数 / 大宗商品 / 外盘期货 / 基金
 * 各页面统一复用。各页面只需把四个动作回调传入即可。
 */

/**
 * 操作时间窗口：
 * - 「计算推荐买点」仅周六 / 周日开放（自然日，不区分节假日）
 * - 两个导出仅每月最后 3 个自然日开放（如 31 天月为 29/30/31）
 * 不在窗口内点击时二次确认，确认后照常执行。
 */
const isWeekend = (): boolean => {
  const day = moment().day();
  return day === 0 || day === 6;
};

const isLastThreeDaysOfMonth = (): boolean =>
  moment().date() >= moment().daysInMonth() - 2;

/** 非开放窗口时弹出二次确认 */
const confirmOutOfWindow = (title: string, content: string, onConfirm: () => void) => {
  Modal.confirm({
    title,
    content,
    okText: '继续',
    cancelText: '取消',
    onOk: onConfirm,
  });
};

/** 规则说明浮层：鼠标悬停按钮右侧 info 图标时展示，内容与旧常驻文案一致 */
const RulePopover: React.FC<{
  /** 主色，用于浮层标题与图标 */
  color: string;
  icon: React.ReactNode;
  /** 浮层标题 */
  heading: string;
  children: React.ReactNode;
}> = ({ color, icon, heading, children }) => (
  <Popover
    trigger={['hover', 'focus']}
    placement="top"
    mouseEnterDelay={0.15}
    arrow
    styles={{
      root: { maxWidth: 520 },
      content: { padding: '10px 12px' },
    }}
    content={
      <div style={{ maxWidth: 470, maxHeight: 420, overflowY: 'auto', fontSize: 12, color: '#46536b', lineHeight: 1.75 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6, color, fontWeight: 600 }}>
          <span style={{ display: 'inline-flex', fontSize: 12 }}>{icon}</span>
          {heading}
        </div>
        {children}
      </div>
    }
  >
    <span
      role="button"
      tabIndex={0}
      aria-label="查看功能说明"
      onClick={event => event.stopPropagation()}
      onMouseDown={event => event.stopPropagation()}
      onKeyDown={event => event.stopPropagation()}
      style={{
        flex: '0 0 auto',
        width: 18,
        height: 18,
        borderRadius: '50%',
        background: 'rgba(255,255,255,0.9)',
        color,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: 11,
        cursor: 'help',
        boxShadow: '0 1px 4px rgba(0,0,0,0.12)',
      }}
    >
      <InfoCircleOutlined />
    </span>
  </Popover>
);

interface ActionButtonProps {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  /** 按钮渐变背景 */
  gradient: string;
  /** 主色调（用于阴影 / 光晕） */
  glow: string;
  /** 图标颜色 */
  iconColor: string;
  /** 悬停右侧 info 图标时展示的规则说明 */
  tip: React.ReactNode;
  /** 规则说明浮层标题 */
  tipHeading: string;
  onClick: () => void;
}

/** 操作按钮：紧凑渐变胶囊（单行三段式）+ hover 抬升 / 按压反馈 + info 图标规则浮层 */
const ActionButton: React.FC<ActionButtonProps> = ({
  icon,
  title,
  subtitle,
  gradient,
  glow,
  iconColor,
  tip,
  tipHeading,
  onClick,
}) => {
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onClick();
        }
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        setHovered(false);
        setPressed(false);
      }}
      onMouseDown={() => setPressed(true)}
      onMouseUp={() => setPressed(false)}
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        gap: 9,
        width: '100%',
        // 三个按钮等高，标题/副标题各占一行且超出省略，保证单行高度稳定
        height: 56,
        boxSizing: 'border-box',
        padding: '8px 12px',
        marginBottom: 0,
        background: gradient,
        borderRadius: 14,
        cursor: 'pointer',
        overflow: 'hidden',
        outline: 'none',
        transition: 'transform 0.25s cubic-bezier(0.4, 0, 0.2, 1), box-shadow 0.25s ease',
        transform: pressed ? 'scale(0.985)' : hovered ? 'translateY(-2px)' : 'none',
        boxShadow: hovered
          ? `0 8px 18px ${glow}, 0 0 0 2px ${glow}`
          : `0 3px 10px ${glow}`,
      }}
    >
      {/* hover 时高光扫过 */}
      <span
        aria-hidden
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'linear-gradient(120deg, rgba(255,255,255,0) 30%, rgba(255,255,255,0.3) 50%, rgba(255,255,255,0) 70%)',
          transform: hovered ? 'translateX(110%)' : 'translateX(-110%)',
          transition: 'transform 0.7s ease',
          pointerEvents: 'none',
        }}
      />
      <span
        style={{
          flex: '0 0 auto',
          width: 26,
          height: 26,
          borderRadius: '50%',
          background: 'rgba(255,255,255,0.92)',
          color: iconColor,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 13,
          transition: 'transform 0.3s ease',
          transform: hovered ? 'rotate(-8deg) scale(1.06)' : 'none',
          boxShadow: '0 1px 6px rgba(0,0,0,0.15)',
        }}
      >
        {icon}
      </span>
      <span style={{ position: 'relative', display: 'flex', flexDirection: 'column', minWidth: 0, flex: '1 1 auto' }}>
        <span
          style={{
            fontWeight: 'bold',
            color: '#fff',
            fontSize: 13,
            letterSpacing: 0.3,
            textShadow: '0 1px 2px rgba(0,0,0,0.2)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
          title={title}
        >
          {title}
        </span>
        <span
          style={{
            color: 'rgba(255,255,255,0.86)',
            fontSize: 11,
            marginTop: 1,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
          title={subtitle}
        >
          {subtitle}
        </span>
      </span>
      <RulePopover color={iconColor} icon={icon} heading={tipHeading}>
        {tip}
      </RulePopover>
    </div>
  );
};

export interface BuyPointActionGroupProps {
  /** 计算推荐买点（定量 + 月&季百分位 + 月/周 RSI6 百分位策略） */
  onCalculate: () => void;
  /** 导出「买入&卖出报告」Excel */
  onExportReport: () => void;
  /** 导出「买入计划」Excel */
  onExportPlan: () => void;
  /** 导出「最低 MACD 柱下一周期月K标记」Excel */
  onExportMacdBarMarker: () => void;
  /** 标的名词，用于规则文案（默认「股票」） */
  itemLabel?: string;
  /** 价格线名称：基金为「累计收益率」，其余「收盘价」 */
  priceLineName?: string;
  /** 是否包含「周 RSI6 百分位策略」说明（基金无周线数据，传 false） */
  showWeeklyStrategy?: boolean;
}

/**
 * 三个操作按钮 + 各自规则文案：左列按钮、右列说明，三组上下对齐。
 * 文案与 UI 与个股页保持一致。
 */
export const BuyPointActionGroup: React.FC<BuyPointActionGroupProps> = ({
  onCalculate,
  onExportReport,
  onExportPlan,
  onExportMacdBarMarker,
  itemLabel = '股票',
  priceLineName = '收盘价',
  showWeeklyStrategy = true,
}) => {
  // 计算入口：周末直接执行，非周末二次确认
  const handleCalculate = () => {
    if (isWeekend()) {
      onCalculate();
      return;
    }
    confirmOutOfWindow(
      '非周末时间',
      '「计算推荐买点」仅在周六、周日开放。当前不是周末，是否仍要继续计算？',
      onCalculate,
    );
  };

  // 导出入口：每月最后 3 个自然日直接执行，否则二次确认
  const handleExport = (action: () => void, functionName: string) => {
    if (isLastThreeDaysOfMonth()) {
      action();
      return;
    }
    confirmOutOfWindow(
      '非月底时间',
      `当前不在每月最后 3 个自然日，${functionName}仅在月底窗口开放。是否仍要继续导出？`,
      action,
    );
  };

  return (
  <div
    style={{
      display: 'grid',
      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
      columnGap: 12,
      rowGap: 12,
      marginBottom: 12,
    }}
  >
    <ActionButton
      icon={<CalculatorOutlined />}
      title="计算推荐买点"
      subtitle="启用后将计算RSI指标并自动导出Excel"
      gradient="linear-gradient(135deg, #11998e 0%, #38ef7d 100%)"
      glow="rgba(56, 239, 125, 0.45)"
      iconColor="#0f9b8e"
      tipHeading="「计算推荐买点」说明"
      tip={
        <>
          对当前分组已勾选{itemLabel}按 RSI6 多周期计算，回填 {showWeeklyStrategy ? 4 : 3} 类买点列 ——
          <br />
          <b>RSI6 口径</b>：标准 Wilder 平滑（Wilder RSI），与 TA-Lib、通达信等行情软件一致。
          <br />
          <b>价格口径</b>：优先使用<b>后复权或全收益</b>序列，避免分红/拆股造成的价格缺口 —— 个股为后复权，基金为累计收益率（全收益口径）；指数/商品/期货按各自行情序列计算。
          <br />
          ① <b>季&月RSI6 定量策略</b>：
          {showWeeklyStrategy
            ? '按日 / 周 / 月 / 季 RSI6 阈值组合判定信号强度；'
            : '按月度 / 季度 RSI6 阈值组合判定信号强度；'}
          <b>定量策略使用固定绝对阈值，不受 as-of 分位窗口约束</b>（不依赖近 {RSI_ASOF_WINDOW_YEARS} 年 / 至少 {MQ_MIN_SAMPLE_MONTHS} 个样本；as-of 仅用于周/月/季 RSI 值计算）。
          <br />② <b>季&月RSI6百分位策略</b>：月 RSI6 与季 RSI6 同时跌破「截至当月、近 {RSI_ASOF_WINDOW_MONTHS} 个月（约 {RSI_ASOF_WINDOW_YEARS} 年）」的 as-of 滚动分位（★5 ≤{formatMqLevelPct(MQ_LEVEL_5)} / ★3 ≤{formatMqLevelPct(MQ_LEVEL_3)} / ★1 ≤{formatMqLevelPct(MQ_LEVEL_1)}，只用当月及之前 {RSI_ASOF_WINDOW_YEARS} 年内的样本计算；历史不足 {RSI_ASOF_WINDOW_YEARS} 年但满 {MQ_MIN_SAMPLE_MONTHS} 个月时使用全部历史；月/季样本均满 {MQ_MIN_SAMPLE_MONTHS} 个月后才产生信号）；
          ③ <b>月RSI6百分位策略</b>：月 RSI6 跌破「截至当月、近 {RSI_ASOF_WINDOW_YEARS} 年」的滚动 {MONTHLY_RSI_CONFIG.buyPercentile}% 分位买入，≥{MONTHLY_RSI_CONFIG.sellPercentile}% 分位时卖出（满 {SINGLE_PERIOD_MIN_SAMPLE_COUNT} 个有效样本后才产生信号，历史不足 {RSI_ASOF_WINDOW_YEARS} 年时使用全部历史）；
          {showWeeklyStrategy && (
            <>
              ④ <b>周RSI6百分位策略</b>：周 RSI6 跌破「截至当周、近 {RSI_ASOF_WINDOW_YEARS} 年」的滚动 {WEEKLY_RSI_CONFIG.buyPercentile}% 分位买入，≥{WEEKLY_RSI_CONFIG.sellPercentile}% 分位时卖出（满 {SINGLE_PERIOD_MIN_SAMPLE_COUNT} 个有效样本后才产生信号，历史不足 {RSI_ASOF_WINDOW_YEARS} 年时使用全部历史）。
            </>
          )}
          <br />
          卖出规则：月&季共振与周/月单周期均为「RSI6 触及卖出分位即卖出」，不设收益率门槛；
          月&季共振卖出分位分三档（★1 ≥{formatMqLevelPct(MQ_SELL_LEVEL_1)}、★3 ≥{formatMqLevelPct(MQ_SELL_LEVEL_3)}、★5 ≥{formatMqLevelPct(MQ_SELL_LEVEL_5)}，可配置），
          ★1 为卖出触发档，★3/★5 仅标注卖出强度；未触及卖出分位则继续持有、等待后续信号。
          <br />
          <b>自动导出</b>：计算完成后自动下载「推荐买点」Excel，导出本次全部
          <b>★1 / ★3 / ★5</b> 的月&季 RSI6 百分位策略买入信号（同一{itemLabel}可有多条）；
          含信号强度、买入价与买入月/季 RSI6，以及
          <b>最大回撤率与回撤明细</b>（最大回撤最低点日期、最大回撤的收盘价、买点到最大回撤率的被套天数、回本日期、最大回本持有天数）；
          底部附「平均值 / 中位数 / 样本方差 / 样本标准差 / 总体方差 / 总体标准差」统计行。
          <br />
          时间窗口：建议仅在<b>周六、周日</b>点击计算；非周末点击会二次确认，确认后照常计算。
        </>
      }
      onClick={handleCalculate}
    />
    <ActionButton
      icon={<FileExcelOutlined />}
      title="导出买入&卖出报告（Excel）"
      subtitle="对勾选导出月&季 RSI6 ★5 买卖配对信号"
      gradient="linear-gradient(135deg, #667eea 0%, #764ba2 100%)"
      glow="rgba(118, 75, 162, 0.45)"
      iconColor="#5b52d6"
      tipHeading="「导出买入&卖出报告（Excel）」导出规则"
      tip={
        <>
          对勾选{itemLabel}计算月&季 RSI6 百分位策略，导出<b>已完成卖出配对</b>的 ★5 买入与卖出：
          首笔 ★5 买入建仓，卖出前出现的后续 ★5 买入也一并导出，形成「多笔买入对应同一个卖出」；
          <b style={{ color: '#fa8c16' }}>★1 / ★3 不计入</b>，持仓中<b>尚未卖出</b>的 ★5 不导出。
          <br />
          卖出需同时满足：月/季 RSI6 同时超买（≥卖出分位）即配对卖出；
          未同时满足则继续持有、等待下一个满足条件的信号。
          <br />
          <b style={{ color: '#5b52d6' }}>★5 卖出</b>：信号成立后按<b>信号日收盘价一次性卖出</b>，
          不再分批；持有天数按卖出信号日计算。
          <br />
          另含「<b style={{ color: '#5b52d6' }}>当前价格</b>」列（表头带最新交易日，如「当前2026-10-16价格」）=
          该标的最新交易日<b>收盘价</b>，便于与买入/卖出价对照。
          <br />
          底部依次为「平均值 / 中位数 / 样本方差 / 样本标准差 / 总体方差 / 总体标准差」统计行：
          <b style={{ color: '#5b52d6' }}>方差</b>衡量各笔收益率偏离平均值的离散程度，
          <b style={{ color: '#5b52d6' }}>标准差</b>为其算术平方根、与收益率同为百分比量纲；
          两者越大说明波动越大、结果越不稳定。样本方差/标准差按 n−1、总体方差/标准差按 n 计算
          （样本量不足 2 时样本口径留空）。
          <br />
          时间窗口：建议仅在<b>每月最后 3 个自然日</b>导出；非月底点击会二次确认，确认后照常导出。
        </>
      }
      onClick={() => handleExport(onExportReport, '「导出买入&卖出报告（Excel）」')}
    />
    <ActionButton
      icon={<RiseOutlined />}
      title="导出买入计划（Excel）"
      subtitle="对勾选导出尚未卖出的月&季 RSI6 ★5 买入信号"
      gradient="linear-gradient(135deg, #fa8c16 0%, #ffc53d 100%)"
      glow="rgba(250, 140, 22, 0.45)"
      iconColor="#d46b08"
      tipHeading="「导出买入计划（Excel）」导出规则"
      tip={
        <>
          仅导出月&季 RSI6 的
          <b style={{ color: '#d46b08' }}> ★5 买入信号</b>中
          <b>尚未卖出</b>的部分 ——
          即最近一次 <b>★5 配对卖出</b>之后出现的未卖出 ★5 买入；
          <b>同一只{itemLabel}可有多条</b>；更早的已配对买入不再导出。
          <br />
          其中「配对卖出」需月/季 RSI6 同时超买（≥卖出分位）才算卖出；
          未满足则视为仍持仓、继续持有等待下一个满足条件的信号。
          <br />
          持仓中信号另给「持有天数」= 买入日至<b>最新交易日</b>、「<b style={{ color: '#d46b08' }}>持有至今收益率</b>」=
          最新交易日价格相对买入价的涨跌幅（<b>可正可负</b>，尚未卖出、非已实现收益）；
          另含「当前价格」列（最新交易日收盘价，表头带日期）。
          <br />
          底部同样附「平均值 / 中位数 / 样本方差 / 样本标准差 / 总体方差 / 总体标准差」统计行：
          方差衡量各笔收益的离散程度，标准差为其算术平方根（百分比量纲），越大说明波动越大。
          <br />
          时间窗口：建议仅在<b>每月最后 3 个自然日</b>导出；非月底点击会二次确认，确认后照常导出。
        </>
      }
      onClick={() => handleExport(onExportPlan, '「导出买入计划（Excel）」')}
    />
    {appConfig.features.macd && (
      <div style={{ gridColumn: '1 / -1' }}>
        <ActionButton
          icon={<LineChartOutlined />}
          title="最低 MACD 柱下一周期月K标记"
          subtitle="并导出 Excel（最低柱 + 下一周期买入的收益/回撤指标）"
          gradient="linear-gradient(135deg, #0958d9 0%, #13c2c2 100%)"
          glow="rgba(19, 194, 194, 0.4)"
          iconColor="#0958d9"
          tipHeading="「最低 MACD 柱下一周期月K标记」导出规则"
          tip={
            <>
              对当前分组已勾选{itemLabel}按<b>月K</b>口径计算
              <b> MACD({MACD_PARAMS.fastPeriod},{MACD_PARAMS.slowPeriod},{MACD_PARAMS.signalPeriod})</b>：
              连续为负且长度 ≥ <b>{MACD_MONTHLY_WINDOW}</b> 根的区间取最低 MACD 柱（金色标记）；
              该柱下一周期 MACD 高于最低柱时确认，<b>买入日期 = 最低柱下一周期（确认柱）</b>（青色标记）。
              同一负值区间后续出现更低柱时，最低柱与买入日期会整体后移，因此该买点为事后参考口径、不是实时信号。
              <br />
              <b>样本与完整性</b>：月K至少 <b>{MACD_MIN_MONTHLY_BARS}</b> 根（MACD 预热），且最低柱从第 {MACD_MIN_MONTHLY_BARS} 根月K起（含）才产生标记。
              <br />
              以买入日期的{priceLineName}为买入值，统计至<b>最新交易日</b>：
              当前价格、持有天数、持有至今收益率。
              <br />
              <b>回撤指标</b>：<b>被套最大回撤率</b> = 相对买入价的最大跌幅（附最低点日期/价格/被套天数/回本日期/最大回本持有天数/修复天数）。
              <b>Calmar 比率 = 持有至今收益率 / 被套最大回撤率</b>（无回撤时导出 '-'）。
              <br />
              另附<b>买入后最大浮盈率</b>（仅 &gt; 0 时显示）；
              底部附「平均值 / 中位数 / 样本方差 / 样本标准差 / 总体方差 / 总体标准差」统计行，
              口径与「导出买入&卖出报告（Excel）」一致。
              <br />
              时间窗口：建议仅在<b>每月最后 3 个自然日</b>导出；非月底点击会二次确认，确认后照常导出。
            </>
          }
          onClick={() =>
            handleExport(
              onExportMacdBarMarker,
              '「最低 MACD 柱下一周期月K标记」',
            )
          }
        />
      </div>
    )}
  </div>
  );
};

export default BuyPointActionGroup;
