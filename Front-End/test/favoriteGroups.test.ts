/**
 * favoriteGroups（列表页自选/自定义分组与详情页共用存储逻辑）测试
 *
 * 覆盖：非法 JSON/结构解析、分组键清理、成员判断、不可变增删、新建分组名称校验。
 * 不覆盖依赖浏览器环境的 localStorage 读写与 React 组件交互。
 *
 * 运行：cd Front-End && npm test
 */

import {
  appendItemToList,
  buildFavoriteItem,
  createGroupKey,
  getFavoriteItemKey,
  isItemInGroup,
  parseGroupItems,
  parseGroupList,
  parseGroupTabs,
  removeItemFromList,
  SELECTED_GROUP_LABEL,
  validateGroupLabel,
} from '../src/utils/favoriteGroups';
import { assert, eq, summary } from './testUtils';

// ── 解析：自定义分组 tabs ──
eq(parseGroupTabs(null).length, 0, 'parseGroupTabs: null 返回空数组');
eq(parseGroupTabs('not-json').length, 0, 'parseGroupTabs: 非法 JSON 返回空数组');
eq(parseGroupTabs('{"key":"a"}').length, 0, 'parseGroupTabs: 非数组返回空数组');

const tabs = parseGroupTabs(
  JSON.stringify([
    { key: 'custom-1', label: '银行' },
    { key: 'custom-2', label: '白酒' },
    { key: 1, label: '非法 key' },
    { key: 'custom-3' },
    null,
  ]),
);
eq(tabs.length, 2, 'parseGroupTabs: 过滤缺少 key/label 的非法项');
eq(tabs[1].label, '白酒', 'parseGroupTabs: 保留合法分组顺序');

// ── 解析：单个分组/自选列表 ──
eq(parseGroupList(null).length, 0, 'parseGroupList: null 返回空数组');
eq(parseGroupList('[]').length, 0, 'parseGroupList: 空数组返回空数组');
eq(parseGroupList('{"代码":"000001"}').length, 0, 'parseGroupList: 对象返回空数组');
eq(parseGroupList('[{"代码":"000001"}, 1, "x", null]').length, 1, 'parseGroupList: 过滤非对象项');

// ── 解析：自定义分组标的 Map ──
const itemsMap = parseGroupItems(
  JSON.stringify({
    'custom-1': [{ 代码: '000001' }],
    'custom-2': [{ 代码: '600000' }],
    'deleted-group': [{ 代码: '000002' }],
    'custom-3': 'not-array',
  }),
  new Set(['custom-1', 'custom-2', 'custom-3']),
);
eq(Object.keys(itemsMap).length, 2, 'parseGroupItems: 剔除已不存在分组的残留数据');
eq(itemsMap['custom-1'].length, 1, 'parseGroupItems: 保留有效分组的标的');
assert(!('custom-3' in itemsMap), 'parseGroupItems: 非数组值不进入结果');

// ── 标识读取与成员判断 ──
eq(getFavoriteItemKey({ 代码: '000001' }, '代码'), '000001', 'getFavoriteItemKey: 字符串标识');
eq(getFavoriteItemKey({ 代码: 1 }, '代码'), '1', 'getFavoriteItemKey: 数字标识转字符串');
eq(getFavoriteItemKey({}, '代码'), '', 'getFavoriteItemKey: 缺失标识返回空字符串');
assert(isItemInGroup([{ 代码: '000001' }], '代码', '000001'), 'isItemInGroup: 已存在');
assert(!isItemInGroup([{ 代码: '000001' }], '代码', '000002'), 'isItemInGroup: 不存在');
assert(!isItemInGroup([{ 代码: '000001' }], '代码', ''), 'isItemInGroup: 空标识不匹配');

// ── 构造详情页写入对象 ──
const item = buildFavoriteItem('指数代码', '000985', '指数简称', '中证全指');
eq(item['指数代码'], '000985', 'buildFavoriteItem: 写入标识字段');
eq(item['指数简称'], '中证全指', 'buildFavoriteItem: 写入名称字段');
eq(buildFavoriteItem('code', 'CL', 'symbol', '').symbol, 'CL', 'buildFavoriteItem: 名称为空时回退标识');
eq(
  buildFavoriteItem('指数代码', 'sh000001', '指数简称', '上证指数', { 数据源: '新浪' })['数据源'],
  '新浪',
  'buildFavoriteItem: 合并额外固定字段',
);

// ── 追加 ──
const appendOnce = appendItemToList([], item, '指数代码');
eq(appendOnce.added, true, 'appendItemToList: 首次追加成功');
eq(appendOnce.list.length, 1, 'appendItemToList: 返回新数组');
const appendTwice = appendItemToList(appendOnce.list, item, '指数代码');
eq(appendTwice.added, false, 'appendItemToList: 重复追加被忽略');
eq(appendTwice.list, appendOnce.list, 'appendItemToList: 重复追加返回原数组');

// ── 移除 ──
const removed = removeItemFromList(appendOnce.list, '指数代码', '000985');
eq(removed.removed, true, 'removeItemFromList: 命中并移除');
eq(removed.list.length, 0, 'removeItemFromList: 移除后列表为空');
const removeMissing = removeItemFromList(appendOnce.list, '指数代码', '999999');
eq(removeMissing.removed, false, 'removeItemFromList: 未命中返回 removed=false');
eq(removeMissing.list, appendOnce.list, 'removeItemFromList: 未命中返回原数组');

// ── 新建分组 key 与名称校验 ──
eq(createGroupKey(1700000000000), 'custom-1700000000000', 'createGroupKey: 使用 custom-时间戳');
eq(SELECTED_GROUP_LABEL, '自选', 'SELECTED_GROUP_LABEL: 固定为「自选」');
eq(validateGroupLabel('', []), '请输入分组名称', 'validateGroupLabel: 空名称拦截');
eq(validateGroupLabel('   ', []), '请输入分组名称', 'validateGroupLabel: 纯空格拦截');
eq(validateGroupLabel('自选', []), '分组名称已存在', 'validateGroupLabel: 与自选重名拦截');
eq(validateGroupLabel('银行', ['银行']), '分组名称已存在', 'validateGroupLabel: 与已有分组重名拦截');
eq(validateGroupLabel('  银行  ', ['白酒']), null, 'validateGroupLabel: 合法名称通过并忽略首尾空格');

summary();
