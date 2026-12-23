// @vitest-environment jsdom
/**
 * What `carryTyping` carries from a prerendered page's fields to those of the page that replaces it.
 *
 * The page is made as it is on a site: the prerender's HTML in the root, someone at work in it, then
 * React's own first commit over it. The components keep their values in state, so a value that reached
 * the element and not the component would show here as an empty state.
 *
 * What the browser alone shows, that a key pressed during the swap lands in the new field, needs one.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, createElement as h, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { carryTyping } from '../src/carry-typing.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container
let root
let heard

beforeEach(() => {
  heard = {}
  container = document.createElement('div')
  document.body.append(container)
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  container.remove()
})

/** A field whose component keeps the value, and says each one it hears of. */
function Kept({ as = 'input', first = '', children, ...props }) {
  const [value, setValue] = useState(first)
  const onChange = (e) => {
    setValue(e.target.value)
    heard[props.name] = [...(heard[props.name] || []), e.target.value]
  }
  return h(as, { ...props, value, onChange }, children)
}

function Tick({ first = false, ...props }) {
  const [checked, setChecked] = useState(first)
  const key = props.value || props.name
  return h('input', {
    ...props,
    checked,
    onChange: (e) => {
      setChecked(e.target.checked)
      heard[key] = [...(heard[key] || []), e.target.checked]
    }
  })
}

/** Prerender `before`, let someone act on it, then render `after` over it as the runtime does. */
async function boot(before, visitor, after = before) {
  container.innerHTML = renderToString(before)
  visitor?.()
  carryTyping(container)
  root = createRoot(container)
  await act(async () => root.render(after))
}

const find = (selector) => container.querySelector(selector)

/** Typing, as far as the page's HTML knows it: the value, and the caret after it. */
function type(selector, text) {
  const field = find(selector)
  field.focus()
  field.value = text
  return field
}

const Form = ({ search = false, note }) =>
  h('div', null, [
    search && h(Kept, { key: 'q', type: 'search', name: 'q' }),
    h('form', { key: 'f' }, [
      h(Kept, { key: 'e', type: 'email', name: 'email' }),
      h(Kept, { key: 'n', type: 'text', name: 'name' }),
      h(Kept, { key: 'm', as: 'textarea', name: 'message', first: note }),
      h('button', { key: 'b', type: 'submit' }, 'Send'),
      h('a', { key: 'a', href: '/terms' }, 'Terms'),
      h('a', { key: 'p', href: '/privacy' }, 'Privacy')
    ])
  ])

describe('what someone typed', () => {
  it('is in the new fields, and their components have heard it once', async () => {
    await boot(h(Form), () => {
      type('[name=email]', 'dana@example.com')
      type('[name=message]', 'Two lines\nof it')
    })

    expect(find('[name=email]').value).toBe('dana@example.com')
    expect(find('[name=message]').value).toBe('Two lines\nof it')
    expect(heard).toEqual({ email: ['dana@example.com'], message: ['Two lines\nof it'] })
  })

  it('stays there when the component draws again', async () => {
    await boot(h(Form), () => type('[name=name]', 'Dana'))
    await act(async () => root.render(h(Form)))

    expect(find('[name=name]').value).toBe('Dana')
  })

  it('replaces what the field was made with', async () => {
    await boot(h(Form, { note: 'Hello' }), () => type('[name=message]', 'Hello there'))

    expect(find('[name=message]').value).toBe('Hello there')
  })

  it('leaves a field nobody touched to its component', async () => {
    // Its component knows better at boot: the name this visitor gave last time.
    await boot(h(Kept, { name: 'name', first: '' }), null, h(Kept, { name: 'name', first: 'Dana' }))

    expect(find('[name=name]').value).toBe('Dana')
    expect(heard).toEqual({})
  })

  it('finds its field though the browser draws one more of another kind', async () => {
    await boot(h(Form), () => type('[name=email]', 'dana@example.com'), h(Form, { search: true }))

    expect(find('[name=email]').value).toBe('dana@example.com')
    expect(find('[name=q]').value).toBe('')
  })

  it('goes nowhere when the pages differ in how many they have', async () => {
    const two = h('div', null, [h(Kept, { key: 1, name: 'line' }), h(Kept, { key: 2, name: 'line' })])
    await boot(h('div', null, h(Kept, { name: 'line' })), () => type('[name=line]', 'x'), two)

    expect([...container.querySelectorAll('input')].map((i) => i.value)).toEqual(['', ''])
  })
})

describe('what someone chose', () => {
  const Choices = () =>
    h('form', null, [
      h(Tick, { key: 'a', type: 'checkbox', name: 'news' }),
      h(Tick, { key: 'b', type: 'checkbox', name: 'terms', first: true }),
      h(Tick, { key: 'c', type: 'checkbox', name: 'other' }),
      h(Kept, { key: 'd', as: 'select', name: 'level', first: 'full' }, [
        h('option', { key: 1, value: 'junior' }, 'Junior'),
        h('option', { key: 2, value: 'full' }, 'Full'),
        h('option', { key: 3, value: 'social' }, 'Social')
      ])
    ])

  it('a box ticked and one unticked, each heard once', async () => {
    await boot(h(Choices), () => {
      find('[name=news]').click()
      find('[name=terms]').click()
    })

    expect(find('[name=news]').checked).toBe(true)
    expect(find('[name=terms]').checked).toBe(false)
    expect(heard).toEqual({ news: [true], terms: [false] })
  })

  it('an option of a list', async () => {
    await boot(h(Choices), () => {
      find('select').value = 'social'
    })

    expect(find('select').value).toBe('social')
    expect(heard).toEqual({ level: ['social'] })
  })

  it('every option of a list that takes several', async () => {
    const Several = () => {
      const [on, setOn] = useState(['b'])
      const onChange = (e) => setOn((heard.s = [...e.target.selectedOptions].map((o) => o.value)))
      return h('select', { name: 's', multiple: true, value: on, onChange }, ['a', 'b', 'c'].map((v) => h('option', { key: v }, v)))
    }
    await boot(h(Several), () => {
      for (const option of find('select').options) option.selected = option.value !== 'b'
    })

    expect([...find('select').selectedOptions].map((o) => o.value)).toEqual(['a', 'c'])
    expect(heard).toEqual({ s: ['a', 'c'] })
  })

  it('nothing is heard of a list that takes several, left as it was', async () => {
    const Several = () => h('select', { name: 's', multiple: true, value: [], onChange: () => (heard.s = true) }, h('option', null, 'a'))
    await boot(h(Several))

    expect(heard).toEqual({})
  })

  it('one of several radios, with no click on the one left', async () => {
    const Radios = () => {
      const [on, setOn] = useState('card')
      return h('form', null, ['card', 'cheque'].map((value) =>
        h('input', { key: value, type: 'radio', name: 'by', value, checked: on === value, onChange: () => {
          heard.by = [...(heard.by || []), value]
          setOn(value)
        } })))
    }
    await boot(h(Radios), () => find('[value=cheque]').click())

    expect(find('[value=cheque]').checked).toBe(true)
    expect(find('[value=card]').checked).toBe(false)
    expect(heard).toEqual({ by: ['cheque'] })
  })

  it('a list with no option marked, left as it was, is not carried', async () => {
    const Plain = ({ value }) => h('select', { name: 's', defaultValue: value }, ['a', 'b'].map((v) => h('option', { key: v }, v)))
    await boot(h(Plain), null, h(Plain, { value: 'b' }))

    expect(find('select').value).toBe('b')
  })
})

describe('where someone was', () => {
  it('the field they were in, the caret where it was', async () => {
    await boot(h(Form), () => type('[name=name]', 'Dana Reed').setSelectionRange(4, 7))

    const field = find('[name=name]')
    expect(document.activeElement).toBe(field)
    expect([field.selectionStart, field.selectionEnd]).toEqual([4, 7])
  })

  it('a field that has no caret to place', async () => {
    await boot(h(Form), () => type('[name=email]', 'dana@'))

    expect(document.activeElement).toBe(find('[name=email]'))
    expect(find('[name=email]').value).toBe('dana@')
  })

  it('a link, told from its neighbours by where it leads', async () => {
    await boot(h(Form), () => find('[href="/privacy"]').focus())

    expect(document.activeElement).toBe(find('[href="/privacy"]'))
  })

  it('nowhere, when they were nowhere in the page', async () => {
    await boot(h(Form), () => type('[name=email]', 'dana@example.com').blur())

    expect(document.activeElement).toBe(document.body)
    expect(find('[name=email]').value).toBe('dana@example.com')
  })
})

it('does nothing to a page that was not prerendered', async () => {
  const observers = globalThis.MutationObserver
  globalThis.MutationObserver = undefined
  try {
    carryTyping(container)
  } finally {
    globalThis.MutationObserver = observers
  }
})

it('is done after the first render: what a later one draws is left alone', async () => {
  await boot(h(Form), () => type('[name=email]', 'dana@example.com'))
  await act(async () => root.render(h('p', null, 'Sent')))
  await act(async () => root.render(h(Form)))

  expect(find('[name=email]').value).toBe('')
})
