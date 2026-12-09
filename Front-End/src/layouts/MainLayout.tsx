import React, { useState, useEffect } from 'react';
import { Layout, Menu, Modal, Segmented, Tooltip, Button, Drawer, theme } from 'antd';
import {
  ExclamationCircleFilled,
  MenuOutlined,
  SunOutlined,
  MoonOutlined,
  LineChartOutlined,
  CloseOutlined,
} from '@ant-design/icons';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { menuItems, menuPathMap } from '@/config/menuConfig';
import { appConfig } from '@/config/appConfig';
import type { MenuProps } from 'antd';
import UserManual from '@/components/UserManual';
import { useThemeMode } from '@/theme/ThemeProvider';
import type { ThemeMode } from '@/theme/ThemeProvider';

const { Header, Content, Sider } = Layout;

const { siderWidth, siderCollapsedWidth, mobileBreakpoint } = appConfig.theme;

/** localStorage 中记录“投资风险提示”最近展示日期的键名 */
const RISK_NOTICE_DATE_KEY = 'risk_disclaimer_shown_date';

/** 本地日期字符串 YYYY-MM-DD（按本地时区） */
const getTodayStr = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

/** 监听是否为移动端视口（与 CSS 断点保持一致） */
const useIsMobile = () => {
  const [isMobile, setIsMobile] = useState<boolean>(
    () => window.matchMedia(`(max-width: ${mobileBreakpoint}px)`).matches,
  );

  useEffect(() => {
    const media = window.matchMedia(`(max-width: ${mobileBreakpoint}px)`);
    const onChange = (event: MediaQueryListEvent) => setIsMobile(event.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  return isMobile;
};

const THEME_MODE_META: Record<ThemeMode, { label: string; icon: React.ReactNode }> = {
  light: { label: '浅色', icon: <SunOutlined /> },
  dark: { label: '暗黑', icon: <MoonOutlined /> },
};

const THEME_MODE_ORDER: ThemeMode[] = ['light', 'dark'];

/**
 * 主题切换入口：
 * - 桌面端：浅色 / 暗黑两档 Segmented，清晰直观；
 * - 移动端：单按钮切换，节省顶栏空间。
 */
const ThemeModeSwitch: React.FC<{ compact?: boolean }> = ({ compact }) => {
  const { mode, setMode, toggleMode } = useThemeMode();

  if (compact) {
    return (
      <Button
        type="text"
        aria-label={mode === 'dark' ? '切换为浅色模式' : '切换为暗黑模式'}
        icon={THEME_MODE_META[mode].icon}
        onClick={toggleMode}
      />
    );
  }

  return (
    <Segmented
      className="app-theme-switch"
      size="small"
      value={mode}
      onChange={(value) => setMode(value as ThemeMode)}
      options={THEME_MODE_ORDER.map((item) => ({
        value: item,
        label: (
          <Tooltip title={THEME_MODE_META[item].label}>
            <span style={{ display: 'inline-flex', alignItems: 'center' }}>
              {THEME_MODE_META[item].icon}
            </span>
          </Tooltip>
        ),
      }))}
    />
  );
};

/** 投资风险温馨提示：每天最多弹出一次（按本地日期去重） */
const RiskDisclaimerModal: React.FC = () => {
  const {
    token: themeVars,
  } = theme.useToken();
  // 惰性初始化：今天尚未展示过则默认打开
  const [open, setOpen] = useState<boolean>(
    () => localStorage.getItem(RISK_NOTICE_DATE_KEY) !== getTodayStr(),
  );

  const handleClose = () => {
    localStorage.setItem(RISK_NOTICE_DATE_KEY, getTodayStr());
    setOpen(false);
  };

  return (
    <Modal
      open={open}
      title={
        <span style={{ fontSize: 16, fontWeight: 600 }}>
          <ExclamationCircleFilled style={{ color: '#faad14', marginRight: 8 }} />
          温馨提示
        </span>
      }
      closable={false}
      maskClosable={false}
      keyboard={false}
      okText="我已知晓，继续使用"
      onOk={handleClose}
      cancelButtonProps={{ style: { display: 'none' } }}
      centered
    >
      <div style={{ fontSize: 14, lineHeight: 1.9, color: themeVars.colorText }}>
        <p style={{ margin: '8px 0' }}>
          ⚠️ 本平台仅用于数据展示与学习研究，所有数据与策略信号
          <strong style={{ color: themeVars.colorError }}>不构成任何投资建议</strong>，据此操作风险自担。
        </p>
        <p style={{ margin: '8px 0', color: themeVars.colorTextTertiary, fontSize: 12 }}>
          市场有风险，投资需谨慎。
        </p>
      </div>
    </Modal>
  );
};

const MainLayout: React.FC = () => {
  const isMobile = useIsMobile();
  // 初始状态：宽屏展开、窄屏收起；移动端不使用折叠态
  const [collapsed, setCollapsed] = useState<boolean>(() => window.innerWidth < 1200);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const findSelectedKey = (path: string): string | null => {
    const findKey = (items: MenuProps['items']): string | null => {
      if (!items) {
        return null;
      }
      for (const item of items) {
        if (!item) {
          continue;
        }
        const key = String(item.key);
        if (menuPathMap[key] === path) {
          return key;
        }
        if ('children' in item && item.children) {
          const found = findKey(item.children);
          if (found) {
            return found;
          }
        }
      }
      return null;
    };
    return findKey(menuItems);
  };

  /**
   * 详情页等不在菜单配置中的路由：按路径前缀匹配最近的上级菜单，
   * 让面包屑与选中菜单仍能指向所属列表页，而不是错误地高亮「首页」。
   */
  const findClosestMenuKey = (path: string): string | null => {
    let matchedKey: string | null = null;
    let matchedLength = 0;
    Object.entries(menuPathMap).forEach(([key, menuPath]) => {
      const prefix = menuPath.endsWith('/') ? menuPath : `${menuPath}/`;
      if (path.startsWith(prefix) && menuPath.length > matchedLength) {
        matchedKey = key;
        matchedLength = menuPath.length;
      }
    });
    return matchedKey;
  };

  const exactKey = findSelectedKey(location.pathname);
  const closestKey = exactKey ? null : findClosestMenuKey(location.pathname);
  /** 是否为「菜单外的详情页」：用于面包屑追加“详情”并展示通用标题 */
  const isDetailPage = !exactKey && !!closestKey;
  const selectedKeys = [exactKey || closestKey || 'home'];

  const findMenuPath = (key: string, items: MenuProps['items'], parentPath: string[] = []): string[] | null => {
    if (!items) {
      return null;
    }
    for (const item of items) {
      if (!item) {
        continue;
      }
      const itemKey = String(item.key);
      if (itemKey === key) {
        return [...parentPath, (item as { label: string }).label];
      }
      if ('children' in item && item.children) {
        const found = findMenuPath(key, item.children, [...parentPath, (item as { label: string }).label]);
        if (found) {
          return found;
        }
      }
    }
    return null;
  };

  const currentMenuPath = (() => {
    const key = selectedKeys[0];
    const path = findMenuPath(key, menuItems);
    const base = path ? path.join(' > ') : '首页';
    // 菜单外的详情页在面包屑末尾追加“详情”，避免看起来仍停留在列表页
    return isDetailPage ? `${base} > 详情` : base;
  })();

  /** 顶栏主标题：首页展示平台名，详情页展示“详情”，其余页面展示当前末级菜单名 */
  const pageTitle = (() => {
    if (selectedKeys[0] === 'home') {
      return '数据分析平台';
    }
    if (isDetailPage) {
      return '详情';
    }
    const parts = currentMenuPath.split(' > ');
    return parts[parts.length - 1] || '数据分析平台';
  })();

  const handleMenuClick: MenuProps['onClick'] = (e) => {
    const path = menuPathMap[e.key];
    if (path) {
      navigate(path);
      setDrawerOpen(false);
    }
  };

  /** 侧边栏内容（桌面固定侧栏与移动端抽屉共用） */
  const renderSiderContent = (siderCollapsed: boolean) => (
    <>
      <div className="app-brand">
        <span className="app-brand-mark">
          <LineChartOutlined />
        </span>
        <div className="app-brand-text">
          <strong>Financial Workbench</strong>
          <small>财经数据分析平台</small>
        </div>
      </div>
      <div className="app-sider-menu">
        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={selectedKeys}
          items={menuItems}
          onClick={handleMenuClick}
        />
      </div>
      {!isMobile && (
        <button
          type="button"
          className="app-sider-trigger"
          onClick={() => setCollapsed(!siderCollapsed)}
          aria-label={siderCollapsed ? '展开菜单' : '收起菜单'}
        >
          {siderCollapsed ? <MenuOutlined /> : <MenuOutlined rotate={180} />}
        </button>
      )}
    </>
  );

  return (
    <Layout className="app-shell" hasSider={!isMobile}>
      <RiskDisclaimerModal />
      {isMobile ? (
        <Drawer
          className="app-sider-drawer"
          placement="left"
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          styles={{ wrapper: { width: siderWidth }, body: { padding: 0 } }}
        >
          <button
            type="button"
            className="app-drawer-close"
            aria-label="关闭菜单"
            onClick={() => setDrawerOpen(false)}
          >
            <CloseOutlined />
          </button>
          {renderSiderContent(false)}
        </Drawer>
      ) : (
        <Sider
          className="app-sider"
          collapsible
          collapsed={collapsed}
          onCollapse={setCollapsed}
          trigger={null}
          width={siderWidth}
          collapsedWidth={siderCollapsedWidth}
          style={{
            overflow: 'hidden',
            height: '100vh',
            position: 'fixed',
            left: 0,
            top: 0,
            bottom: 0,
            zIndex: 30,
          }}
        >
          {renderSiderContent(collapsed)}
        </Sider>
      )}
      <Layout
        style={{
          marginLeft: isMobile ? 0 : collapsed ? siderCollapsedWidth : siderWidth,
          transition: 'margin-left 0.2s ease',
          minWidth: 0,
        }}
      >
        <Header className="app-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            {isMobile && (
              <Button
                type="text"
                aria-label="打开菜单"
                icon={<MenuOutlined />}
                onClick={() => setDrawerOpen(true)}
              />
            )}
            <div className="app-header-title">
              <div className="app-header-crumb">{currentMenuPath}</div>
              <h1>{pageTitle}</h1>
            </div>
          </div>
          <div className="app-header-actions">
            <ThemeModeSwitch compact={isMobile} />
            <UserManual />
          </div>
        </Header>
        <Content className="app-content">
          <div className="app-content-inner">
            <Outlet />
          </div>
        </Content>
        <div className="app-footer">© 2026 luoguancong. All rights reserved.</div>
      </Layout>
    </Layout>
  );
};

export default MainLayout;
