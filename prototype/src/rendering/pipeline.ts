import { parentPort, workerData } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import MarkdownIt from 'markdown-it';
import hljs from 'highlight.js/lib/common';
import taskLists from 'markdown-it-task-lists';
import sanitize from 'sanitize-html';
import type { Heading, RenderOutput } from '../protocol';
import { MAX_HEADINGS, MAX_HTML_LENGTH, MAX_LARGE_HTML_LENGTH, MAX_FRAGMENT_BYTES, MAX_IMAGE_REFERENCES, MAX_RENDER_TOKENS } from '../limits';

if (!parentPort) throw new Error('Render worker must run in a worker thread.');
try {
  const input = workerData as { markdown: string; large?: boolean };
  const md = new MarkdownIt({ html: true, linkify: true, breaks: false, typographer: false }).use(taskLists, { enabled: false, label: false });
  const escape = md.utils.escapeHtml;
  const output: RenderOutput = { html: '', headings: [], links: [], images: [], codeBlocks: [], fragments: [], blocks: [] };
  const usedIds = new Set<string>();
  const nextSuffix = new Map<string, number>();
  const tokens = md.parse(input.markdown, {});
  if (tokens.filter(token => token.type === 'heading_open').length > MAX_HEADINGS) throw new Error('标题数量超过上限。');
  let tokenCount = 0;
  const pending = [...tokens];
  while (pending.length) {
    const token = pending.pop()!;
    if (++tokenCount > MAX_RENDER_TOKENS) throw new Error('文档结构节点数量超过上限。');
    if (token.children) {
      if (tokenCount + pending.length + token.children.length > MAX_RENDER_TOKENS) throw new Error('文档结构节点数量超过上限。');
      for (const child of token.children) pending.push(child);
    }
  }
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.type !== 'heading_open') continue;
    const text = (tokens[index + 1]?.children ?? []).map(child =>
      ['text', 'code_inline', 'image'].includes(child.type) ? child.content
        : ['softbreak', 'hardbreak'].includes(child.type) ? ' ' : '').join('');
    const base = text.trim().toLowerCase().replace(/[^\p{L}\p{N}_\-\s]/gu, '').replace(/\s+/g, '-') || 'section';
    let id = base;
    let suffix = nextSuffix.get(base) ?? 1;
    while (usedIds.has(id)) id = base + '-' + suffix++;
    nextSuffix.set(base, suffix);
    usedIds.add(id);
    token.attrSet('id', 'vscmdr-heading-' + id); token.attrSet('data-reader-heading', '');
    output.headings.push({ id, text, level: Number(token.tag.slice(1)), line: token.map?.[0] ?? 0 } satisfies Heading);
    if (output.headings.length > MAX_HEADINGS) throw new Error('标题数量超过上限。');
  }
  const image = (href: string, alt: string) => {
    const id = output.images.length;
    if (id >= MAX_IMAGE_REFERENCES) return '<span class="resource-error">图片数量超过上限</span>';
    output.images.push({ id, href });
    return '<img data-resource-id="' + id + '" alt="' + escape(alt) + '" loading="lazy">';
  };
  const link = (href: string) => '<a href="#" data-link-id="' + (output.links.push(href) - 1) + '">';
  md.renderer.rules.image = (items, index) => image(items[index].attrGet('src') ?? '', items[index].content);
  md.renderer.rules.link_open = (items, index) => link(items[index].attrGet('href') ?? '');
  const safeHtml = (raw: string) => {
    if (/<\/?(?:script|iframe|svg|math|style|object|embed|h[1-6])(?:\s|>)/i.test(raw)) return escape(raw);
    if (/^<\/?(?:kbd|sub|sup|mark|strong|b|i|em|del|br)\s*\/?>$/i.test(raw)) return raw;
    return sanitize(raw, {
      allowedTags: ['br', 'hr', 'kbd', 'sub', 'sup', 'mark', 'details', 'summary', 'p', 'span', 'div', 'strong', 'b', 'i', 'em', 'del', 'blockquote', 'ul', 'ol', 'li', 'pre', 'code', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'a', 'img', 'input'],
      allowedAttributes: { a: ['href', 'data-link-id', 'title'], img: ['data-resource-id', 'alt', 'loading'], span: ['role', 'aria-disabled', 'aria-checked', 'class'], th: ['colspan', 'rowspan'], td: ['colspan', 'rowspan'], details: ['open'] },
      allowedSchemes: ['http', 'https', 'file'], allowProtocolRelative: false,
      transformTags: {
        a: (_tag, attributes): sanitize.Tag => {
          const href = attributes.href ?? '';
          const valid = !/^[a-z][a-z0-9+.-]*:/i.test(href) || /^(?:https?|file):/i.test(href);
          return valid ? { tagName: 'a', attribs: { href: '#', 'data-link-id': String(output.links.push(href) - 1) } } : { tagName: 'span', attribs: {} };
        },
        img: (_tag, attributes): sanitize.Tag => {
          const id = output.images.length;
          if (id >= MAX_IMAGE_REFERENCES) return { tagName: 'span', attribs: {} };
          output.images.push({ id, href: attributes.src ?? '' });
          return { tagName: 'img', attribs: { 'data-resource-id': String(id), alt: attributes.alt ?? '', loading: 'lazy' } };
        },
        span: () => ({ tagName: 'span', attribs: {} }),
        input: (_tag, attrs): sanitize.Tag => ({ tagName: 'span', attribs: attrs.type === 'checkbox' ? { class: 'task-check', role: 'checkbox', 'aria-disabled': 'true', 'aria-checked': 'checked' in attrs ? 'true' : 'false' } : {} })
      }
    });
  };
  md.renderer.rules.html_block = (items, index) => safeHtml(items[index].content);
  md.renderer.rules.html_inline = (items, index) => {
    const raw = items[index].content;
    if (/^<\/a\s*>$/i.test(raw)) return '</a>';
    const html = safeHtml(raw);
    // Inline tokens arrive one tag at a time. Preserve only our generated safe
    // opening anchor so the following Markdown text remains inside the link.
    return /^<a(?:\s|>)/i.test(raw) && /^<a href="#" data-link-id="\d+"><\/a>$/.test(html) ? html.slice(0, -4) : html;
  };
  const codeBlock = (content: string, language = '') => {
    const id = output.codeBlocks.push(content) - 1;
    let code = escape(content);
    if (!input.large && language && content.length <= 32_768 && hljs.getLanguage(language)) {
      try { code = hljs.highlight(content, { language, ignoreIllegals: true }).value; } catch { /* Escaped fallback. */ }
    }
    return '<div class="code-block"><button type="button" data-copy-id="' + id
      + '">复制代码</button><pre><code class="hljs">' + code + '</code></pre></div>\n';
  };
  md.renderer.rules.fence = (items, index) => codeBlock(items[index].content, items[index].info.trim().split(/\s+/)[0]);
  md.renderer.rules.code_block = (items, index) => codeBlock(items[index].content);
  let start = 0, depth = 0, bytes = 0;
  const blockIds = new Map<string, number>();
  for (let i = 0; i < tokens.length; i++) {
    depth += tokens[i].nesting;
    if (depth !== 0) continue;
    const part = tokens.slice(start, i + 1);
    const line = part[0].map?.[0] ?? 0;
    const text = part.flatMap(t => t.children?.filter(c => ['text', 'code_inline'].includes(c.type)).map(c => c.content) ?? (t.content ? [t.content] : [])).join(' ').trim().slice(0, 256);
    const hash = createHash('sha1').update(text).digest('hex').slice(0, 16);
    const occurrence = blockIds.get(hash) ?? 0; blockIds.set(hash, occurrence + 1);
    const id = hash + '-' + occurrence;
    const html = '<section data-reader-block="' + id + '" data-source-line="' + line + '" id="vscmdr-block-' + id + '">' + md.renderer.render(part, md.options, {}) + '</section>';
    const fragmentBytes = Buffer.byteLength(html);
    if (fragmentBytes > MAX_FRAGMENT_BYTES) throw new Error('单个正文块超过 2 MiB，请将连续段落或代码块分为较小章节。');
    bytes += fragmentBytes;
    if (bytes > (input.large ? MAX_LARGE_HTML_LENGTH : MAX_HTML_LENGTH)) throw new Error('渲染结果超过上限。');
    output.fragments!.push(html); output.blocks!.push({ id, line, text, ordinal: output.blocks!.length });
    start = i + 1;
  }
  // Large documents cross the Worker and Webview boundaries as fragments only.
  output.html = bytes < 256 * 1024 ? output.fragments!.join('\n') : '';
  parentPort.postMessage({ ok: true, value: output });
} catch (error) {
  parentPort.postMessage({ ok: false, error: error instanceof Error ? error.message : '渲染失败。' });
}
