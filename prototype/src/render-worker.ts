import { parentPort, workerData } from 'node:worker_threads';
import MarkdownIt from 'markdown-it';
import hljs from 'highlight.js/lib/common';
import type { Heading, RenderOutput } from './protocol';
import { MAX_HEADINGS, MAX_HTML_LENGTH, MAX_IMAGE_REFERENCES, MAX_RENDER_TOKENS } from './limits';

if (!parentPort) throw new Error('Render worker must run in a worker thread.');

try {
  const input = workerData as { markdown: string };
  const md = new MarkdownIt({ html: false, linkify: true, breaks: false, typographer: false });
  const escape = md.utils.escapeHtml;
  const output: RenderOutput = { html: '', headings: [], links: [], images: [], codeBlocks: [] };
  const usedIds = new Set<string>();
  const tokens = md.parse(input.markdown, {});
  if (tokens.length > MAX_RENDER_TOKENS) throw new Error('文档结构节点数量超过原型上限。');
  let tokenCount = 0;
  const pending = [...tokens];
  while (pending.length) {
    const token = pending.pop()!;
    if (++tokenCount > MAX_RENDER_TOKENS) throw new Error('文档结构节点数量超过原型上限。');
    if (token.children) {
      if (tokenCount + pending.length + token.children.length > MAX_RENDER_TOKENS) {
        throw new Error('文档结构节点数量超过原型上限。');
      }
      for (const child of token.children) pending.push(child);
    }
  }

  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.type !== 'heading_open') continue;
    const inline = tokens[index + 1];
    const text = (inline?.children ?? []).map(child => {
      if (child.type === 'text' || child.type === 'code_inline') return child.content;
      if (child.type === 'image') return child.content;
      if (child.type === 'softbreak' || child.type === 'hardbreak') return ' ';
      return '';
    }).join('');
    const base = text.trim().toLowerCase().replace(/[^\p{L}\p{N}_\-\s]/gu, '').replace(/\s+/g, '-') || 'section';
    let id = base;
    for (let suffix = 1; usedIds.has(id); suffix++) id = base + '-' + suffix;
    usedIds.add(id);
    token.attrSet('id', 'vscmdr-heading-' + id);
    token.attrSet('data-reader-heading', '');
    output.headings.push({ id, text, level: Number(token.tag.slice(1)), line: token.map?.[0] ?? 0 } satisfies Heading);
    if (output.headings.length > MAX_HEADINGS) throw new Error('标题数量超过当前原型上限。');
  }

  md.renderer.rules.image = (items, index) => {
    const token = items[index];
    const id = output.images.length;
    if (id >= MAX_IMAGE_REFERENCES) return '<span class="resource-error">图片数量超过原型上限</span>';
    output.images.push({ id, href: token.attrGet('src') ?? '' });
    return '<img data-resource-id="' + id + '" alt="' + escape(token.content) + '" loading="lazy">';
  };
  md.renderer.rules.link_open = (items, index) => {
    const id = output.links.push(items[index].attrGet('href') ?? '') - 1;
    return '<a href="#" data-link-id="' + id + '">';
  };
  const codeBlock = (content: string, language = '') => {
    const id = output.codeBlocks.push(content) - 1;
    let code = escape(content);
    if (language && content.length <= 32_768 && hljs.getLanguage(language)) {
      try { code = hljs.highlight(content, { language, ignoreIllegals: true }).value; }
      catch { /* Keep the escaped code if a language highlighter fails. */ }
    }
    return '<div class="code-block"><button type="button" data-copy-id="' + id
      + '">复制代码</button><pre><code class="hljs">' + code + '</code></pre></div>\n';
  };
  md.renderer.rules.fence = (items, index) => codeBlock(items[index].content, items[index].info.trim().split(/\s+/)[0]);
  md.renderer.rules.code_block = (items, index) => codeBlock(items[index].content);
  output.html = md.renderer.render(tokens, md.options, {});
  if (output.html.length > MAX_HTML_LENGTH) throw new Error('渲染结果超过当前原型上限。');
  parentPort.postMessage({ ok: true, value: output });
} catch (error) {
  parentPort.postMessage({ ok: false, error: error instanceof Error ? error.message : '渲染失败。' });
}
