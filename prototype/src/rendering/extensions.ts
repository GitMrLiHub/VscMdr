import type MarkdownIt from 'markdown-it';
import type Token from 'markdown-it/lib/token.mjs' with { 'resolution-mode': 'import' };
import footnote from 'markdown-it-footnote';
import type { RenderOutput, AnchorTarget, TableExport } from '../protocol';
import { MAX_RENDER_TOKENS } from '../limits';

export interface RenderEnv { definitionLines: Map<string, number>; }
const alertLabels: Record<string, string> = { NOTE: '说明', TIP: '提示', IMPORTANT: '重要', WARNING: '警告', CAUTION: '注意' };
export function registerExtensions(md: MarkdownIt): void {
  md.use(footnote);
  md.core.ruler.before('inline', 'reader_block_budget', state => {
    if (state.tokens.length > MAX_RENDER_TOKENS) throw new Error('文档结构节点数量超过上限。');
    if (state.tokens.filter(t => t.type === 'footnote_reference_open').length > 1000) throw new Error('脚注定义超过 1,000 个上限。');
  });
  md.core.ruler.before('footnote_tail', 'reader_budget', state => {
    const env = state.env as RenderEnv;
    let definitions = 0, refs = 0, count = 0, label: string | undefined;
    const visit = (tokens: Token[]) => {
      for (const token of tokens) {
        if (++count > MAX_RENDER_TOKENS) throw new Error('文档结构节点数量超过上限。');
        if (token.type === 'footnote_reference_open') {
          if (++definitions > 1000) throw new Error('脚注定义超过 1,000 个上限。');
          label = token.meta.label; env.definitionLines.delete(label!);
        } else if (token.type === 'footnote_reference_close') label = undefined;
        else if (label !== undefined && token.map && !env.definitionLines.has(label)) env.definitionLines.set(label, token.map[0]);
        if (token.type === 'footnote_ref' && ++refs > 5000) throw new Error('脚注引用超过 5,000 个上限。');
        if (token.children) visit(token.children);
      }
    };
    visit(state.tokens);
  });
}

export function adaptExtensions(md: MarkdownIt, tokens: Token[], output: RenderOutput, env: RenderEnv): void {
  const allocated = new Set(output.anchors.map(a => a.id));
  const addAnchor = (base: string, kind: AnchorTarget['kind'], sourceLine?: number): AnchorTarget => {
    let id = base, suffix = 1;
    while (allocated.has(id)) id = base + '-' + suffix++;
    allocated.add(id);
    const anchor: AnchorTarget = { index: output.anchors.length, id, domId: 'vscmdr-anchor-' + output.anchors.length, kind, sourceLine };
    output.anchors.push(anchor); return anchor;
  };
  const notes = new Map<number, AnchorTarget>(), references = new Map<string, AnchorTarget>();
  let scope = false, quoteDepth = 0, totalTableBytes = 0;
  const walk = (items: Token[], callback: (token: Token) => void) => { for (const token of items) { callback(token); if (token.children) walk(token.children, callback); } };
  // Allocate every destination before any fragment is rendered.
  for (const token of tokens) {
    if (token.type === 'footnote_block_open') scope = true;
    if (scope) token.meta = { ...token.meta, readerFootnote: true };
    if (token.type === 'footnote_open') {
      if (notes.size >= 1000) throw new Error('脚注超过 1,000 个上限。');
      notes.set(token.meta.id, addAnchor('vscmdr-fn-' + (token.meta.id + 1), 'footnote', env.definitionLines.get(token.meta.label)));
    }
    walk(token.children ?? [], child => {
      if (child.type === 'footnote_ref') {
        const key = child.meta.id + ':' + child.meta.subId;
        references.set(key, addAnchor('vscmdr-fnref-' + (child.meta.id + 1) + '-' + child.meta.subId, 'footnoteRef', token.map?.[0]));
      }
    });
  }
  const anchorLink = (target: AnchorTarget, text: string, attributes = '') => '<a href="#" data-anchor-index="' + target.index + '" ' + attributes + '>' + text + '</a>';
  md.renderer.rules.footnote_ref = (items, index) => {
    const meta = items[index].meta, target = notes.get(meta.id)!, ref = references.get(meta.id + ':' + meta.subId)!;
    return '<sup class="footnote-ref" id="' + ref.domId + '" data-reader-anchor="' + ref.index + '">'
      + anchorLink(target, '[' + (meta.id + 1) + ']', 'data-reader-control="true" aria-label="查看脚注 ' + (meta.id + 1) + '"') + '</sup>';
  };
  md.renderer.rules.footnote_open = (items, index) => { const anchor = notes.get(items[index].meta.id)!;
    return '<li class="footnote-item" id="' + anchor.domId + '" data-reader-anchor="' + anchor.index + '">'; };
  md.renderer.rules.footnote_anchor = (items, index) => { const meta = items[index].meta, ref = references.get(meta.id + ':' + meta.subId);
    return ref ? anchorLink(ref, '↩', 'class="footnote-backref" data-reader-control="true" aria-label="返回脚注引用 ' + (meta.subId + 1) + '"') : ''; };
  const originalQuote = md.renderer.rules.blockquote_open;
  md.renderer.rules.blockquote_open = (items, index, options, renderEnv, self) => {
    const kind = items[index].meta?.readerAlert;
    return kind ? '<blockquote class="reader-alert alert-' + kind.toLowerCase() + '"><p class="alert-title" data-reader-control="true">'
      + alertLabels[kind] + '</p>\n' : originalQuote ? originalQuote(items, index, options, renderEnv, self) : self.renderToken(items, index, options);
  };
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === 'blockquote_open') {
      const inline = tokens[i + 2];
      if (!quoteDepth && tokens[i + 1]?.type === 'paragraph_open' && inline?.type === 'inline') {
        const match = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\n|$)/.exec(inline.content);
        const children = inline.children;
        if (match && children?.[0]?.type === 'text' && children[0].content === match[0].trim()) {
          token.meta = { ...token.meta, readerAlert: match[1] };
          children.splice(0, children[1]?.type === 'softbreak' ? 2 : 1);
          inline.content = inline.content.slice(match[0].length);
        }
      }
      quoteDepth++;
    } else if (token.type === 'blockquote_close') quoteDepth--;
    if (token.type !== 'table_open') continue;
    const model: TableExport = { index: output.tables.length, rows: 0, columns: 0 };
    const lines: string[] = []; let bytes = 0, cells = 0, current: string[] = [];
    let end = i;
    for (let j = i + 1; j < tokens.length; j++) {
      const cell = tokens[j]; end = j;
      if (cell.type === 'table_close') break;
      if (cell.type === 'tr_open') { current = []; model.rows++; }
      if (cell.type === 'th_open' || cell.type === 'td_open') {
        const align = cell.attrGet('style'); cell.attrs = null;
        if (align && /^text-align:(left|center|right)$/.test(align)) cell.attrSet('class', 'align-' + align.slice(11));
        if (++cells > 20000) model.unavailable = 'too-large';
        let text = '';
        for (const child of tokens[j + 1]?.children ?? []) {
          if (['text', 'code_inline', 'image'].includes(child.type)) text += child.content;
          else if (['softbreak', 'hardbreak'].includes(child.type)) text += ' ';
          else if (child.type === 'footnote_ref') text += '[' + (child.meta.id + 1) + ']';
          else if (child.type === 'html_inline') {
            if (/^<br\s*\/?>$/i.test(child.content)) text += ' ';
            else if (!/^<\/?(?:kbd|sub|sup|mark|strong|b|i|em|del)\s*>$/i.test(child.content)) model.unavailable = 'unsupported';
          }
        }
        text = text.replace(/[\r\n\t]+/g, ' ');
        bytes += Buffer.byteLength(text) + (current.length ? 1 : 0);
        if (bytes > 256 * 1024 || totalTableBytes + bytes > 2 * 1024 * 1024) model.unavailable = 'too-large';
        if (!model.unavailable) current.push(text);
      }
      if (cell.type === 'tr_close') {
        if (!model.unavailable) lines.push(current.join('\t'));
        bytes += model.rows > 1 ? 2 : 0;
      }
    }
    // Column count is independent of whether export storage was stopped.
    model.columns = tokens.slice(i + 1, end).filter(t => t.type === 'th_open').length;
    if (!model.unavailable && bytes <= 256 * 1024 && totalTableBytes + bytes <= 2 * 1024 * 1024) { model.text = lines.join('\r\n'); totalTableBytes += bytes; }
    else if (!model.unavailable) model.unavailable = 'too-large';
    output.tables.push(model); token.meta = { ...token.meta, readerTable: model.index }; tokens[end].meta = { ...tokens[end].meta, readerTable: model.index };
  }
  md.renderer.rules.table_open = (items, index) => {
    const model = output.tables[items[index].meta.readerTable];
    return '<div class="reader-table" data-table-index="' + model.index + '"><div class="table-head" data-reader-control="true"><span>表格 ' + (model.index + 1)
      + '</span><button type="button" data-table-open="' + model.index + '" disabled>展开表格</button><button type="button" data-table-copy="' + model.index
      + '"' + (model.unavailable ? ' data-unavailable="true" title="' + (model.unavailable === 'too-large' ? '超过复制预算' : '包含暂不支持的单元格结构') + '"' : '')
      + ' disabled>复制表格</button><span class="copy-feedback" role="status" data-table-status="' + model.index + '"></span><span class="table-hint" hidden>可横向滚动</span></div><div class="table-scroll" tabindex="0" aria-label="表格滚动区域"><table>';
  };
  md.renderer.rules.table_close = () => '</table></div></div>\n';
}
