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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement as h, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { carryTyping, holdSending, OnceLive, writeHeldSending } from '../src/carry-typing.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container
let root
let run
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
  removeEventListener('submit', window.__UNIWEB_SENT__?.hold, true)
  delete window.__UNIWEB_SENT__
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
  run = carryTyping(container)
  root = createRoot(container)
  await draw(after)
}

const draw = (page) => act(async () => root.render(h(OnceLive, { run }, page)))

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
    await draw(h(Form))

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

  it('is found though a box ticked above it has the form draw another field', async () => {
    const Growing = () => {
      const [on, setOn] = useState(false)
      return h('form', null, [
        h('input', { key: 'c', type: 'checkbox', checked: on, onChange: (e) => setOn(e.target.checked) }),
        on && h(Kept, { key: 'o', name: 'line' }),
        h(Kept, { key: 'n', name: 'line' })
      ])
    }
    await boot(h(Growing), () => {
      find('[type=checkbox]').click()
      type('[name=line]', 'Dana')
    })

    expect([...container.querySelectorAll('[name=line]')].map((i) => i.value)).toEqual(['', 'Dana'])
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

describe('a form sent before the script starts', () => {
  let sent
  beforeEach(() => {
    sent = []
    // As the page's HTML has it: what the function reads outside itself would be missing here.
    // eslint-disable-next-line no-new-func
    new Function(`(${holdSending})()`)()
  })

  /** A form whose handler reads the component's state, as most do. */
  function Contact({ onSubmit = (e) => e.preventDefault(), ...props }) {
    const [email, setEmail] = useState('')
    const send = (e) => {
      onSubmit(e)
      sent.push([email, e.nativeEvent.submitter?.value ?? null])
    }
    return h('form', { ...props, onSubmit: send }, [
      h('input', { key: 'e', type: 'email', name: 'email', value: email, onChange: (e) => setEmail(e.target.value) }),
      h('button', { key: 'a', value: 'draft' }, 'Keep'),
      h('button', { key: 'b', value: 'send' }, 'Send')
    ])
  }
  /** Send the form as the browser does. True when the browser would go on to load a page. */
  const send = (by) => {
    let goes
    const last = (e) => {
      goes = !e.defaultPrevented
      e.preventDefault()
    }
    addEventListener('submit', last, { once: true })
    find('form').requestSubmit(by && find(by))
    return goes
  }
  const later = () => act(async () => new Promise((resolve) => setTimeout(resolve, 5)))

  it('stays on the page, and is sent once, with what they typed and the button they used', async () => {
    await boot(h(Contact), () => {
      type('[name=email]', 'dana@example.com')
      expect(send('[value=send]')).toBe(false)
    })
    await later()

    expect(sent).toEqual([['dana@example.com', 'send']])
  })

  it('is sent once its component has run its effects', async () => {
    const Ready = () => {
      const ready = useRef(false)
      useEffect(() => {
        ready.current = true
      }, [])
      const onSubmit = (e) => {
        e.preventDefault()
        sent.push([new FormData(e.target).get('q'), ready.current])
      }
      return h('form', { onSubmit }, h('input', { name: 'q' }))
    }
    await boot(h(Ready), () => {
      type('[name=q]', 'lamp')
      send()
    })
    await later()

    expect(sent).toEqual([['lamp', true]])
  })

  it('is sent once however often they pressed, and never when they didn’t', async () => {
    await boot(h(Contact), () => {
      type('[name=email]', 'dana@example.com')
      send()
      send()
    })
    await later()
    expect(sent).toEqual([['dana@example.com', null]])

    sent.length = 0
    await act(async () => root.unmount())
    delete window.__UNIWEB_SENT__
    await boot(h(Contact), () => type('[name=email]', 'dana@example.com'))
    await later()
    expect(sent).toEqual([])
  })

  it('is the page’s own from then on: nothing is held', async () => {
    await boot(h('form', null, h('input', { name: 'q' })))

    expect(send()).toBe(true)
  })

  it('is left to the browser when it says where it goes, or closes a dialog', async () => {
    const goes = (form, button = '') => {
      container.innerHTML = `<form ${form}><button ${button}>Go</button></form>`
      return send('button')
    }
    expect(goes('action="https://example.com/list" method="post"')).toBe(true)
    expect(goes('', 'formaction="/search"')).toBe(true)
    expect(goes('method="dialog"')).toBe(true)
    // An empty one is the page itself, and React's stands for a function.
    expect(goes('action=""')).toBe(false)
    expect(goes(`action="javascript:throw new Error('React form unexpectedly submitted.')"`)).toBe(false)
  })

  it('runs a form’s action when that is a function', async () => {
    const add = vi.fn((data) => data.get('email'))
    const Form = () => h('form', { action: add }, h('input', { type: 'email', name: 'email' }))
    await boot(h(Form), () => {
      type('[name=email]', 'dana@example.com')
      send()
    })
    await later()

    expect(add).toHaveReturnedWith('dana@example.com')
  })
})

describe('the script that holds it, in a page’s HTML', () => {
  const page = '<html><head><title>T</title></head><body></body></html>'

  it('is in the head of a page with a form, once', () => {
    const once = writeHeldSending(page, '<main><form></form></main>')

    expect(once).toMatch(/<script id="uniweb-sent">\(function[^]*\)\(\)<\/script>\s*<\/head>/)
    expect(writeHeldSending(once, '<form>')).toBe(once)
  })

  it('is in no page without one', () => {
    expect(writeHeldSending(page, '<main><p>Information</p></main>')).toBe(page)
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
  await draw(h('p', null, 'Sent'))
  await draw(h(Form))

  expect(find('[name=email]').value).toBe('')
})
