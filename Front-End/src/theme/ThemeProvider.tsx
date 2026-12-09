import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ConfigProvider as AntdConfigProvider, theme as antdTheme } from 'antd';
import { ConfigProvider as ChartsConfigProvider } from '@ant-design/charts';
import { appConfig } from '@/config/appConfig';

/** 主题模式：浅色 / 暗黑 */
export type ThemeMode = 'light' | 'dark';
/** 实际生效的主题（与 mode 一致，保留该字段便于组件按明暗分支） */
export type ResolvedTheme = ThemeMode;

interface ThemeContextValue {
  mode: ThemeMode;
  resolved: ResolvedTheme;
  isDark: boolean;
  setMode: (mode: ThemeMode) => void;
  toggleMode: () => void;
}

const { storageKey, defaultMode, primaryColor, borderRadius } = appConfig.theme;

/** 读取本地保存的主题模式，非法值回退到默认模式 */
const readStoredMode = (): ThemeMode => {
  try {
    const stored = localStorage.getItem(storageKey);
    return stored === 'light' || stored === 'dark' ? stored : defaultMode;
  } catch {
    return defaultMode;
  }
};

const ThemeModeContext = createContext<ThemeContextValue | null>(null);

/**
 * 全局主题提供者：
 * 1. 维护浅色 / 暗黑两档主题，并持久化用户选择；
 * 2. 把生效主题写到 <html data-theme="...">，供 main.css 中的 CSS 变量切换；
 * 3. 同时驱动 Ant Design 组件与 G2 图表（@ant-design/plots）的明暗主题。
 */
export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [mode, setModeState] = useState<ThemeMode>(readStoredMode);
  const resolved: ResolvedTheme = mode;

  // 主题落到根节点，CSS 变量与首屏脚本共用同一个 data-theme 约定
  useEffect(() => {
    document.documentElement.dataset.theme = resolved;
    document.documentElement.style.colorScheme = resolved;
  }, [resolved]);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    try {
      localStorage.setItem(storageKey, next);
    } catch {
      // 隐私模式等场景 localStorage 不可写，忽略即可
    }
  }, []);

  const toggleMode = useCallback(() => {
    setMode(mode === 'dark' ? 'light' : 'dark');
  }, [mode, setMode]);

  const antdThemeConfig = useMemo(
    () => ({
      algorithm: resolved === 'dark' ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
      token: {
        colorPrimary: primaryColor,
        borderRadius,
        fontFamily:
          "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif",
      },
      components: {
        Layout: {
          headerPadding: 0,
          headerHeight: 64,
          bodyBg: 'transparent',
        },
        Menu: {
          itemBorderRadius: 8,
          itemMarginInline: 8,
        },
        Card: {
          borderRadiusLG: borderRadius + 2,
        },
        Table: {
          headerBg: resolved === 'dark' ? '#1c2230' : '#f4f7fd',
          headerColor: resolved === 'dark' ? '#c8d3e6' : '#1c2b4a',
        },
      },
    }),
    [resolved],
  );

  // G2 图表统一跟随明暗模式：classic / classicDark
  const chartsThemeConfig = useMemo(
    () => ({
      common: {
        theme: { type: resolved === 'dark' ? ('classicDark' as const) : ('classic' as const) },
      },
    }),
    [resolved],
  );

  const contextValue = useMemo(
    () => ({ mode, resolved, isDark: resolved === 'dark', setMode, toggleMode }),
    [mode, resolved, setMode, toggleMode],
  );

  return (
    <ThemeModeContext.Provider value={contextValue}>
      <AntdConfigProvider theme={antdThemeConfig}>
        <ChartsConfigProvider {...chartsThemeConfig}>{children}</ChartsConfigProvider>
      </AntdConfigProvider>
    </ThemeModeContext.Provider>
  );
};

/** 读取当前主题模式与切换方法（必须在 ThemeProvider 内使用） */
export const useThemeMode = (): ThemeContextValue => {
  const context = useContext(ThemeModeContext);
  if (!context) {
    throw new Error('useThemeMode 必须在 ThemeProvider 内使用');
  }
  return context;
};
