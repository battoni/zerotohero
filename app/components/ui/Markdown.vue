<script lang="ts">
// Milestone notes: the safe Markdown subset of shared/utils/markdown.ts, rendered as VNodes.
import { defineComponent, h } from 'vue'
import { markdownVNodes } from '~/utils/markdown'

export default defineComponent({
  name: 'UiMarkdown',
  props: { source: { type: String, default: '' } },
  setup(props) {
    return () => h('div', { class: 'flex flex-col gap-2.5 break-words leading-relaxed' }, markdownVNodes(props.source))
  },
})
</script>
