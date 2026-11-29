export interface Heading {
  id: string;
  text: string;
  level: number;
  line: number;
}

export interface ImageReference {
  id: number;
  href: string;
}

export interface RenderOutput {
  html: string;
  headings: Heading[];
  links: string[];
  images: ImageReference[];
  codeBlocks: string[];
  anchors: AnchorTarget[];
  tables: TableExport[];
  fragments?: string[];
  blocks?: Array<{ id: string; line?: number; text: string; ordinal: number }>;
  layoutLarge?: boolean;
}
export interface AnchorTarget {
  index: number; id: string; domId: string; kind: 'heading' | 'footnote' | 'footnoteRef'; sourceLine?: number;
}
export interface TableExport {
  index: number; rows: number; columns: number; text?: string; unavailable?: 'too-large' | 'unsupported';
}
export type NavigationTarget = { kind: 'start' } | { kind: 'anchor'; anchorIndex: number };
export type CopyStatus = 'pending' | 'copied' | 'failed' | 'busy' | 'canceled';
export type ModalKind = 'none' | 'image' | 'table' | 'settings' | 'recent' | 'outline';
export type ReaderViewPayload = Omit<ReaderPayload, 'tables' | 'links' | 'codeBlocks'> & {
  tables: Array<Omit<TableExport, 'text'>>; links: []; codeBlocks: [];
  initialNavigation?: { requestId: number; target?: NavigationTarget; position?: ReadingPosition; missing?: boolean };
};
export type HostMessage =
  | { type: 'commitAccepted'; version: number }
  | { type: 'copyResult'; version: number; kind: 'code' | 'table'; index: number; requestId: number; status: CopyStatus; message?: string }
  | { type: 'uiCommand'; version: number; requestId: number; action: 'headingPrevious' | 'headingNext' | 'headingSelected'; anchorIndex?: number }
  | { type: 'jump'; version: number; requestId: number; target: NavigationTarget };

export interface ReaderPayload extends RenderOutput {
  version: number;
  path: string;
  imageData: Record<string, string>;
  warnings: string[];
  encoding?: TextEncoding;
  fingerprint?: string;
  position?: ReadingPosition;
  resourcesPending?: boolean;
  large?: boolean;
  bytes?: number;
  stream?: { fragments: number };
}

export type ClientMessage =
  | { type: 'ready' }
  | { type: 'open' }
  | { type: 'refresh' }
  | { type: 'rendered'; version: number }
  | { type: 'firstPaint'; version: number }
  | { type: 'renderChunkRequest'; version: number; offset: number }
  | { type: 'renderFailed'; version: number; message: string }
  | { type: 'navigated'; version: number; requestId: number; result: 'ok' | 'missing' | 'canceled'; position?: ReadingPosition }
  | { type: 'link'; version: number; index: number; intentId: number; sourcePosition?: ReadingPosition }
  | { type: 'copy' | 'copyTable'; version: number; index: number; requestId: number }
  | { type: 'uiContext'; version: number; revision: number; textInput: boolean; composing: boolean; modal: ModalKind };
export type ExtendedClientMessage =
  | { type: 'action'; action: 'home' | 'recent' | 'settings' | 'back' | 'forward' | 'restore' | 'clearRecent' | 'copyPath' | 'revealFile' }
  | { type: 'position'; version: number; position: ReadingPosition }
  | { type: 'navigate'; version: number; intentId: number; target: NavigationTarget; sourcePosition?: ReadingPosition }
  | { type: 'encoding'; encoding: TextEncoding }
  | { type: 'preferences'; patch: Partial<Preferences> }
  | { type: 'openRecent'; path: string; recordId?: number }
  | { type: 'removeRecent'; path: string; recordId?: number }
  | { type: 'cancel' };
export type PageMessage = ClientMessage | ExtendedClientMessage;

export function isClientMessage(value: unknown): value is PageMessage {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  if (item.type === 'cancel') return true;
  if (item.type === 'action') return typeof item.action === 'string' && ['home', 'recent', 'settings', 'back', 'forward', 'restore', 'clearRecent', 'copyPath', 'revealFile'].includes(item.action);
  if (item.type === 'encoding') return typeof item.encoding === 'string' && ['utf-8', 'gbk', 'gb18030'].includes(item.encoding);
  if (item.type === 'preferences') { try { validatePreferences(item.patch); return true; } catch { return false; } }
  if (item.type === 'openRecent' || item.type === 'removeRecent') return typeof item.path === 'string' && item.path.length > 0 && item.path.length <= 32768 && (item.recordId === undefined || Number.isSafeInteger(item.recordId) && Number(item.recordId) > 0);
  if (item.type === 'position') return Number.isSafeInteger(item.version) && Number(item.version) >= 1 && validPosition(item.position);
  const positive = (n: unknown) => Number.isSafeInteger(n) && Number(n) > 0;
  const index = (n: unknown) => Number.isSafeInteger(n) && Number(n) >= 0;
  const position = () => item.sourcePosition === undefined || validPosition(item.sourcePosition);
  if (item.type === 'uiContext') return index(item.version) && positive(item.revision) && typeof item.textInput === 'boolean' && typeof item.composing === 'boolean'
    && typeof item.modal === 'string' && ['none', 'image', 'table', 'settings', 'recent', 'outline'].includes(item.modal);
  if (item.type === 'navigate') return positive(item.version) && positive(item.intentId) && validNavigationTarget(item.target) && position();
  if (item.type === 'ready' || item.type === 'open' || item.type === 'refresh') return true;
  if (item.type === 'rendered' || item.type === 'firstPaint') return Number.isSafeInteger(item.version) && Number(item.version) >= 1;
  if (item.type === 'renderChunkRequest') return Number.isSafeInteger(item.version) && Number(item.version) >= 1
    && Number.isSafeInteger(item.offset) && Number(item.offset) >= 0;
  if (item.type === 'renderFailed') return Number.isSafeInteger(item.version) && Number(item.version) >= 1 && typeof item.message === 'string' && item.message.length <= 1024;
  if (item.type === 'navigated') return positive(item.version) && positive(item.requestId) && typeof item.result === 'string'
    && ['ok', 'missing', 'canceled'].includes(item.result) && (item.position === undefined || validPosition(item.position));
  if (item.type === 'link') return positive(item.version) && index(item.index) && positive(item.intentId) && position();
  return (item.type === 'copy' || item.type === 'copyTable') && positive(item.version) && index(item.index) && positive(item.requestId);
}
export function validNavigationTarget(value: unknown): value is NavigationTarget {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const target = value as Record<string, unknown>;
  return target.kind === 'start' || target.kind === 'anchor' && Number.isSafeInteger(target.anchorIndex) && Number(target.anchorIndex) >= 0;
}
export function validRenderOutput(value: unknown): value is RenderOutput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const item = value as RenderOutput;
  const nonnegative = (n: unknown) => Number.isSafeInteger(n) && Number(n) >= 0;
  return typeof item.html === 'string' && Array.isArray(item.headings) && item.headings.length <= 10000
    && item.headings.every(h => h && typeof h.id === 'string' && typeof h.text === 'string' && Number.isInteger(h.level) && h.level >= 1 && h.level <= 6 && nonnegative(h.line))
    && Array.isArray(item.links) && item.links.every(h => typeof h === 'string')
    && Array.isArray(item.codeBlocks) && item.codeBlocks.every(c => typeof c === 'string')
    && Array.isArray(item.images) && item.images.length <= 100 && item.images.every((image, i) => image && image.id === i && typeof image.href === 'string')
    && Array.isArray(item.anchors) && item.anchors.length <= 16000 && item.anchors.every((a, i) => a && a.index === i && typeof a.id === 'string' && typeof a.domId === 'string'
      && /^(?:vscmdr-heading-|vscmdr-anchor-)/.test(a.domId) && ['heading', 'footnote', 'footnoteRef'].includes(a.kind) && (a.sourceLine === undefined || nonnegative(a.sourceLine)))
    && Array.isArray(item.tables) && item.tables.length <= 100000 && item.tables.every((t, i) => t && t.index === i && nonnegative(t.rows) && nonnegative(t.columns)
      && (t.text === undefined || typeof t.text === 'string' && t.text.length <= 256 * 1024) && (t.unavailable === undefined || t.unavailable === 'too-large' || t.unavailable === 'unsupported'))
    && (item.fragments === undefined || Array.isArray(item.fragments) && item.fragments.every(f => typeof f === 'string'))
    && (item.blocks === undefined || Array.isArray(item.blocks) && item.blocks.every(b => b && typeof b.id === 'string' && typeof b.text === 'string' && nonnegative(b.ordinal) && (b.line === undefined || nonnegative(b.line))));
}
import type { Preferences, ReadingPosition, TextEncoding } from './models';
import { validPosition, validatePreferences } from './models';
