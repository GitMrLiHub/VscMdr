export type TextEncoding = 'utf-8' | 'gbk' | 'gb18030';
export interface Preferences {
  theme: 'system' | 'light' | 'dark';
  fontFamily: string;
  fontSizePx: number;
  lineHeight: number;
  contentMaxWidthPx: number;
  outlineVisible: boolean;
  outlineWidthPx: number;
  outlineExpandDepth: 'all' | number;
  outlineLongTitle: 'wrap' | 'ellipsis';
  outlineFollow: boolean;
  codeWrap: boolean;
}
export const defaults: Preferences = {
  theme: 'system', fontFamily: 'system-ui', fontSizePx: 16, lineHeight: 1.75,
  contentMaxWidthPx: 980, outlineVisible: true, outlineWidthPx: 240,
  outlineExpandDepth: 'all', outlineLongTitle: 'wrap', outlineFollow: true, codeWrap: false
};
export function validatePreferences(patch: unknown): Partial<Preferences> {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('设置格式错误。');
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    const range = { fontSizePx: [12, 32], lineHeight: [1.2, 2.4], contentMaxWidthPx: [480, 1600], outlineWidthPx: [160, 480] }[key];
    let valid = range ? typeof value === 'number' && Number.isFinite(value) && value >= range[0] && value <= range[1]
      : key === 'theme' ? typeof value === 'string' && ['system', 'light', 'dark'].includes(value)
      : key === 'fontFamily' ? typeof value === 'string' && value.length > 0 && value.length <= 128 && !/[\u0000-\u001f;{}<>]|url\(/i.test(value)
      : key === 'outlineExpandDepth' ? value === 'all' || Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 6
      : key === 'outlineLongTitle' ? value === 'wrap' || value === 'ellipsis'
      : ['outlineVisible', 'outlineFollow', 'codeWrap'].includes(key) && typeof value === 'boolean';
    if (!valid) throw new Error('无效的阅读设置：' + key);
    result[key] = value;
  }
  return result;
}
export interface ReadingPosition {
  sequence: number;
  headingId?: string;
  headingText?: string;
  blockId?: string;
  blockOrdinal?: number;
  sourceLine?: number;
  blockOffsetRatio: number;
  textBefore?: string;
  textAfter?: string;
  progressRatio: number;
}
export function validPosition(value: unknown): value is ReadingPosition {
  if (!value || typeof value !== 'object') return false;
  const p = value as Record<string, unknown>;
  return Number.isSafeInteger(p.sequence) && Number(p.sequence) >= 0
    && [p.progressRatio, p.blockOffsetRatio].every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1)
    && ['blockOrdinal', 'sourceLine'].every(k => p[k] === undefined || Number.isSafeInteger(p[k]) && Number(p[k]) >= 0)
    && ['headingId', 'headingText', 'blockId', 'textBefore', 'textAfter'].every(k => p[k] === undefined || typeof p[k] === 'string' && (p[k] as string).length <= 1024);
}
export interface RecentItem { path: string; documentId?: string; recordId?: number; position?: ReadingPosition }
export interface StateSnapshot { preferences: Preferences; preferencesRevision: number; codeWrapRevision: number; recent: RecentItem[]; closed: RecentItem[] }
export interface OutlineNode<T extends { id: string; text: string; level: number }> { heading: T; children: OutlineNode<T>[] }
export function outlineTree<T extends { id: string; text: string; level: number }>(headings: T[]): OutlineNode<T>[] {
  const roots: OutlineNode<T>[] = [], stack: OutlineNode<T>[] = [];
  for (const heading of headings) {
    const node: OutlineNode<T> = { heading, children: [] };
    while (stack.length && stack[stack.length - 1].heading.level >= heading.level) stack.pop();
    (stack.length ? stack[stack.length - 1].children : roots).push(node); stack.push(node);
  }
  return roots;
}
export function literalMatches(text: string, query: string, caseSensitive = false, limit = 5000): Array<{ start: number; end: number }> {
  if (!query || query.length > 256) return [];
  const escaped = query.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
  const regex = new RegExp(escaped, caseSensitive ? 'gu' : 'giu');
  const result: Array<{ start: number; end: number }> = [];
  for (const match of text.matchAll(regex)) { result.push({ start: match.index, end: match.index + match[0].length }); if (result.length >= limit) break; }
  return result;
}
