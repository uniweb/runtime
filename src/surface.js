/**
 * A SECTION'S SURFACE CLASS — one rule for both renderers (`components/BlockRenderer.jsx` and
 * `ssr-renderer.js`), so the twins cannot disagree about which names are surfaces.
 *
 * A surface is the color a section sits on and the tokens that read on it, picked with `theme:`.
 * The three built-in ones are `light`, `medium` and `dark`; a site names its own in `theme.yml`
 * (`contexts: { brand: … }`), and the theme's CSS gives each its class, with its version under a
 * dark scheme where it has one (`@uniweb/theming`, `darkContexts`) [Diego, 2026-11-28]. A section
 * whose `theme:` names no surface the site has follows the scheme, as one with no `theme:` does.
 *
 * Pure: it reads the block and its website's processed theme, which both lanes hold
 * (`website.themeData.contexts`: the build's on a static site, `ensureThemeCss`'s on a host).
 */

const BUILT_IN = ['light', 'medium', 'dark']

/**
 * The class that gives a section its surface's tokens, or '' for one that follows the scheme.
 *
 * @param {Object} block - a Block
 * @returns {string} `context-<name>`, or ''
 */
export function surfaceClass(block) {
  const name = block?.themeName
  if (!name || typeof name !== 'string') return ''
  if (BUILT_IN.includes(name)) return `context-${name}`
  const contexts = block.website?.themeData?.contexts
  return contexts && Object.hasOwn(contexts, name) ? `context-${name}` : ''
}
