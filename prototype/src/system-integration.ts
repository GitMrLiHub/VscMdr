import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import path from 'node:path';

export async function registerDefaultApplication(launcher: string | undefined, dataDirectory: string): Promise<void> {
  if (process.platform !== 'win32') throw new Error('默认打开方式登记仅支持 Windows。');
  if (!launcher || !path.isAbsolute(launcher) || path.basename(launcher).toLowerCase() !== 'vscmdr.exe'
    || !path.isAbsolute(dataDirectory)) throw new Error('找不到 VscMdR 启动器，请从完整解压的发行目录重新启动。');
  const info = await stat(launcher).catch(() => undefined);
  if (!info?.isFile()) throw new Error('VscMdR 启动器不可访问或已移动，请从完整的发行目录重新启动。');
  await new Promise<void>((resolve, reject) => {
    execFile(launcher, ['--quiet', '--data-dir', dataDirectory, '--set-default'],
      { windowsHide: true, timeout: 15_000, maxBuffer: 256 * 1024, encoding: 'utf8' }, (error, _stdout, stderr) => {
        if (error) reject(new Error(stderr.trim() || '无法登记默认打开方式：' + error.message));
        else resolve();
      });
  });
}
