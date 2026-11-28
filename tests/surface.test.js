/**
 * A section's surface class — one rule for both renderers (`src/surface.js`). The three
 * built-in surfaces, and a site's own named in `theme.yml` [2026-11-28]; a name the site has no
 * surface for follows the scheme, as a section with no `theme:` does.
 */

import { describe, it, expect } from 'vitest'
import { surfaceClass } from '../src/surface.js'

const site = { themeData: { contexts: { light: {}, medium: {}, dark: {}, brand: {} } } }

describe('surfaceClass', () => {
  it('a built-in surface is its class, on any site', () => {
    for (const name of ['light', 'medium', 'dark']) expect(surfaceClass({ themeName: name })).toBe(`context-${name}`)
  })

  it('a site\'s own surface is its class where the site\'s theme has it', () => {
    expect(surfaceClass({ themeName: 'brand', website: site })).toBe('context-brand')
  })

  it('a name the site has no surface for, or none at all, follows the scheme', () => {
    expect(surfaceClass({ themeName: 'gray', website: site })).toBe('')
    expect(surfaceClass({ themeName: 'constructor', website: site })).toBe('')
    expect(surfaceClass({ themeName: '' })).toBe('')
    expect(surfaceClass({})).toBe('')
  })
})
