// @vitest-environment nuxt
// UiSelect: the app's dropdown instead of a native <select> (one control height, light and dark).
// Keyboard (APG select-only combobox), aria, v-model, outside click and focus return.
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import UiSelect from '../../app/components/ui/Select.vue'

enableAutoUnmount(afterEach)

const options = [
  { value: 'apple', label: 'Apple' },
  { value: 'banana', label: 'Banana' },
  { value: 'blueberry', label: 'Blueberry' },
  { value: 'cherry', label: 'Cherry' },
]

async function mount(props: Record<string, unknown> = {}) {
  const host = { value: (props.modelValue as string | null | undefined) ?? 'banana' }
  const w = await mountSuspended(UiSelect, {
    attachTo: document.body,
    props: {
      options,
      modelValue: host.value,
      'onUpdate:modelValue': (v: string) => {
        host.value = v
        w.setProps({ modelValue: v })
      },
      ...props,
    },
    attrs: { 'data-testid': 'fruit', 'aria-label': 'Fruit' },
  })
  return { w, host, trigger: () => w.find('[data-testid="fruit"]'), list: () => document.querySelector('[role="listbox"]') }
}
const key = (w: Awaited<ReturnType<typeof mount>>, k: string) => w.trigger().trigger('keydown', { key: k })

describe('UiSelect', () => {
  it('renders a combobox button with the testid, the label and the value; closed by default', async () => {
    const s = await mount()
    const t = s.trigger()
    expect(t.element.tagName).toBe('BUTTON')
    expect(t.attributes()).toMatchObject({ 'role': 'combobox', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'data-value': 'banana' })
    expect(t.text()).toBe('Banana')
    expect(s.list()).toBeNull()
  })

  it('is named by its label and its value: an aria-label never hides the chosen option', async () => {
    const s = await mount()
    const t = s.trigger()
    // aria-label on the button would replace the value in the accessible name ("Fruit" only).
    expect(t.attributes('aria-label')).toBeUndefined()
    const name = () => t.attributes('aria-labelledby')!.split(' ').map(id => document.getElementById(id)?.textContent?.trim()).join(' ')
    expect(name()).toBe('Fruit Banana')
    await s.w.setProps({ modelValue: 'cherry' })
    expect(name()).toBe('Fruit Cherry')
    // The list is labelled by the label alone.
    await t.trigger('click')
    expect(document.getElementById(s.list()!.getAttribute('aria-labelledby')!)?.textContent).toBe('Fruit')
    // Given label ids are kept, with the value after them (a separate app: its ids restart).
    s.w.unmount()
    const own = await mountSuspended(UiSelect, {
      attachTo: document.body,
      props: { options, modelValue: 'apple' },
      attrs: { 'data-testid': 'labelled', 'aria-labelledby': 'outside-label' },
    })
    const ids = own.find('[data-testid="labelled"]').attributes('aria-labelledby')!.split(' ')
    expect(ids[0]).toBe('outside-label')
    expect(document.getElementById(ids[1]!)?.textContent?.trim()).toBe('Apple')
  })

  it('inside a <dialog>, Escape closes only the list: the keydown is cancelled and never reaches the dialog', async () => {
    const dialog = document.createElement('dialog')
    document.body.appendChild(dialog)
    const reached: string[] = []
    dialog.addEventListener('keydown', e => reached.push(e.key))
    dialog.addEventListener('cancel', () => reached.push('cancel'))
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
    const w = await mountSuspended(UiSelect, {
      attachTo: dialog,
      props: { options, modelValue: 'banana' },
      attrs: { 'data-testid': 'in-dialog', 'aria-label': 'Fruit' },
    })
    const t = w.find('[data-testid="in-dialog"]')
    await t.trigger('click')
    expect(document.querySelector('[role="listbox"]')).not.toBeNull()
    // The browser closes a modal dialog on an Escape keydown that was not cancelled (close watcher).
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    t.element.dispatchEvent(esc)
    await nextTick()
    expect(esc.defaultPrevented).toBe(true)
    expect(reached).toEqual([])
    expect(document.querySelector('[role="listbox"]')).toBeNull()
    expect(dialog.open).toBe(true)
    // With the list closed, Escape is the dialog's again.
    const again = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    t.element.dispatchEvent(again)
    expect(again.defaultPrevented).toBe(false)
    expect(reached).toEqual(['Escape'])
    w.unmount()
    dialog.remove()
  })

  it('opens on click with the selected option active and checked; choosing updates v-model and closes', async () => {
    const s = await mount()
    await s.trigger().trigger('click')
    expect(s.trigger().attributes('aria-expanded')).toBe('true')
    const opts = [...document.querySelectorAll('[role="option"]')]
    expect(opts.map(o => o.getAttribute('data-testid'))).toEqual(['fruit-option-apple', 'fruit-option-banana', 'fruit-option-blueberry', 'fruit-option-cherry'])
    expect(opts.map(o => o.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false', 'false'])
    expect(opts[1]!.querySelector('svg')).not.toBeNull()
    expect(s.trigger().attributes('aria-activedescendant')).toBe(opts[1]!.id)
    ;(document.querySelector('[data-testid="fruit-option-cherry"]') as HTMLElement).click()
    await nextTick()
    expect(s.host.value).toBe('cherry')
    expect(s.list()).toBeNull()
    expect(document.activeElement).toBe(s.trigger().element)
  })

  it('keyboard: arrows, Home, End, Enter, Space, Escape', async () => {
    const s = await mount()
    await key(s, 'ArrowDown')
    expect(s.list()).not.toBeNull()
    const activeLabel = () => document.getElementById(s.trigger().attributes('aria-activedescendant')!)?.textContent?.trim()
    expect(activeLabel()).toBe('Banana')
    await key(s, 'ArrowDown')
    expect(activeLabel()).toBe('Blueberry')
    await key(s, 'End')
    expect(activeLabel()).toBe('Cherry')
    await key(s, 'ArrowDown')
    expect(activeLabel()).toBe('Cherry')
    await key(s, 'Home')
    expect(activeLabel()).toBe('Apple')
    await key(s, 'ArrowUp')
    expect(activeLabel()).toBe('Apple')
    await key(s, 'Enter')
    expect(s.host.value).toBe('apple')
    expect(s.list()).toBeNull()
    await key(s, ' ')
    expect(s.list()).not.toBeNull()
    await key(s, 'ArrowDown')
    await key(s, 'Escape')
    expect(s.list()).toBeNull()
    expect(s.host.value).toBe('apple')
    expect(document.activeElement).toBe(s.trigger().element)
  })

  it('type-ahead jumps to the option starting with the typed letters, open or closed', async () => {
    const s = await mount()
    await key(s, 'c')
    expect(s.host.value).toBe('cherry')
    await key(s, 'Enter')
    await key(s, 'b')
    await key(s, 'l')
    const id = s.trigger().attributes('aria-activedescendant')!
    expect(document.getElementById(id)?.textContent?.trim()).toBe('Blueberry')
  })

  it('closes on a click outside without changing the value; disabled never opens', async () => {
    const s = await mount()
    await s.trigger().trigger('click')
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await nextTick()
    expect(s.list()).toBeNull()
    expect(s.host.value).toBe('banana')
    const d = await mount({ disabled: true })
    await d.trigger().trigger('click')
    await key(d, 'ArrowDown')
    expect(d.list()).toBeNull()
  })

  it('shows the placeholder while nothing is chosen; a null value is the "none" option', async () => {
    const s = await mount({ modelValue: '', placeholder: 'Pick one' })
    expect(s.trigger().text()).toBe('Pick one')
    expect(s.trigger().attributes('data-value')).toBe('')
    const n = await mount({ modelValue: null, options: [{ value: null, label: 'None' }, ...options] })
    expect(n.trigger().text()).toBe('None')
    await n.trigger().trigger('click')
    expect(document.querySelector('[data-testid="fruit-option-none"]')?.getAttribute('aria-selected')).toBe('true')
  })
})
