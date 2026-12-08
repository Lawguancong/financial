/**
 * 列表页「自选 / 自定义分组」本地存储公共逻辑。
 *
 * 列表页负责维护数据，详情页「加入自选 / 加入分组 / 移出分组」复用同一份 localStorage：
 * - 这里只处理解析、成员判断与不可变增删，不直接读写 localStorage，便于在 Node 中测试；
 * - 标的对象的行情字段由列表页刷新行情时按代码合并补齐，详情页只写入标识与名称。
 */

/** 固定「自选」分组名称（列表页与详情页共用） */
export const SELECTED_GROUP_LABEL = '自选';

/** 自定义分组 tab */
export interface FavoriteGroupTab {
  key: string;
  label: string;
}

/** 分组内标的：字段名随品类不同（代码/指数代码/code/基金代码 等） */
export type FavoriteGroupItem = Record<string, unknown>;

const isRecord = (value: unknown): value is FavoriteGroupItem =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 解析自定义分组 tabs（非法结构返回空数组） */
export const parseGroupTabs = (raw: string | null): FavoriteGroupTab[] => {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is FavoriteGroupTab =>
        isRecord(item) && typeof item.key === 'string' && typeof item.label === 'string',
    );
  } catch {
    return [];
  }
};

/** 解析单个分组/自选的标的列表（非法结构返回空数组） */
export const parseGroupList = (raw: string | null): FavoriteGroupItem[] => {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isRecord) : [];
  } catch {
    return [];
  }
};

/** 解析自定义分组标的 Map，并剔除已不存在分组与非法值 */
export const parseGroupItems = (
  raw: string | null,
  validKeys?: Set<string>,
): Record<string, FavoriteGroupItem[]> => {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return {};
    const result: Record<string, FavoriteGroupItem[]> = {};
    Object.keys(parsed).forEach(key => {
      if (validKeys && !validKeys.has(key)) return;
      const list = parsed[key];
      if (Array.isArray(list)) result[key] = list.filter(isRecord);
    });
    return result;
  } catch {
    return {};
  }
};

/** 读取标的在某分组中的唯一标识（缺失返回空字符串） */
export const getFavoriteItemKey = (item: FavoriteGroupItem, idField: string): string => {
  const value = item[idField];
  return value === undefined || value === null ? '' : String(value);
};

/** 判断标的是否已在列表中（按指定标识字段全等，空标识不匹配） */
export const isItemInGroup = (
  list: FavoriteGroupItem[],
  idField: string,
  itemId: string,
): boolean => {
  if (!itemId) return false;
  return list.some(item => getFavoriteItemKey(item, idField) === itemId);
};

/** 构造详情页写入分组的标的对象（只含标识、名称与额外固定字段） */
export const buildFavoriteItem = (
  idField: string,
  itemId: string,
  nameField: string,
  itemName?: string,
  extraFields?: Record<string, unknown>,
): FavoriteGroupItem => ({
  [idField]: itemId,
  [nameField]: itemName || itemId,
  ...(extraFields || {}),
});

/** 追加标的；已存在时原样返回并标记 added=false */
export const appendItemToList = (
  list: FavoriteGroupItem[],
  item: FavoriteGroupItem,
  idField: string,
): { list: FavoriteGroupItem[]; added: boolean } => {
  const itemId = getFavoriteItemKey(item, idField);
  if (isItemInGroup(list, idField, itemId)) return { list, added: false };
  return { list: [...list, item], added: true };
};

/** 移除标的；removed 表示是否实际移除 */
export const removeItemFromList = (
  list: FavoriteGroupItem[],
  idField: string,
  itemId: string,
): { list: FavoriteGroupItem[]; removed: boolean } => {
  const next = list.filter(item => getFavoriteItemKey(item, idField) !== itemId);
  if (next.length === list.length) return { list, removed: false };
  return { list: next, removed: true };
};

/** 新建分组 key（与列表页一致的 `custom-时间戳` 规则） */
export const createGroupKey = (now: number = Date.now()): string => `custom-${now}`;

/** 校验新建分组名称；合法返回 null，否则返回提示文案 */
export const validateGroupLabel = (label: string, existingLabels: string[]): string | null => {
  const name = label.trim();
  if (!name) return '请输入分组名称';
  if (name === SELECTED_GROUP_LABEL || existingLabels.includes(name)) return '分组名称已存在';
  return null;
};
