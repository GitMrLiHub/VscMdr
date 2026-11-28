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
  fragments?: string[];
  blocks?: Array<{ id: string; line: number; text: string; ordinal: number }>;
}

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
}

export type ClientMessage =
  | { type: 'ready' }
  | { type: 'open' }
  | { type: 'refresh' }
  | { type: 'rendered'; version: number }
  | { type: 'renderFailed'; version: number; message: string }
  | { type: 'navigated'; version: number; requestId: number }
  | { type: 'link'; version: number; index: number }
  | { type: 'copy'; version: number; index: number };
export type ExtendedClientMessage =
  | { type: 'action'; action: 'home' | 'recent' | 'settings' | 'back' | 'forward' | 'restore' | 'clearRecent' | 'copyPath' | 'revealFile' }
  | { type: 'position'; version: number; position: ReadingPosition }
  | { type: 'navigate'; version: number; id: string }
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
  if (item.type === 'navigate') return Number.isSafeInteger(item.version) && Number(item.version) >= 1 && typeof item.id === 'string' && item.id.length <= 4096;
  if (item.type === 'ready' || item.type === 'open' || item.type === 'refresh') return true;
  if (item.type === 'rendered') return Number.isSafeInteger(item.version) && Number(item.version) >= 1;
  if (item.type === 'renderFailed') return Number.isSafeInteger(item.version) && Number(item.version) >= 1 && typeof item.message === 'string' && item.message.length <= 1024;
  if (item.type === 'navigated') return Number.isSafeInteger(item.version) && Number(item.version) >= 1 && Number.isSafeInteger(item.requestId) && Number(item.requestId) >= 1;
  return (item.type === 'link' || item.type === 'copy')
    && Number.isSafeInteger(item.version) && Number(item.version) >= 1
    && Number.isSafeInteger(item.index) && Number(item.index) >= 0;
}
import type { Preferences, ReadingPosition, TextEncoding } from './models';
import { validPosition, validatePreferences } from './models';
