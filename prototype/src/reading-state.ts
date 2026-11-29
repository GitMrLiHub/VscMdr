import path from 'node:path';
import type { Memento } from 'vscode';
import { defaults, validPosition, validatePreferences, type Preferences, type ReadingPosition, type StateSnapshot, type TextEncoding, type RecentItem } from './models';

interface ReadingData extends StateSnapshot {
  version: 2; positions: Record<string, ReadingPosition>; encodings: Record<string, TextEncoding>;
  touched: Record<string, number>; sequence: number;
}
const KEY = 'readingState.v2';
const MAX_STATE_BYTES = 2 * 1024 * 1024;
const validPath = (value: unknown): value is string => typeof value === 'string' && value.length <= 32768 && path.isAbsolute(value) && !value.includes('\0');
const encoding = (value: unknown): value is TextEncoding => value === 'utf-8' || value === 'gbk' || value === 'gb18030';
const dictionary = <T>(): Record<string, T> => Object.create(null) as Record<string, T>;

export class ReadingState {
  private data: ReadingData = { version: 2, preferences: { ...defaults }, preferencesRevision: 1, codeWrapRevision: 1, recent: [], closed: [],
    positions: dictionary(), encodings: dictionary(), touched: dictionary(), sequence: 0 };
  private writeQueue = Promise.resolve();
  private dirty = false;
  private failure?: Error;
  constructor(private readonly storage: Memento, private readonly onError: (error: Error) => void = () => {}) {}
  async load(): Promise<void> {
    try {
      const current = this.storage.get<unknown>(KEY);
      const raw = current === undefined ? this.storage.get<unknown>('readingState.v1') : current;
      if (raw === undefined) { this.dirty = true; }
      else {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Buffer.byteLength(JSON.stringify(raw)) > MAX_STATE_BYTES) throw new Error('阅读状态格式无效。');
        const d = raw as ReadingData;
        if ((d as { version: unknown }).version !== (current === undefined ? 1 : 2) || !Array.isArray(d.recent) || d.recent.length > 100 || !Array.isArray(d.closed) || d.closed.length > 20
          || !Number.isSafeInteger(d.sequence) || d.sequence < 0 || !Number.isSafeInteger(d.preferencesRevision) || d.preferencesRevision < 1) throw new Error('阅读状态版本或字段无效。');
        const entries = (items: RecentItem[], closed: boolean) => items.map(item => {
          if (!item || !validPath(item.path) || (closed && (!Number.isSafeInteger(item.recordId) || Number(item.recordId) < 1))
            || (item.position !== undefined && !validPosition(item.position))) throw new Error('阅读记录无效。');
          return { path: item.path, ...(closed ? { recordId: item.recordId } : {}), ...(item.position ? { position: item.position } : {}) };
        });
        const positions = dictionary<ReadingPosition>(), encodings = dictionary<TextEncoding>(), touched = dictionary<number>();
        for (const obj of [d.positions, d.encodings, d.touched]) if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('阅读位置格式无效。');
        const keys = new Set([...Object.keys(d.positions), ...Object.keys(d.encodings)]);
        if (keys.size > 500) throw new Error('阅读位置数量超过上限。');
        for (const file of keys) {
          if (!validPath(file) || (d.positions[file] !== undefined && !validPosition(d.positions[file]))
            || (d.encodings[file] !== undefined && !encoding(d.encodings[file]))) throw new Error('阅读位置或编码无效。');
          if (d.positions[file]) positions[file] = d.positions[file];
          if (d.encodings[file]) encodings[file] = d.encodings[file];
          touched[file] = Number.isFinite(d.touched[file]) ? d.touched[file] : 0;
        }
        const closed = entries(d.closed, true);
        if (closed.some(item => Number(item.recordId) > d.sequence) || new Set(closed.map(item => item.recordId)).size !== closed.length) throw new Error('关闭记录编号无效。');
        if (current === undefined && d.preferences && 'codeWrap' in d.preferences) throw new Error('旧阅读偏好字段无效。');
        if (current !== undefined && (!Number.isSafeInteger(d.codeWrapRevision) || d.codeWrapRevision < 1)) throw new Error('换行设置版本无效。');
        this.data = { version: 2, preferences: { ...defaults, ...validatePreferences(d.preferences) }, preferencesRevision: d.preferencesRevision,
          codeWrapRevision: current === undefined ? 1 : d.codeWrapRevision,
          recent: entries(d.recent, false), closed, sequence: d.sequence, positions, encodings, touched };
        this.dirty = current === undefined;
      }
    } catch {
      this.failure = new Error('阅读状态无法读取，原状态已保留并暂停写入。可先继续阅读，或从备份恢复专用配置。');
      this.onError(this.failure);
    }
    if (!this.failure && this.dirty) await this.flush().catch(error => this.onError(error));
  }
  snapshot(): StateSnapshot { return structuredClone({ preferences: this.data.preferences, preferencesRevision: this.data.preferencesRevision, codeWrapRevision: this.data.codeWrapRevision, recent: this.data.recent, closed: this.data.closed }); }
  position(file: string): ReadingPosition | undefined { return this.data.positions[file] && structuredClone(this.data.positions[file]); }
  encoding(file: string): TextEncoding | undefined { return this.data.encodings[file]; }
  private touch(file: string): void { if (!validPath(file)) throw new Error('阅读记录需要真实路径。'); this.data.touched[file] = Date.now(); this.dirty = true; }
  private schedule(): void { this.dirty = true; void this.flush().catch(error => this.onError(error)); }
  setEncoding(file: string, value: TextEncoding): void { if (!encoding(value)) throw new Error('编码无效。'); this.touch(file); this.data.encodings[file] = value; this.schedule(); }
  savePosition(file: string, position: ReadingPosition): void { if (validPosition(position)) { this.touch(file); this.data.positions[file] = structuredClone(position); } }
  read(file: string): void { this.touch(file); this.data.recent = [{ path: file }, ...this.data.recent.filter(item => item.path !== file)].slice(0, 100); this.schedule(); }
  close(file: string, position?: ReadingPosition): void {
    this.touch(file); this.data.closed = [{ recordId: ++this.data.sequence, path: file, ...(position ? { position } : {}) }, ...this.data.closed].slice(0, 20); this.schedule();
  }
  removeClosed(id: number): void { this.data.closed = this.data.closed.filter(item => item.recordId !== id); this.schedule(); }
  clearRecent(): void { this.data.recent = []; this.schedule(); }
  removeRecent(file: string): void { this.data.recent = this.data.recent.filter(item => item.path !== file); this.schedule(); }
  patch(patch: Partial<Preferences>): void {
    const valid = validatePreferences(patch);
    if (valid.codeWrap !== undefined && valid.codeWrap !== this.data.preferences.codeWrap) this.data.codeWrapRevision++;
    this.data.preferences = { ...this.data.preferences, ...valid }; this.data.preferencesRevision++; this.schedule();
  }
  flush(): Promise<void> {
    if (this.failure) return Promise.reject(this.failure);
    this.writeQueue = this.writeQueue.catch(() => undefined).then(async () => {
      if (!this.dirty) return;
      const files = Object.keys(this.data.touched).sort((a, b) => this.data.touched[a] - this.data.touched[b]);
      const removeOldestPosition = () => {
        const file = files.shift(); if (!file) return;
        delete this.data.positions[file]; delete this.data.encodings[file]; delete this.data.touched[file];
      };
      const tooLarge = () => Buffer.byteLength(JSON.stringify(this.data)) > MAX_STATE_BYTES;
      while (files.length > 500) removeOldestPosition();
      while (files.length > 1 && tooLarge()) removeOldestPosition();
      while (this.data.recent.length > 1 && tooLarge()) this.data.recent.pop();
      while (this.data.closed.length && tooLarge()) this.data.closed.pop();
      if (tooLarge() && files.length) removeOldestPosition();
      if (tooLarge()) throw new Error('阅读记录超过存储上限。');
      const snapshot = structuredClone(this.data); this.dirty = false;
      try { await this.storage.update(KEY, snapshot); }
      catch (error) { this.dirty = true; throw error; }
    });
    return this.writeQueue;
  }
}
