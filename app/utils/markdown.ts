// Renders the token tree of shared/utils/markdown.ts as VNodes (auto-imported by Nuxt).
// Text always goes in as a child string, which Vue escapes: no v-html anywhere.
import { h, type VNode } from 'vue'
import { parseMarkdown, type MdBlock, type MdInline } from '~~/shared/utils/markdown'

export const MARKDOWN_LINK_REL = 'noopener noreferrer nofollow'

function inlineNodes(nodes: MdInline[]): (VNode | string)[] {
  return nodes.map((n) => {
    switch (n.type) {
      case 'text': return n.text
      case 'br': return h('br')
      case 'strong': return h('strong', { class: 'font-extrabold' }, inlineNodes(n.children))
      case 'em': return h('em', inlineNodes(n.children))
      case 'code': return h('code', { class: 'num rounded-md bg-surface-2 px-1 py-0.5 text-[0.9em]' }, n.text)
      case 'link': return h('a', {
        href: n.href,
        target: '_blank',
        rel: MARKDOWN_LINK_REL,
        class: 'break-words font-semibold text-violet underline underline-offset-2',
      }, inlineNodes(n.children))
    }
    return ''
  })
}

function blockNode(b: MdBlock): VNode {
  switch (b.type) {
    case 'p': return h('p', inlineNodes(b.children))
    case 'pre': return h('pre', { class: 'num overflow-x-auto rounded-xl bg-surface-2 p-3 text-[13px] leading-relaxed' }, [h('code', b.text)])
    case 'ul':
    case 'ol': return h(b.type, {
      class: [b.type === 'ul' ? 'list-disc' : 'list-decimal', 'flex flex-col gap-1 pl-5'],
      ...(b.type === 'ol' && b.start !== 1 ? { start: b.start } : {}),
    }, b.items.map(it => h('li', it.level ? { class: 'ml-5' } : null, inlineNodes(it.children))))
  }
}

/** VNodes for a Markdown text (the subset in shared/utils/markdown.ts). */
export function markdownVNodes(src: string | null | undefined): VNode[] {
  return parseMarkdown(src).map(blockNode)
}
