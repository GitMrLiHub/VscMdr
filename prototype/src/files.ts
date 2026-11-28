import { open, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { imageSize } from 'image-size';
import { MAX_DOCUMENT_BYTES, MAX_IMAGE_BYTES, MAX_IMAGE_DIMENSION, MAX_IMAGE_PIXELS, MAX_LINE_LENGTH } from './limits';

const supported = new Set(['.md', '.markdown', '.mkd']);

function checkCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error('已取消读取。');
}

export async function canonicalMarkdown(filePath: string): Promise<string> {
  const resolved = await realpath(filePath);
  if (!supported.has(path.extname(resolved).toLowerCase())) {
    throw new Error('请选择 .md、.markdown 或 .mkd 文件。');
  }
  const handle = await open(resolved, 'r');
  try {
    if (!(await handle.stat()).isFile()) throw new Error('请选择文件，不能打开文件夹。');
  } finally {
    await handle.close();
  }
  return resolved;
}

export async function readBounded(filePath: string, limit: number, signal?: AbortSignal): Promise<Buffer> {
  checkCancelled(signal);
  if (!Number.isSafeInteger(limit) || limit < 0) throw new Error('无效的读取上限。');
  const handle = await open(filePath, 'r');
  try {
    checkCancelled(signal);
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error('目标不是普通文件。');
    if (stat.size > limit) throw new Error('文件超过当前原型的读取上限。');
    const chunks: Buffer[] = [];
    let total = 0;
    while (true) {
      checkCancelled(signal);
      const buffer = Buffer.alloc(Math.min(65_536, limit + 1 - total));
      const result = await handle.read(buffer, 0, buffer.length, null);
      checkCancelled(signal);
      if (result.bytesRead === 0) return Buffer.concat(chunks, total);
      total += result.bytesRead;
      if (total > limit) throw new Error('文件读取过程中超过了原型上限。');
      chunks.push(buffer.subarray(0, result.bytesRead));
    }
  } finally {
    await handle.close();
  }
}

export async function readMarkdown(filePath: string, signal?: AbortSignal): Promise<string> {
  const bytes = await readBounded(filePath, MAX_DOCUMENT_BYTES, signal);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('此原型目前支持 UTF-8 文档，无法按 UTF-8 读取该文件。');
  }
  if (text.includes('\0')) throw new Error('文件包含二进制内容，无法作为 Markdown 阅读。');
  if (text.split(/\r\n?|\n/).some(line => line.length > MAX_LINE_LENGTH)) {
    throw new Error('文档存在超长单行，已停止原型渲染以保持响应。');
  }
  return text;
}

export type Reference =
  | { kind: 'file'; path: string; fragment?: string }
  | { kind: 'web'; href: string };

export function resolveReference(basePath: string, href: string): Reference {
  if (href.length > 8192) throw new Error('链接长度超过原型上限。');
  const url = new URL(href, pathToFileURL(basePath));
  if (url.protocol === 'http:' || url.protocol === 'https:') {
    return { kind: 'web', href: url.href };
  }
  if (url.protocol !== 'file:') throw new Error('不支持该链接协议。');
  const fragment = url.href.includes('#') ? decodeURIComponent(url.hash.slice(1)) : undefined;
  url.hash = '';
  url.search = '';
  return { kind: 'file', path: fileURLToPath(url), fragment };
}

function imageMime(bytes: Buffer): string | undefined {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  const start = bytes.subarray(0, 6).toString('ascii');
  if (start === 'GIF87a' || start === 'GIF89a') return 'image/gif';
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (bytes.length >= 2 && bytes[0] === 66 && bytes[1] === 77) return 'image/bmp';
  return undefined;
}

export function resolveImageReference(basePath: string, href: string): string {
  const reference = resolveReference(basePath, href);
  if (reference.kind !== 'file') throw new Error('原型仅加载本地图片。');
  const share = (filePath: string) => {
    const url = pathToFileURL(filePath);
    return url.hostname ? (url.hostname + '/' + url.pathname.split('/')[1]).toLowerCase() : undefined;
  };
  const targetShare = share(reference.path);
  if (targetShare && targetShare !== share(basePath)) {
    throw new Error('不自动读取其他网络共享的图片；请将资源放在文档所在共享中。');
  }
  return reference.path;
}

export interface LocalImage {
  data: string;
  bytes: number;
  pixels: number;
}

export async function loadLocalImage(basePath: string, href: string, signal?: AbortSignal): Promise<LocalImage> {
  checkCancelled(signal);
  const filePath = resolveImageReference(basePath, href);
  const resolved = await realpath(filePath);
  checkCancelled(signal);
  resolveImageReference(basePath, pathToFileURL(resolved).href);
  const bytes = await readBounded(resolved, MAX_IMAGE_BYTES, signal);
  const mime = imageMime(bytes);
  if (!mime) throw new Error('原型支持 PNG、JPEG、GIF、WebP 和 BMP 本地图片。');
  const { width, height } = imageSize(bytes);
  const pixels = width * height;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1
    || width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION || pixels > MAX_IMAGE_PIXELS) {
    throw new Error('图片尺寸或像素数量超过原型上限。');
  }
  return { data: 'data:' + mime + ';base64,' + bytes.toString('base64'), bytes: bytes.length, pixels };
}
