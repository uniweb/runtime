import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import {
  applyBootScheme,
  resolveAppearanceBoot,
  initAppearance,
  renderAppearanceBootScript,
  pageAppearance,
  writeSchemeClass,
  writePageAppearance,
} from '../src/appearance.js'

// Minimal browser stubs — the runtime's vitest env is 'node'.
function stubStorage(initial = {}) {
  const store = { ...initial }
  globalThis.localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => {
      store[k] = String(v)
    },
    removeItem: (k) => {
      delete store[k]
    },
  }
  return store
}

function stubMatchMedia(prefersDark) {
  globalThis.window = { matchMedia: () => ({ matches: prefersDark }) }
}

function stubDocument() {
  const classes = new Set()
  globalThis.document = {
    documentElement: {
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c),
        replace: (from, to) => classes.delete(from) && !!classes.add(to),
      },
    },
  }
  return classes
}

beforeEach(() => {
  stubStorage()
  stubMatchMedia(false)
  stubDocument()
})

afterEach(() => {
  delete globalThis.localStorage
  delete globalThis.window
  delete globalThis.document
})

describe('initAppearance — scheme resolution', () => {
  it('honors a stored visitor preference over the theme default', () => {
    stubStorage({ 'uniweb-appearance': 'dark' })
    // This is the regression the two-writer bug produced: the stored 'dark' was
    // discarded and `default: light` re-applied on every page load.
    expect(initAppearance({ default: 'light', allowToggle: true })).toBe('dark')
  })

  it('honors a stored light preference on a dark site with a switch', () => {
    stubStorage({ 'uniweb-appearance': 'light' })
    expect(initAppearance({ default: 'dark', allowToggle: true })).toBe('light')
  })

  // ⭐ On a site with no switch a stored choice is another site's — the key is the origin's: one
  // served on the same localhost port, or the site this one replaced at its address. ⛔ Until
  // 2026-11-11 it applied, and a site set to one look showed the other.
  it('ignores a stored choice on a site with no switch', () => {
    stubStorage({ 'uniweb-appearance': 'light' })
    // `appearance: dark`, as @uniweb/theming normalizes it.
    expect(initAppearance({ default: 'dark', allowToggle: false, respectSystemPreference: false })).toBe('dark')
    // `appearance: system`: the visitor's system decides, not another site's choice.
    stubMatchMedia(true)
    expect(initAppearance({ default: 'system', allowToggle: false, respectSystemPreference: true })).toBe('dark')
  })

  it('ignores a malformed stored value', () => {
    stubStorage({ 'uniweb-appearance': 'purple' })
    expect(initAppearance({ default: 'dark' })).toBe('dark')
  })

  it('applies the declared default when there is no stored preference', () => {
    expect(initAppearance({ default: 'dark' })).toBe('dark')
    expect(initAppearance({ default: 'light', allowToggle: true })).toBe('light')
  })

  it('follows a system dark preference when the theme opts in', () => {
    stubMatchMedia(true)
    const appearance = { default: 'system', respectSystemPreference: true, schemes: ['light', 'dark'] }
    expect(initAppearance(appearance)).toBe('dark')
  })

  it('does not follow the system when respectSystemPreference is off', () => {
    stubMatchMedia(true)
    const appearance = { default: 'light', respectSystemPreference: false, schemes: ['light', 'dark'] }
    expect(initAppearance(appearance)).toBe('light')
  })

  it('follows the OS when respectSystemPreference is simply unset', () => {
    // Unset means true — matching @uniweb/core's Theme.getAppearance() (`?? true`),
    // @uniweb/theming's DEFAULT_APPEARANCE, and the documented behavior. The
    // runtime used to treat unset as false, which agreed with the inline boot
    // script only because normalizeAppearance() always injects the key; raw
    // theme.yml appearance would have flashed then flipped.
    stubMatchMedia(true)
    expect(initAppearance({ default: 'light', allowToggle: true })).toBe('dark')
  })

  it('follows the system for a toggle site even without an explicit schemes list', () => {
    // A site that ships a working dark toggle (allowToggle, no `schemes:` — e.g.
    // the `learning` template) follows a system dark preference on first visit,
    // because hasDarkScheme() sees the toggle.
    stubMatchMedia(true)
    const appearance = { default: 'light', allowToggle: true, respectSystemPreference: true }
    expect(initAppearance(appearance)).toBe('dark')
  })

  it('resolves system to light when the OS asks for light', () => {
    stubMatchMedia(false)
    const appearance = { default: 'system', respectSystemPreference: true, schemes: ['light', 'dark'] }
    expect(initAppearance(appearance)).toBe('light')
  })

  it('survives localStorage throwing (Safari private mode)', () => {
    globalThis.localStorage = {
      getItem: () => {
        throw new Error('SecurityError')
      },
    }
    expect(() => initAppearance({ default: 'dark', allowToggle: true })).not.toThrow()
    expect(initAppearance({ default: 'dark', allowToggle: true })).toBe('dark')
  })

  it('survives a missing matchMedia', () => {
    globalThis.window = {}
    expect(initAppearance({ default: 'dark', respectSystemPreference: true })).toBe('dark')
  })
})

describe('initAppearance — what gets written to the document', () => {
  it('sets an explicit class in both directions', () => {
    // Merely removing scheme-dark is not enough: `default: system` themes emit
    // `@media (prefers-color-scheme: dark)` scoped to `:root:not(.scheme-light)`,
    // so forcing light on a dark OS needs scheme-light present.
    stubStorage({ 'uniweb-appearance': 'dark' })
    let classes = stubDocument()
    initAppearance({ default: 'light', allowToggle: true })
    expect(classes.has('scheme-dark')).toBe(true)
    expect(classes.has('scheme-light')).toBe(false)

    stubStorage({ 'uniweb-appearance': 'light' })
    classes = stubDocument()
    initAppearance({ default: 'dark', allowToggle: true })
    expect(classes.has('scheme-light')).toBe(true)
    expect(classes.has('scheme-dark')).toBe(false)
  })

  it('writes nothing when the theme declares no appearance', () => {
    const classes = stubDocument()
    expect(initAppearance(undefined)).toBeNull()
    expect(initAppearance({})).toBeNull()
    expect(classes.size).toBe(0)
  })

  it('writes nothing for a light-only site, even on a dark OS', () => {
    // hasDarkScheme is false, so there is no `.scheme-dark` CSS to apply. We
    // never claim a scheme that has no matching rules.
    stubMatchMedia(true)
    const classes = stubDocument()
    const appearance = {
      default: 'light',
      allowToggle: false,
      respectSystemPreference: true,
      schemes: ['light'],
    }
    expect(initAppearance(appearance)).toBeNull()
    expect(classes.size).toBe(0)
  })
})

describe('initAppearance — printing', () => {
  // The window's print events: what each listener does when the browser fires it.
  function stubPrintEvents() {
    const listeners = {}
    globalThis.window.addEventListener = (type, listener) => {
      ;(listeners[type] ||= []).push(listener)
    }
    return { listeners, fire: (type) => (listeners[type] || []).forEach((listener) => listener()) }
  }

  it('prints a page in the dark scheme in the light one, and gives the dark back after', () => {
    stubStorage({ 'uniweb-appearance': 'dark' })
    const classes = stubDocument()
    const { fire } = stubPrintEvents()
    initAppearance({ default: 'light', allowToggle: true })
    expect(classes.has('scheme-dark')).toBe(true)

    fire('beforeprint')
    expect(classes.has('scheme-light')).toBe(true)
    expect(classes.has('scheme-dark')).toBe(false)

    fire('afterprint')
    expect(classes.has('scheme-dark')).toBe(true)
    expect(classes.has('scheme-light')).toBe(false)
    // The visitor's choice is the screen's: printing stored nothing.
    expect(localStorage.getItem('uniweb-appearance')).toBe('dark')
  })

  it('prints a dark default in light too, and a dark system’s page', () => {
    let classes = stubDocument()
    let { fire } = stubPrintEvents()
    initAppearance({ default: 'dark', allowToggle: false })
    fire('beforeprint')
    expect(classes.has('scheme-light')).toBe(true)
    fire('afterprint')
    expect(classes.has('scheme-dark')).toBe(true)

    stubMatchMedia(true)
    classes = stubDocument()
    ;({ fire } = stubPrintEvents())
    initAppearance({ default: 'system', allowToggle: false, respectSystemPreference: true })
    expect(classes.has('scheme-dark')).toBe(true)
    fire('beforeprint')
    // `scheme-light` present, so the theme's `:root:not(.scheme-light)` system rule leaves it too.
    expect(classes.has('scheme-light')).toBe(true)
    expect(classes.has('scheme-dark')).toBe(false)
  })

  it('gives the dark back after a print that announced itself twice', () => {
    stubStorage({ 'uniweb-appearance': 'dark' })
    const classes = stubDocument()
    const { fire } = stubPrintEvents()
    initAppearance({ default: 'light', allowToggle: true })
    fire('beforeprint')
    fire('beforeprint')
    fire('afterprint')
    fire('afterprint')
    expect(classes.has('scheme-dark')).toBe(true)
    expect(classes.has('scheme-light')).toBe(false)
  })

  it('leaves a page in the light scheme as it is', () => {
    const classes = stubDocument()
    const { fire } = stubPrintEvents()
    initAppearance({ default: 'light', allowToggle: true })
    fire('beforeprint')
    fire('afterprint')
    expect(classes.has('scheme-light')).toBe(true)
    expect(classes.has('scheme-dark')).toBe(false)
  })

  it('listens for nothing on a site that has no dark scheme', () => {
    const { listeners } = stubPrintEvents()
    initAppearance({ default: 'light', allowToggle: false, schemes: ['light'] })
    initAppearance(undefined)
    expect(listeners).toEqual({})
  })
})

describe('resolveAppearanceBoot', () => {
  it('is the single reader of respectSystemPreference', () => {
    expect(resolveAppearanceBoot({ allowToggle: true }).respectSystem).toBe(true)
    expect(resolveAppearanceBoot({ allowToggle: true, respectSystemPreference: true }).respectSystem).toBe(true)
    expect(resolveAppearanceBoot({ allowToggle: true, respectSystemPreference: false }).respectSystem).toBe(false)
  })

  it('gates on dark reachability', () => {
    expect(resolveAppearanceBoot(undefined)).toBeNull()
    expect(resolveAppearanceBoot({ default: 'light', schemes: ['light'] })).toBeNull()
    expect(resolveAppearanceBoot({ default: 'system' })).not.toBeNull()
    expect(resolveAppearanceBoot({ default: 'dark' })).not.toBeNull()
    expect(resolveAppearanceBoot({ allowToggle: true })).not.toBeNull()
    expect(resolveAppearanceBoot({ schemes: ['light', 'dark'] })).not.toBeNull()
  })

  it('collapses the declared default to light or dark', () => {
    expect(resolveAppearanceBoot({ default: 'dark' }).fallback).toBe('dark')
    expect(resolveAppearanceBoot({ default: 'system' }).fallback).toBe('light')
    expect(resolveAppearanceBoot({ allowToggle: true }).fallback).toBe('light')
  })
})

describe('renderAppearanceBootScript', () => {
  it('emits nothing when the site can never show dark', () => {
    expect(renderAppearanceBootScript(undefined)).toBe('')
    expect(renderAppearanceBootScript({ default: 'light', schemes: ['light'] })).toBe('')
    expect(renderAppearanceBootScript({ default: 'light', allowToggle: false })).toBe('')
  })

  it('emits an identified script when the site has dark', () => {
    const script = renderAppearanceBootScript({ allowToggle: true })
    expect(script).toContain('<script id="uniweb-appearance">')
    expect(script).toContain('scheme-dark')
    expect(script).toContain('uniweb-appearance')
  })

  it('interpolates only a boolean and a quoted scheme literal', () => {
    // Author-supplied theme.yml values must not be able to inject script.
    const script = renderAppearanceBootScript({
      allowToggle: true,
      default: '"); alert(1); //',
      respectSystemPreference: '"); alert(2); //',
    })
    expect(script).not.toContain('alert(')
    expect(script).toContain(')(true, "light", true)')
  })

  it('carries no free identifiers from module scope', () => {
    // The serialized function must be self-contained. If someone refactors a
    // constant or helper out of applyBootScheme, toString() would emit an
    // identifier that is undefined at first paint — and the failure only shows
    // up in a real browser, on a prerendered page, for a dark-mode visitor.
    const body = applyBootScheme.toString()
    for (const leaked of ['APPEARANCE_STORAGE_KEY', 'DARK_SCHEME_CLASS', 'LIGHT_SCHEME_CLASS', 'hasDarkScheme']) {
      expect(body).not.toContain(leaked)
    }
  })
})

describe('pageAppearance — what a page carries, prerendered or a shell', () => {
  // ⭐ The page is right before any script runs wherever every first visit gets one look, and the
  // script comes along only where the browser knows something the render doesn't. ⛔ Until
  // 2026-11-11 the page carried no class, so a site set to dark showed light where no script ran.
  it('writes a dark default, whatever the system says', () => {
    expect(pageAppearance({ default: 'dark', allowToggle: true }).scheme).toBe('dark')
    expect(pageAppearance({ default: 'dark' }).scheme).toBe('dark')
    expect(pageAppearance({ default: 'dark', respectSystemPreference: false }).scheme).toBe('dark')
  })

  it('writes the default of a site that does not follow the system', () => {
    expect(
      pageAppearance({ default: 'light', allowToggle: true, respectSystemPreference: false }).scheme
    ).toBe('light')
  })

  it('writes no class where the system decides, so a dark system keeps the CSS that follows it', () => {
    // `scheme-light` would switch off the `default: system` media block (`:root:not(.scheme-light)`).
    expect(pageAppearance({ default: 'system', allowToggle: true }).scheme).toBeNull()
    expect(pageAppearance({ default: 'system' }).scheme).toBeNull()
    expect(pageAppearance({ default: 'light', allowToggle: true }).scheme).toBeNull()
  })

  it('brings the script where the browser decides: a switch, or a system to follow', () => {
    for (const appearance of [
      { default: 'dark', allowToggle: true },
      { default: 'light', allowToggle: true, respectSystemPreference: false },
      { default: 'system' },
    ]) {
      expect(pageAppearance(appearance).script).toBe(renderAppearanceBootScript(appearance))
      expect(pageAppearance(appearance).script).toContain('<script id="uniweb-appearance">')
    }
  })

  it('leaves the script out where the class says everything', () => {
    expect(pageAppearance({ default: 'dark' }).script).toBe('')
    expect(pageAppearance({ default: 'dark', allowToggle: false, respectSystemPreference: false }).script).toBe('')
    expect(
      pageAppearance({ default: 'light', schemes: ['light', 'dark'], respectSystemPreference: false }).script
    ).toBe('')
  })

  it('carries nothing for a site that can never show dark', () => {
    expect(pageAppearance(undefined)).toEqual({ scheme: null, script: '' })
    expect(pageAppearance({ default: 'light', schemes: ['light'] })).toEqual({ scheme: null, script: '' })
  })

  // Its two promises, held against the browser's own resolver over every system and stored
  // choice: a written class is what every first visit gets, and a page left without the script
  // is one its browser could never change.
  const sites = [
    { default: 'dark', allowToggle: true },
    { default: 'dark' },
    { default: 'dark', allowToggle: false, respectSystemPreference: false },
    { default: 'light', allowToggle: true, respectSystemPreference: false },
    { default: 'light', schemes: ['light', 'dark'], respectSystemPreference: false },
    { default: 'light', allowToggle: true },
    { default: 'system', allowToggle: true },
    { default: 'system' },
  ]
  for (const appearance of sites) {
    it(`agrees with the browser for ${JSON.stringify(appearance)}`, () => {
      const { scheme, script } = pageAppearance(appearance)
      for (const prefersDark of [false, true]) {
        for (const stored of [{}, { 'uniweb-appearance': 'light' }, { 'uniweb-appearance': 'dark' }]) {
          stubStorage(stored)
          stubMatchMedia(prefersDark)
          stubDocument()
          const resolved = initAppearance(appearance)
          if (scheme && !stored['uniweb-appearance']) expect(resolved).toBe(scheme)
          if (!script) expect(resolved).toBe(scheme)
        }
      }
    })
  }
})

describe('writeSchemeClass', () => {
  it('adds the class to the html tag, beside its other attributes', () => {
    expect(writeSchemeClass('<!DOCTYPE html>\n<html lang="en">\n<head>', 'dark')).toBe(
      '<!DOCTYPE html>\n<html lang="en" class="scheme-dark">\n<head>'
    )
    expect(writeSchemeClass('<html><head>', 'light')).toBe('<html class="scheme-light"><head>')
  })

  it('replaces a scheme class the tag held, and keeps every other class', () => {
    expect(writeSchemeClass('<html class="a scheme-light b" lang="en">', 'dark')).toBe(
      '<html class="a b scheme-dark" lang="en">'
    )
    expect(writeSchemeClass("<html class='x'>", 'dark')).toBe('<html class="x scheme-dark">')
  })

  it('is idempotent', () => {
    const once = writeSchemeClass('<html lang="en">', 'dark')
    expect(writeSchemeClass(once, 'dark')).toBe(once)
  })

  it('leaves the page alone with no scheme, and touches only the html tag', () => {
    expect(writeSchemeClass('<html lang="en">', null)).toBe('<html lang="en">')
    expect(writeSchemeClass('<html lang="en"><body><p>&lt;html&gt;</p><htmlish></body>', 'dark')).toBe(
      '<html lang="en" class="scheme-dark"><body><p>&lt;html&gt;</p><htmlish></body>'
    )
  })
})

describe('writePageAppearance', () => {
  const SHELL = '<!DOCTYPE html>\n<html lang="en">\n<head>\n<title>t</title>\n</head>\n<body><div id="root"></div></body>\n</html>'

  it('writes the class and the script for a dark site with a switch', () => {
    const html = writePageAppearance(SHELL, { default: 'dark', allowToggle: true })
    expect(html).toContain('<html lang="en" class="scheme-dark">')
    expect(html.match(/id="uniweb-appearance"/g)).toHaveLength(1)
    expect(html.indexOf('id="uniweb-appearance"')).toBeLessThan(html.indexOf('</head>'))
  })

  it('writes the class alone where the browser can change nothing', () => {
    const html = writePageAppearance(SHELL, { default: 'dark' })
    expect(html).toContain('<html lang="en" class="scheme-dark">')
    expect(html).not.toContain('id="uniweb-appearance"')
  })

  it('writes the script alone where the system decides', () => {
    const html = writePageAppearance(SHELL, { default: 'system' })
    expect(html).toContain('<html lang="en">')
    expect(html).toContain('id="uniweb-appearance"')
  })

  it('leaves a light-only page as it was', () => {
    expect(writePageAppearance(SHELL, { default: 'light', schemes: ['light'] })).toBe(SHELL)
    expect(writePageAppearance(SHELL, undefined)).toBe(SHELL)
  })

  it('is idempotent, as a prerendered page written into a shell that has both', () => {
    const appearance = { default: 'dark', allowToggle: true }
    const once = writePageAppearance(SHELL, appearance)
    expect(writePageAppearance(once, appearance)).toBe(once)
  })
})

describe('the serialized script and the direct call agree', () => {
  // The whole reason renderAppearanceBootScript serializes applyBootScheme
  // instead of hand-writing an inline script: the pre-paint path and the SPA
  // boot path must resolve identically, or a prerendered page flashes one scheme
  // and settles on the other. This executes the emitted script for real and
  // compares it against initAppearance() under the same conditions.
  const scenarios = [
    ['system default, dark OS, no stored choice', { default: 'system', allowToggle: true }, true, {}],
    ['system default, light OS, no stored choice', { default: 'system', allowToggle: true }, false, {}],
    ['stored light beats a dark OS', { default: 'system', allowToggle: true }, true, { 'uniweb-appearance': 'light' }],
    ['stored dark beats a light default', { default: 'light', allowToggle: true }, false, { 'uniweb-appearance': 'dark' }],
    ['dark default, light OS', { default: 'dark', allowToggle: true }, false, {}],
    ['system ignored when opted out', { default: 'light', allowToggle: true, respectSystemPreference: false }, true, {}],
    ['respectSystemPreference unset on a dark OS', { default: 'light', allowToggle: true }, true, {}],
  ]

  for (const [label, appearance, prefersDark, stored] of scenarios) {
    it(label, () => {
      // Direct call (SPA boot)
      stubStorage(stored)
      stubMatchMedia(prefersDark)
      const directClasses = stubDocument()
      const direct = initAppearance(appearance)

      // Serialized call (pre-paint script in prerendered HTML)
      stubStorage(stored)
      stubMatchMedia(prefersDark)
      const scriptClasses = stubDocument()
      const script = renderAppearanceBootScript(appearance)
      const expr = script.replace(/^<script id="uniweb-appearance">/, '').replace(/<\/script>$/, '')
      // eslint-disable-next-line no-eval
      const serialized = (0, eval)(expr)

      expect(serialized).toBe(direct)
      expect([...scriptClasses].sort()).toEqual([...directClasses].sort())
    })
  }
})
