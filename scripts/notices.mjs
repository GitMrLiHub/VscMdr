import { readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.resolve(process.argv[2]);
const lock = JSON.parse(await readFile(path.join(root, 'prototype/package-lock.json'), 'utf8'));
let text = 'VscMdR ' + lock.version + ' third-party components\n\nVS Code is used from an existing installation and is not redistributed.\nThe launcher uses Windows system libraries and statically linked MSVC runtime code.\nNo .NET or SQLite libraries are redistributed.\n';
for (const [name, entry] of Object.entries(lock.packages)) {
  if (!name || entry.dev) continue;
  const folder = path.join(root, 'prototype', name);
  const meta = JSON.parse(await readFile(path.join(folder, 'package.json'), 'utf8'));
  const names = (await readdir(folder)).filter(name => /^(licen[cs]e|copying|notice|third.?party)/i.test(name));
  const parts = [];
  for (const file of names) { try { parts.push(file + '\n' + await readFile(path.join(folder,file),'utf8')); } catch {} }
  if (!parts.length) throw new Error('Missing license: ' + meta.name);
  text += '\n' + '='.repeat(72) + '\n' + meta.name + ' ' + meta.version + '\nLicense: ' + (meta.license ?? 'see below') + '\n' + parts.join('\n') + '\n';
}
const language = JSON.parse(await readFile(path.join(root, 'scripts/language-pack.lock.json'), 'utf8'));
text += '\n' + '='.repeat(72) + '\n' + language.id + ' ' + language.version + '\nSource: ' + language.url + '\nArchive SHA-256: ' + language.sha256 + '\n';
for (const name of ['LICENSE.md', 'ThirdPartyNotices.txt']) text += '\n' + name + '\n' + await readFile(path.join(output, 'extensions', language.directory, name), 'utf8');
await writeFile(path.join(output, 'THIRD-PARTY-NOTICES.txt'), text, 'utf8');
console.log('Collected bundled extension dependency notices.');
