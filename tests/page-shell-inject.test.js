import { describe, it, expect } from 'vitest'
import { injectPageContent } from '../src/ssr-renderer.js'
import { pageShell } from '@uniweb/core/page-shell'

/**
 * The shell a host serves (`pageShell`) is what an isolate renders into (`createPageRenderer` →
 * `injectPageContent`), so the render must find in it what it fills: an empty `#root`, a
 * `<title>`, a `</head>` — and must leave `__DATA__` parsing. Each half is tested in its own
 * package; this is the join.
 */
const shell = pageShell({
  content: {
    config: { name: 'Uniweb', activeLocale: 'en', base: '/' },
    pages: [{ route: '/about', sections: [{ text: 'see <!-- this --> and </script>' }] }],
  },
  route: '/about',
  foundation: { url: 'https://assets.test/f/1.0.0/entry.js' },
  runtime: { base: 'https://cdn.test/runtime/1.1.15/', manifest: { entry: 'assets/index.js', preloads: [], importMap: {} } },
})

const page = {
  route: '/about',
  title: 'About',
  description: 'Who we are.',
  website: { name: 'Uniweb', themeData: { css: ':root{--x:1}' } },
}

describe('injectPageContent renders into pageShell', () => {
  const html = injectPageContent(shell, '<h1>About</h1>', page, {})

  it('fills the root and titles the page', () => {
    expect(html).toContain('<div id="root"><h1>About</h1></div>')
    expect(html).toMatch(/<title>About[^<]*<\/title>/)
    expect(html).toContain('<meta name="description" content="Who we are.">')
    expect(html).toContain('<style id="uniweb-theme">')
  })

  it("writes a dark site's scheme on the shell's <html>, and the script only with a switch", () => {
    const withLook = (appearance) =>
      injectPageContent(shell, '<h1>About</h1>', { ...page, website: { ...page.website, themeData: { ...page.website.themeData, appearance } } }, {})

    const withSwitch = withLook({ default: 'dark', allowToggle: true })
    expect(withSwitch).toContain('<html lang="en" class="scheme-dark">')
    expect(withSwitch.match(/id="uniweb-appearance"/g)).toHaveLength(1)

    const alwaysDark = withLook({ default: 'dark' })
    expect(alwaysDark).toContain('<html lang="en" class="scheme-dark">')
    expect(alwaysDark).not.toContain('id="uniweb-appearance"')

    // A site with no appearance keeps its tag as the shell wrote it.
    expect(html).toContain('<html lang="en">')
    expect(html).not.toContain('id="uniweb-appearance"')
  })

  it('carries the script that holds a form sent too early, on a page with a form alone', () => {
    const withForm = injectPageContent(shell, '<main><form><button>Send</button></form></main>', page, {})
    const head = withForm.slice(0, withForm.indexOf('</head>'))

    expect(head.match(/id="uniweb-sent"/g)).toHaveLength(1)
    expect(html).not.toContain('id="uniweb-sent"')
  })

  // A site's own foundation has its stylesheet in the shell. An extension's came with the runtime, so
  // until the page started its sections had only the classes both foundations use.
  it("⭐ links each extension's stylesheet, after the foundation's, once", () => {
    const withExtensions = (extensions, into = shell) => {
      const drawn = injectPageContent(into, '<h1>About</h1>', { ...page, website: { ...page.website, config: { extensions } } }, {})
      return { drawn, sheets: [...drawn.slice(0, drawn.indexOf('</head>')).matchAll(/<link rel="stylesheet" href="([^"]*)">/g)].map((m) => m[1]) }
    }
    const own = 'https://assets.test/f/1.0.0/assets/style.css'
    const { drawn, sheets } = withExtensions(['/effects/entry.js', 'https://cdn.test/charts/entry.js', { url: '/old/foundation.js', cssUrl: '/old/a&b.css' }])
    expect(sheets).toEqual([own, '/effects/assets/style.css', 'https://cdn.test/charts/assets/style.css', '/old/a&amp;b.css'])
    // Drawn into a page that has them, as a host's cached shell may.
    expect(withExtensions(['/effects/entry.js'], drawn).sheets).toEqual(sheets)
    // One with no stylesheet to its name, and a name that isn't an address yet.
    expect(withExtensions([{ url: '/bare/entry.js' }, 'effects']).sheets).toEqual([own])
    // CONTROL — a site without extensions.
    expect(withExtensions(undefined).sheets).toEqual([own])
  })

  it('leaves __DATA__ whole and parsing', () => {
    const data = JSON.parse(html.match(/<script id="__DATA__" type="application\/json">([\s\S]*?)<\/script>/)[1])
    expect(data.content.pages[0].sections[0].text).toBe('see <!-- this --> and </script>')
    expect(data.foundation.cssUrl).toBe('https://assets.test/f/1.0.0/assets/style.css')
  })
})
