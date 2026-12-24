/**
 * Foundation and extension loading
 *
 * Handles dynamic import of foundations (primary and extensions)
 * with CSS loading in parallel.
 */

import { foundationCssUrl } from '@uniweb/core/page-shell'

/**
 * Resolve a foundation/extension URL so that absolute-path forms
 * (`/_module/...`) anchor to the document's origin, not to the importing
 * runtime's host. Pass-through for fully-absolute (https://...) and
 * already-protocol-relative inputs; pass-through if there's no document
 * (SSR contexts).
 */
function resolveAgainstDocument(url) {
  if (typeof url !== 'string' || !url) return url
  if (typeof window === 'undefined' || !window.location) return url
  // Already absolute (https://, http://, //)
  if (/^([a-z][a-z0-9+.-]*:)?\/\//i.test(url)) return url
  // Host-absolute path (/foo) — anchor to document origin so an
  // import from a CDN-loaded runtime doesn't pull from the CDN host.
  if (url.startsWith('/')) return window.location.origin + url
  // Relative paths (foo, ./foo, ../foo) keep their natural ES-module
  // resolution (against the importer). Foundations don't use this
  // form today; passing through preserves any future caller's intent.
  return url
}

/**
 * The stylesheet that goes with an entry, as `site.yml` or a host names the entry: for a URL alone, the
 * one the convention gives (entry.js → assets/style.css, `foundationCssUrl`, which a page's shell links the
 * primary's by too), and for an object, what it says. So a foundation that isn't built by the convention is
 * named by an object, and one without a `cssUrl` has none.
 *
 * @param {string|{ url: string, cssUrl?: string }} source
 * @returns {string|undefined}
 */
export const stylesheetOf = (source) => (typeof source === 'object' ? source.cssUrl : foundationCssUrl(source))

/**
 * Load foundation CSS from URL.
 *
 * ⭐ **Skipped where the page links the stylesheet already.** That is what lets a page's HTML link it: the
 * primary foundation's in the shell (`pageShell`), each extension's in a prerendered page
 * (`injectPageContent`). It then applies as the HTML is read, instead of once the runtime has started. A
 * second `<link>` would be a second fetch, and `tests/foundation-css.test.js` holds this to one.
 *
 * ⛔ **The match is on the address as written**, so the page and the caller have to write one address one
 * way. Both write what the site's configuration says, root-relative for a file of the site's own, and only
 * the fetch is in full (`resolveAgainstDocument`).
 *
 * @param {string} url - URL to foundation's CSS file
 * @param {string} [written] - the same, as the site's configuration has it
 */
export async function loadFoundationCSS(url, written = url) {
  if (!url || document.querySelector(`link[rel="stylesheet"][href="${written}"]`)) return

  return new Promise((resolve) => {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = url
    link.onload = () => {
      console.log('[Runtime] Foundation CSS loaded')
      resolve()
    }
    link.onerror = () => {
      console.warn('[Runtime] Could not load foundation CSS from:', url)
      resolve() // Don't fail for CSS
    }
    document.head.appendChild(link)
  })
}

/**
 * Load a foundation module via dynamic import
 * @param {string|Object} source - URL string or {url, cssUrl} object
 * @returns {Promise<Object>} The loaded foundation module
 */
export async function loadFoundation(source) {
  const rawUrl = typeof source === 'string' ? source : source.url
  const rawCssUrl = stylesheetOf(source)

  // Phase 5: when the runtime is loaded from a different host than the
  // document (e.g. runtime served from cdn.uniweb.app, page on
  // www.uniweb.io), ES-module dynamic imports resolve relative paths
  // against the IMPORTING script's URL — not the document's. Site-bound
  // foundation URLs like `/_module/io/0.1.2/entry.js` would resolve to
  // cdn.uniweb.app/_module/... and 404. Force resolution against the
  // document origin so site-bound paths land on the site host.
  const url = resolveAgainstDocument(rawUrl)
  const cssUrl = rawCssUrl ? resolveAgainstDocument(rawCssUrl) : rawCssUrl

  console.log(`[Runtime] Loading foundation from: ${url}`)

  try {
    // Load CSS and JS in parallel
    const [, foundation] = await Promise.all([
      cssUrl ? loadFoundationCSS(cssUrl, rawCssUrl) : Promise.resolve(),
      import(/* @vite-ignore */ url)
    ])

    const componentNames = Object.keys(foundation).filter(k => k !== 'default')
    console.log('[Runtime] Foundation loaded. Available components:', componentNames)

    return foundation
  } catch (error) {
    console.error('[Runtime] Failed to load foundation:', error)
    throw error
  }
}

/**
 * Load extensions (secondary foundations) in parallel. Returns the loaded
 * modules so the caller can pass them into `new Uniweb(...)` / `initUniweb(...)`.
 * Extensions that fail to load are logged and omitted from the result.
 *
 * @param {Array<string|Object>} urls - Extension URLs or {url, cssUrl} objects
 * @returns {Promise<Array<Object>>} Loaded extension modules, in source order.
 */
export async function loadExtensions(urls) {
  if (!urls?.length) return []

  // No base resolution here, deliberately: a module URL that reaches the
  // runtime is FINAL. `loadFoundation()` anchors a root-relative URL to the
  // document origin (which HOST serves it) and nothing else, so an extension
  // and the primary foundation resolve by exactly one rule.
  //
  // This used to prefix root-relative URLs with `import.meta.env.BASE_URL`
  // while the primary — which reaches `loadFoundation()` straight from
  // `initRuntime()` — did not, so one string resolved to two places depending
  // on which slot it sat in. Two reasons that was wrong: a module URL is a
  // SERVE LOCATION, not a path under the site's mount point (a host may serve
  // a site under one subpath and serve its foundation from an entirely
  // different root, so prefixing would corrupt it); and
  // BASE_URL is a build-time constant of whichever bundle the runtime shipped
  // in, which `setup.js buildDefaultFetcher()` had already ruled the wrong
  // authority for the sibling problem.
  //
  // The deployment base is now applied by the producer, which knows it:
  // `@uniweb/build` → `src/site/extension-urls.js`.
  const results = await Promise.allSettled(
    urls.map((url) => loadFoundation(url)),
  )

  const loaded = []
  for (let i = 0; i < results.length; i++) {
    if (results[i].status === 'fulfilled') {
      loaded.push(results[i].value)
      console.log(`[Runtime] Extension loaded: ${urls[i]}`)
    } else {
      console.warn(`[Runtime] Extension failed to load: ${urls[i]}`, results[i].reason)
    }
  }
  return loaded
}
