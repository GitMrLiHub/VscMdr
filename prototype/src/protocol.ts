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
}

export interface ReaderPayload extends RenderOutput {
  version: number;
  path: string;
  imageData: Record<string, string>;
  warnings: string[];
}

export type ClientMessage =
  | { type: 'ready' }
  | { type: 'open' }
  | { type: 'refresh' }
  | { type: 'rendered'; version: number }
  | { type: 'link'; version: number; index: number }
  | { type: 'copy'; version: number; index: number };

export function isClientMessage(value: unknown): value is ClientMessage {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  if (item.type === 'ready' || item.type === 'open' || item.type === 'refresh') return true;
  if (item.type === 'rendered') return Number.isSafeInteger(item.version) && Number(item.version) >= 1;
  return (item.type === 'link' || item.type === 'copy')
    && Number.isSafeInteger(item.version) && Number(item.version) >= 1
    && Number.isSafeInteger(item.index) && Number(item.index) >= 0;
}
