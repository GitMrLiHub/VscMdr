import { open, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { imageSize } from 'image-size';
import { createHash } from 'node:crypto';
import iconv from 'iconv-lite';
import { MAX_DOCUMENT_BYTES, SOFT_DOCUMENT_BYTES, MAX_IMAGE_BYTES, MAX_IMAGE_DIMENSION, MAX_IMAGE_PIXELS, MAX_LINE_LENGTH } from './limits';
import type { TextEncoding } from './models';

const supported = new Set(['.md', '.markdown', '.mkd']);
export function assertLocalPath(filePath: string): void {
  if (!path.isAbsolute(filePath) || /^[\\/]{2}/.test(filePath) || filePath.includes('\0')) throw new Error('仅支持本地磁盘文件，网络共享和设备路径暂不支持。');
}
export async function fileSignature(filePath: string, signal?: AbortSignal): Promise<string> {
  checkCancelled(signal);
  assertLocalPath(filePath);
  const info = await stat(filePath);
  return info.size + ':' + info.mtimeMs + ':' + info.ino;
}

function checkCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error('已取消读取。');
}

export async function canonicalMarkdown(filePath: string): Promise<string> {
  assertLocalPath(filePath);
  const resolved = await realpath(filePath); assertLocalPath(resolved);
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
  assertLocalPath(filePath);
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

export async function readMarkdownDetailed(filePath: string, signal?: AbortSignal, encoding: TextEncoding = 'utf-8', allowLarge = false): Promise<{ text: string; encoding: TextEncoding; fingerprint: string; bytes: number }> {
  checkCancelled(signal); assertLocalPath(filePath);
  const info = await stat(filePath);
  if (info.size > MAX_DOCUMENT_BYTES) throw new Error('文件超过当前原型的读取上限。');
  if (info.size > SOFT_DOCUMENT_BYTES && !allowLarge) throw new Error('INPUT_LIMIT：文档超过 20 MiB，请选择“受控继续”或取消。');
  const bytes = await readBounded(filePath, MAX_DOCUMENT_BYTES, signal);
  if (bytes.length > SOFT_DOCUMENT_BYTES && !allowLarge) throw new Error('INPUT_LIMIT：文档超过 20 MiB，请选择“受控继续”或取消。');
  let text: string;
  try {
    try { text = new TextDecoder(encoding, { fatal: true }).decode(bytes); }
    catch (error) {
      if (!(error instanceof RangeError)) throw error;
      text = iconv.decode(bytes, encoding);
      if (!iconv.encode(text, encoding).equals(bytes)) throw new Error('编码包含无效字节。');
    }
  } catch {
    throw new Error('DECODE_FAILED：无法按 ' + encoding.toUpperCase() + ' 解码，请选择 UTF-8、GBK 或 GB18030。');
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (text.includes('\0')) throw new Error('文件包含二进制内容，无法作为 Markdown 阅读。');
  if (text.length > 32_000_000) throw new Error('解码后文字超过字符上限。');
  const lineLimit = allowLarge ? 1024 * 1024 : MAX_LINE_LENGTH;
  let lineBytes = 0;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code === 10 || code === 13) { lineBytes = 0; continue; }
    lineBytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code >= 0xd800 && code <= 0xdbff && index + 1 < text.length && text.charCodeAt(index + 1) >= 0xdc00 && text.charCodeAt(index + 1) <= 0xdfff ? (index++, 4) : 3;
    if (lineBytes > lineLimit) throw new Error('INPUT_LIMIT：文档存在超长单行，请选择“受控继续”或取消。');
  }
  return { text, encoding, fingerprint: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
}
export async function readMarkdown(filePath: string, signal?: AbortSignal): Promise<string> { return (await readMarkdownDetailed(filePath, signal)).text; }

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
  const target = fileURLToPath(url); assertLocalPath(target);
  return { kind: 'file', path: target, fragment };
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
  if (reference.kind !== 'file') throw new Error('仅加载本地图片。');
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
  assertLocalPath(filePath);
  const resolved = await realpath(filePath); assertLocalPath(resolved);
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
  const frames = imageFrames(bytes, mime, width, height);
  if (frames > 60 || pixels * 4 * frames > 64 * 1024 * 1024) throw new Error('动画帧数或估计解码量超过预算。');
  return { data: 'data:' + mime + ';base64,' + bytes.toString('base64'), bytes: bytes.length, pixels: pixels * frames };
}

function imageFrames(bytes: Buffer, mime: string, width: number, height: number): number {
  const frameBounds = (left: number, top: number, frameWidth: number, frameHeight: number) => {
    if (!frameWidth || !frameHeight || left + frameWidth > width || top + frameHeight > height) throw new Error('动画帧尺寸超出图片画布。');
  };
  if (mime === 'image/gif') {
    if (bytes.length < 13) throw new Error('GIF 文件头不完整。');
    let pos = 13 + (bytes[10] & 128 ? 3 * (1 << ((bytes[10] & 7) + 1)) : 0), frames = 0;
    const skip = () => { while (pos < bytes.length) { const size = bytes[pos++]; if (!size) return; pos += size; } throw new Error('GIF 数据不完整。'); };
    while (pos < bytes.length) {
      const type = bytes[pos++];
      if (type === 0x3b) return Math.max(1, frames);
      if (type === 0x21) { pos++; skip(); }
      else if (type === 0x2c) {
        if (pos + 9 > bytes.length) throw new Error('GIF 图像数据不完整。');
        frameBounds(bytes.readUInt16LE(pos), bytes.readUInt16LE(pos + 2), bytes.readUInt16LE(pos + 4), bytes.readUInt16LE(pos + 6));
        const flags = bytes[pos + 8]; pos += 9 + (flags & 128 ? 3 * (1 << ((flags & 7) + 1)) : 0);
        pos++; skip(); if (++frames > 60) return frames;
      } else throw new Error('GIF 数据无效。');
    }
    throw new Error('GIF 数据不完整。');
  }
  if (mime === 'image/webp') {
    let frames = 0;
    for (let pos = 12; pos + 8 <= bytes.length;) {
      const size = bytes.readUInt32LE(pos + 4);
      if (pos + 8 + size > bytes.length) throw new Error('WebP 数据不完整。');
      if (bytes.toString('ascii', pos, pos + 4) === 'ANMF') {
        if (size < 16) throw new Error('WebP 动画帧头不完整。');
        frameBounds(bytes.readUIntLE(pos + 8, 3) * 2, bytes.readUIntLE(pos + 11, 3) * 2,
          bytes.readUIntLE(pos + 14, 3) + 1, bytes.readUIntLE(pos + 17, 3) + 1);
        frames++;
      }
      pos += 8 + size + (size & 1);
    }
    return Math.max(1, frames);
  }
  if (mime === 'image/png') {
    let declared: number | undefined, frames = 0;
    for (let pos = 8; pos + 12 <= bytes.length;) {
      const size = bytes.readUInt32BE(pos);
      if (pos + size + 12 > bytes.length) throw new Error('PNG 数据不完整。');
      const type = bytes.toString('ascii', pos + 4, pos + 8);
      if (type === 'acTL') {
        if (declared !== undefined || size !== 8 || bytes.readUInt32BE(pos + 8) < 1) throw new Error('APNG 动画帧数无效。');
        declared = bytes.readUInt32BE(pos + 8);
      } else if (type === 'fcTL') {
        if (declared === undefined || size !== 26) throw new Error('APNG 动画帧头无效。');
        frameBounds(bytes.readUInt32BE(pos + 20), bytes.readUInt32BE(pos + 24), bytes.readUInt32BE(pos + 12), bytes.readUInt32BE(pos + 16));
        frames++;
      }
      pos += size + 12;
    }
    if (declared !== undefined) {
      if (frames !== declared) throw new Error('APNG 动画帧数与声明不一致。');
      return frames;
    }
  }
  return 1;
}
