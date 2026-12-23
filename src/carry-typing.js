/**
 * What someone did in a page's fields before its script started carries on across the browser's first
 * render: what they typed or chose, and where they were.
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
 */
export function carryTyping(root) {
  if (!root.firstChild) return
  // Read here, since an element taken off the page has already lost the focus. React renders in the
  // next task, so this is where they are when it does.
  const on = document.activeElement
  new MutationObserver((changes, watch) => {
    watch.disconnect()
    const was = new DocumentFragment()
    for (const change of changes) was.append(...change.removedNodes)

    for (const field of was.querySelectorAll('input,textarea,select')) {
      const twin = changed(field) && twinOf(field, was, root)
      if (twin) give(twin, field)
    }
    const twin = was.contains(on) && twinOf(on, was, root)
    if (!twin) return
    twin.focus({ preventScroll: true })
    // `null` for a field with no caret to place, such as an email's.
    if (on.selectionStart != null) twin.setSelectionRange(on.selectionStart, on.selectionEnd)
  }).observe(root, { childList: true })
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
