import React, { useEffect, useMemo, useState } from 'react';
import { Button, Dropdown, Input, Modal, Space, message } from 'antd';
import type { MenuProps } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import type { FavoriteGroupStoreConfig } from '@/config/appConfig';
import {
  appendItemToList,
  buildFavoriteItem,
  createGroupKey,
  isItemInGroup,
  parseGroupItems,
  parseGroupList,
  parseGroupTabs,
  removeItemFromList,
  validateGroupLabel,
} from '@/utils/favoriteGroups';
import type { FavoriteGroupItem, FavoriteGroupTab } from '@/utils/favoriteGroups';

/** 「加入分组」菜单里的新建分组项（不会与 `custom-时间戳` 分组 key 冲突） */
const CREATE_GROUP_MENU_KEY = '__create_group__';

export interface DetailFavoriteActionsProps {
  /** 品类对应的列表页自选/分组存储配置 */
  config: FavoriteGroupStoreConfig;
  /** 当前标的唯一标识（股票代码/指数代码/期货 code/基金代码） */
  itemId: string;
  /** 当前标的名称；为空时回退用 itemId */
  itemName?: string;
  /** 写入分组时额外携带的固定字段（如 A 股新浪指数需要标记数据源） */
  extraFields?: Record<string, unknown>;
}

const readStorage = (key: string | null): string | null => {
  if (!key) return null;
  try {
    return localStorage.getItem(key);
  } catch (error) {
    console.log('读取自选/分组失败:', error);
    return null;
  }
};

const writeStorage = (key: string, value: unknown): boolean => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.log('保存自选/分组失败:', error);
    return false;
  }
};

/**
 * 详情页「加入自选 / 加入分组 / 移出分组」操作组。
 *
 * 与对应列表页共用同一份 localStorage：加入后列表页的「自选」或自定义分组中即可看到；
 * 移出分组只解除当前标的与分组的归属关系，不删除分组本身。
 */
const DetailFavoriteActions: React.FC<DetailFavoriteActionsProps> = ({
  config,
  itemId,
  itemName,
  extraFields,
}) => {
  const {
    selectedStorageKey,
    customTabsStorageKey,
    customItemsStorageKey,
    idField,
    nameField,
    itemLabel,
  } = config;
  const supportsCustomGroups = Boolean(customTabsStorageKey && customItemsStorageKey);

  // localStorage 为唯一数据源；写入或收到其他标签页的 storage 事件时 bump 版本重新读取
  const [storageVersion, setStorageVersion] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');

  const refresh = () => setStorageVersion(version => version + 1);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      // key 为 null 表示 localStorage 被整体清空
      if (!event.key) {
        setStorageVersion(version => version + 1);
        return;
      }
      if (
        [selectedStorageKey, customTabsStorageKey, customItemsStorageKey]
          .filter(Boolean)
          .includes(event.key)
      ) {
        setStorageVersion(version => version + 1);
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [selectedStorageKey, customTabsStorageKey, customItemsStorageKey]);

  const { selectedList, tabs, itemsMap } = useMemo(() => {
    const nextTabs = supportsCustomGroups ? parseGroupTabs(readStorage(customTabsStorageKey)) : [];
    const validKeys = new Set(nextTabs.map(tab => tab.key));
    return {
      selectedList: parseGroupList(readStorage(selectedStorageKey)),
      tabs: nextTabs,
      itemsMap: supportsCustomGroups
        ? parseGroupItems(readStorage(customItemsStorageKey), validKeys)
        : {},
    };
    // storageVersion 用于在 localStorage 变化后强制重新解析
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    storageVersion,
    itemId,
    selectedStorageKey,
    customTabsStorageKey,
    customItemsStorageKey,
    supportsCustomGroups,
  ]);

  const displayName = itemName || itemId;
  const buildItem = (): FavoriteGroupItem =>
    buildFavoriteItem(idField, itemId, nameField, displayName, extraFields);

  const isSelected = isItemInGroup(selectedList, idField, itemId);
  const joinedTabs = useMemo(
    () => tabs.filter(tab => isItemInGroup(itemsMap[tab.key] || [], idField, itemId)),
    [tabs, itemsMap, idField, itemId],
  );
  const addableTabs = useMemo(
    () => tabs.filter(tab => !isItemInGroup(itemsMap[tab.key] || [], idField, itemId)),
    [tabs, itemsMap, idField, itemId],
  );

  const handleToggleSelected = () => {
    if (!selectedStorageKey) return;
    if (isSelected) {
      const { list, removed } = removeItemFromList(selectedList, idField, itemId);
      if (!removed) return;
      if (!writeStorage(selectedStorageKey, list)) {
        message.error('保存失败，请检查浏览器存储权限');
        return;
      }
      refresh();
      message.info(`已从自选移除 ${displayName}`);
      return;
    }
    const { list, added } = appendItemToList(selectedList, buildItem(), idField);
    if (!added) {
      message.info(`「${displayName}」已在自选中`);
      return;
    }
    if (!writeStorage(selectedStorageKey, list)) {
      message.error('保存失败，请检查浏览器存储权限');
      return;
    }
    refresh();
    message.success(`已添加 ${displayName} 到自选`);
  };

  const handleAddToGroup = (groupKey: string) => {
    if (!customItemsStorageKey) return;
    const tab = tabs.find(item => item.key === groupKey);
    if (!tab) return;
    const { list, added } = appendItemToList(itemsMap[groupKey] || [], buildItem(), idField);
    if (!added) {
      message.info(`「${displayName}」已在「${tab.label}」中`);
      return;
    }
    if (!writeStorage(customItemsStorageKey, { ...itemsMap, [groupKey]: list })) {
      message.error('保存失败，请检查浏览器存储权限');
      return;
    }
    refresh();
    message.success(`已添加 ${displayName} 到「${tab.label}」`);
  };

  const handleRemoveFromGroup = (groupKey: string) => {
    if (!customItemsStorageKey) return;
    const tab = tabs.find(item => item.key === groupKey);
    if (!tab) return;
    const { list, removed } = removeItemFromList(itemsMap[groupKey] || [], idField, itemId);
    if (!removed) return;
    if (!writeStorage(customItemsStorageKey, { ...itemsMap, [groupKey]: list })) {
      message.error('保存失败，请检查浏览器存储权限');
      return;
    }
    refresh();
    message.info(`已从「${tab.label}」移除 ${displayName}`);
  };

  const handleCreateGroup = () => {
    if (!customTabsStorageKey || !customItemsStorageKey) return;
    const error = validateGroupLabel(newGroupName, tabs.map(tab => tab.label));
    if (error) {
      message.warning(error);
      return;
    }
    const label = newGroupName.trim();
    const key = createGroupKey();
    const nextTabs: FavoriteGroupTab[] = [...tabs, { key, label }];
    const nextMap = { ...itemsMap, [key]: [buildItem()] };
    if (!writeStorage(customTabsStorageKey, nextTabs) || !writeStorage(customItemsStorageKey, nextMap)) {
      message.error('保存失败，请检查浏览器存储权限');
      return;
    }
    setCreateOpen(false);
    setNewGroupName('');
    refresh();
    message.success(`分组「${label}」已创建并加入 ${displayName}`);
  };

  const addMenuItems: MenuProps['items'] = [
    ...addableTabs.map(tab => ({ key: tab.key, label: tab.label })),
    ...(addableTabs.length > 0 ? [{ type: 'divider' as const }] : []),
    { key: CREATE_GROUP_MENU_KEY, label: '新建分组', icon: <PlusOutlined /> },
  ];

  const removeMenuItems: MenuProps['items'] = joinedTabs.map(tab => ({
    key: tab.key,
    label: tab.label,
  }));

  if (!itemId) return null;

  return (
    <>
      <Space size={8} wrap>
        {selectedStorageKey && (
          <Button
            size="small"
            type={isSelected ? 'default' : 'primary'}
            title={`与列表页「自选${itemLabel}」共用同一份数据`}
            onClick={handleToggleSelected}
          >
            {isSelected ? '取消自选' : '加入自选'}
          </Button>
        )}
        {supportsCustomGroups && (
          <>
            <Dropdown
              trigger={['click']}
              menu={{
                items: addMenuItems,
                onClick: ({ key }) => {
                  if (key === CREATE_GROUP_MENU_KEY) {
                    setCreateOpen(true);
                    return;
                  }
                  handleAddToGroup(String(key));
                },
              }}
            >
              <Button size="small" title={`把当前${itemLabel}加入列表页的自定义分组`}>
                加入分组
              </Button>
            </Dropdown>
            <Dropdown
              trigger={['click']}
              disabled={joinedTabs.length === 0}
              menu={{
                items: removeMenuItems,
                onClick: ({ key }) => handleRemoveFromGroup(String(key)),
              }}
            >
              <Button
                size="small"
                title={
                  joinedTabs.length === 0
                    ? `当前${itemLabel}不在任何自定义分组中`
                    : `把当前${itemLabel}移出分组（分组本身保留）`
                }
              >
                移出分组
              </Button>
            </Dropdown>
          </>
        )}
      </Space>
      {supportsCustomGroups && (
        <Modal
          title="新建分组"
          open={createOpen}
          okText="创建并加入"
          cancelText="取消"
          onOk={handleCreateGroup}
          onCancel={() => {
            setCreateOpen(false);
            setNewGroupName('');
          }}
        >
          <Input
            autoFocus
            maxLength={12}
            placeholder="请输入分组名称"
            value={newGroupName}
            onChange={event => setNewGroupName(event.target.value)}
            onPressEnter={handleCreateGroup}
          />
        </Modal>
      )}
    </>
  );
};

export default DetailFavoriteActions;
