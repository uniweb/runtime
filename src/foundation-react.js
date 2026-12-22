/**
 * The React a server hands a foundation: React's own, except that a component loaded with `lazy` is
 * drawn by the browser alone.
 *
 * A server draws a page in one pass and never waits for a module. But React keeps a lazy component once
 * its module has loaded, so the first page to draw one held its `fallback`, and a later page of the same
 * process held the component: what a page's HTML said depended on what had been drawn before it, and
 * so did whether an address below an app's page was answered as found. ⛔ Until 2026-12-22 a hosted page
 * and a static build both did that.
 *
 * The fallback is the one to keep. The browser mounts over the HTML (`createRoot`) and draws the
 * fallback first, until the module arrives, so HTML holding the component showed it, then the fallback,
 * then the component again.
 *
 * It takes the place of `react` where a server answers a foundation's imports: a host's isolate
 * (`build-worker.js`), and a static build (`@uniweb/build`'s `renderer-modules.js`). In a browser a
 * foundation gets React's own.
 */
import * as React from 'react'

// A module that never arrives. It keeps nothing it is given: each page drawn asks to be told when it
// does, and a promise would hold every one of those pages for as long as the process lives.
const NEVER = { then() {} }

export * from 'react'

/** React's `lazy`, its module never asked for: a server draws the `fallback` around it, on every page. */
export const lazy = () => React.lazy(() => NEVER)

export default { ...React.default, lazy }
