import { useEffect } from 'react'

/**
 * What someone did in a page's fields before its script started carries on across the browser's first
 * render: what they typed or chose, where they were, and the form they sent.
 *
 * ⭐ The browser renders over a prerendered page rather than hydrating it (`createRoot`, `index.jsx`),
 * so the commit that replaces the page puts new, empty fields where theirs were, and nothing has the
 * focus. On a slow connection that is seconds of a sign-in or a contact form gone from under them.
 * `uniweb dev` never prerenders, so a foundation's author never sees it.
 *
 * Each field they changed gives its value to its twin as typing does, with the events typing sends, so
 * a component that keeps the value in its state hears of it. Then the element they were on has the
 * focus again, a link or a button too, and a text field its caret. The observer fires after the commit
 * and before the browser handles another key, so what they are still typing goes on from there. It
 * disconnects at that first commit.
 *
 * A form they sent was held by the page (`holdSending`), and its twin is sent from the button they used
 * by the function this returns, for `OnceLive` to call.
 *
 * ⭐ A twin is the element in the same place among as many of its kind: a page may render a search field
 * only in the browser, or with ids of its own, and its contact form's fields are still found. Where the
 * two pages differ in how many they have, there is no saying which is which, and nothing is carried.
 *
 * ⛔ Only a field they changed. A field's value as the page was made may be one its component corrects
 * at boot, from the address or from what it remembers of the visitor, and that is the component's.
 *
 * Nothing to carry: an empty root (`uniweb dev`, a page served without a prerender).
 *
 * @param {Element} root - The element React is about to render into.
 * @returns {(() => void)|undefined} Sends the form they sent, if they did.
 */
export function carryTyping(root) {
  if (!root.firstChild) return
  // Read here, since an element taken off the page has already lost the focus. React renders in the
  // next task, so this is where they are when it does.
  const on = document.activeElement
  let send
  new MutationObserver((changes, watch) => {
    watch.disconnect()
    const { hold, ...sent } = window.__UNIWEB_SENT__ ?? {}
    if (hold) removeEventListener('submit', hold, true)
    const was = new DocumentFragment()
    for (const change of changes) was.append(...change.removedNodes)

    // Every twin is found before a field is given anything, which may have its component draw more fields.
    const find = (element) => element && was.contains(element) && twinOf(element, was, root)
    const fields = [...was.querySelectorAll('input,textarea,select')].filter(changed).map((field) => [find(field), field])
    const [form, button, twin] = [sent.form, sent.button, on].map(find)

    for (const [to, field] of fields) if (to) give(to, field)
    if (form) send = () => form.requestSubmit(button?.form === form ? button : undefined)
    if (!twin) return
    twin.focus({ preventScroll: true })
    // `null` for a field with no caret to place, such as an email's.
    if (on.selectionStart != null) twin.setSelectionRange(on.selectionStart, on.selectionEnd)
  }).observe(root, { childList: true })
  // In a task of its own: React may run effects just before it draws what the fields were given, and a
  // form's handler reads what was drawn.
  return () => setTimeout(() => send?.())
}

/**
 * Around the whole page: calls `run` once every component of the first render has run its effects, since
 * React runs a parent's after its children's. Before that a form's component may not be ready for it. ⛔ A
 * timer alone is no sign of it: on a page whose fields keep no state, one fired first in every browser.
 */
export function OnceLive({ run, children }) {
  useEffect(() => {
    run?.()
  }, [])
  return children
}

/**
 * Hold a form sent before the page's script has started, for `carryTyping` to send. Left to itself the
 * browser loads the page again: what they typed is gone, or in the page's address where the fields have
 * names, and nothing was sent.
 *
 * ⛔ Not a form that says where it goes, by its `action` or its button's: that one works with no script.
 * The `javascript:` React writes there for a function goes nowhere, so a form with one is held.
 *
 * SELF-CONTAINED: `writeHeldSending` writes it into the page's HTML with `toString()`, ahead of any
 * script file, so it reads nothing outside itself but the browser's globals.
 */
export function holdSending() {
  var sent = {
    hold: function (event) {
      var form = event.target
      var button = event.submitter
      var to = (button && button.getAttribute('formaction')) || form.getAttribute('action')
      if ((to && to.indexOf('javascript:') !== 0) || form.getAttribute('method') === 'dialog') return
      event.preventDefault()
      sent.form = form
      sent.button = button
    }
  }
  window.__UNIWEB_SENT__ = sent
  addEventListener('submit', sent.hold, true)
}

/** `html` with that script in its head, where the page it holds has a form. Idempotent. */
export function writeHeldSending(html, content) {
  if (!content.includes('<form') || html.includes('id="uniweb-sent"')) return html
  return html.replace('</head>', () => `  <script id="uniweb-sent">(${holdSending})()</script>\n</head>`)
}

const ticked = (field) => field.type === 'checkbox' || field.type === 'radio'

/** Whether a field holds something other than what the page was made with. */
function changed(field) {
  if (ticked(field)) return field.checked !== field.defaultChecked
  if (field.localName !== 'select') return field.value !== field.defaultValue
  const options = [...field.options]
  // A list that marks no option shows its first.
  const shown = !field.multiple && !options.some((o) => o.defaultSelected) && options[0]
  return options.some((o) => o.selected !== (o.defaultSelected || o === shown))
}

/** An element's twin in `now`: the same place among its kind, where both pages have as many. */
function twinOf(element, was, now) {
  const kind = (e) => [e.type, e.name, e.getAttribute('href')].join()
  const alike = (page) => [...page.querySelectorAll(element.localName)].filter((e) => kind(e) === kind(element))
  const before = alike(was)
  const after = alike(now)
  return before.length === after.length ? after[before.indexOf(element)] : null
}

/** Give a field what its twin held, as the visitor gave it. */
function give(field, twin) {
  if (ticked(field)) {
    // A click is what ticks one, for the browser and for React. A radio is left by choosing another.
    if (field.checked !== twin.checked && (twin.checked || field.type === 'checkbox')) field.click()
    return
  }
  if (field.type === 'file') field.files = twin.files
  else if (field.options) [...field.options].forEach((o, i) => (o.selected = twin.options[i]?.selected))
  // The prototype's own setter: React puts one on the element to know what it wrote itself, and a value
  // set through that one is no change to it.
  else Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, twin.value)
  for (const type of ['input', 'change']) field.dispatchEvent(new Event(type, { bubbles: true }))
}
