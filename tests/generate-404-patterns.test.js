/**
 * The 404 shell's dynamic-route patterns — which routes get "clear #root and let
 * the SPA resolve this" treatment.
 *
 * ⛔ This filtered on `page.isDynamic` ALONE and had no test. A payload whose
 * producer marks only the bracket page — or no page at all — left every parametric
 * route out of the list, and the symptom is quiet: a cold hit on such a URL shows
 * the 404 body and never clears #root, so the SPA never takes over.
 *
 * ⭐ The rule now: a route carrying a `:` segment IS parametric, whoever did or did
 * not flag it. The flag is a producer's claim about the page; the route is the
 * thing itself.
 */
import { describe, it, expect } from 'vitest'
import { Website } from '@uniweb/core'
import { generate404Html } from '../src/ssr-renderer.js'

const SHELL = '<html><head></head><body><div id="root"></div></body></html>'

const build = (pages) => {
  const siteContent = {
    config: { base: '/', defaultLanguage: 'en', languages: ['en'] },
    pages,
  }
  const website = new Website({ content: siteContent })
  return generate404Html({ baseHtml: SHELL, website, siteContent }).html
}

describe('the 404 shell lists every parametric route', () => {
  it('⭐ an UNFLAGGED parametric route is listed — the producer need not claim it', () => {
    const html = build([
      { route: '/', title: 'Home', sections: [] },
      { route: '/blog/:slug', title: 'Post', sections: [] },          // no isDynamic
      { route: '/team/:slug/bio', title: 'Bio', sections: [] },       // nested, no isDynamic
    ])
    expect(html).toContain('blog')
    expect(html).toContain('team')
  })

  it('a flagged route is still listed — the flag remains sufficient', () => {
    const html = build([
      { route: '/', title: 'Home', sections: [] },
      { route: '/members/:slug/cv', title: 'CV', isDynamic: true, paramName: 'slug', sections: [] },
    ])
    expect(html).toContain('members')
  })

  it('CONTROL — a static route is NOT listed, or the script would clear #root for every 404', () => {
    const html = build([
      { route: '/', title: 'Home', sections: [] },
      { route: '/about-us-static', title: 'About', sections: [] },
    ])
    expect(html).not.toContain('about-us-static')
  })

  it('CONTROL — a catch-all is listed too', () => {
    const html = build([
      { route: '/', title: 'Home', sections: [] },
      { route: '/docs/:path*', title: 'Docs', sections: [] },
    ])
    expect(html).toContain('docs')
  })
})

describe('a 404 page that cannot render', () => {
  it('⛔ says why, rather than handing back an empty page as the 404 page', () => {
    const siteContent = {
      config: { base: '/', defaultLanguage: 'en', languages: ['en'] },
      pages: [{ route: '/', title: 'Home', sections: [] }],
      // Content promised and not there: the one failure that needs no foundation to make.
      notFound: { route: '/404', title: 'Not found', hasContent: true },
    }
    const { html, hasNotFoundPage, error } = generate404Html({ baseHtml: SHELL, website: new Website({ content: siteContent }), siteContent })
    expect(hasNotFoundPage).toBe(true)
    expect(error).toMatchObject({ type: 'content-not-loaded' })
    expect(html).toBe(SHELL)
  })

  it('CONTROL — a site with no 404 page of its own has no error', () => {
    const siteContent = { config: { base: '/' }, pages: [{ route: '/', title: 'Home', sections: [] }] }
    expect(generate404Html({ baseHtml: SHELL, website: new Website({ content: siteContent }), siteContent }).error).toBe(null)
  })
})

describe('the 404 shell lists the addresses below a page that owns the path below it', () => {
  const scriptOf = (html) => html.match(/<script>\(function\(\)\{var p=\[(.*?)\],r=/)?.[1] ?? ''
  const matches = (html, path) => {
    // The script's own patterns, run as the browser runs them.
    const patterns = eval(`[${scriptOf(html)}]`)
    return patterns.some((p) => p.test(path))
  }

  it('⭐ every address below the page, never the page itself, which has its own file', () => {
    const html = build([
      { route: '/', title: 'Home', sections: [] },
      { route: '/board', title: 'Board', subroutes: true, sections: [{ type: 'Board' }] },
    ])
    expect(matches(html, '/board/members/42')).toBe(true)
    expect(matches(html, '/board')).toBe(false)
    expect(matches(html, '/boardroom')).toBe(false)
  })

  it('at the root: every address but the root', () => {
    const html = build([{ route: '/', title: 'Home', subroutes: true, sections: [{ type: 'Board' }] }])
    expect(matches(html, '/members/42')).toBe(true)
    expect(matches(html, '/')).toBe(false)
  })

  it('a parametric page: the addresses below each of its pages', () => {
    const html = build([
      { route: '/', title: 'Home', sections: [] },
      { route: '/projects/:id', title: '[id]', isDynamic: true, subroutes: true, sections: [{ type: 'Project' }] },
    ])
    expect(matches(html, '/projects/7/files/a')).toBe(true)
    expect(matches(html, '/projects/7')).toBe(true) // its own pattern, as for any parametric page
    expect(matches(html, '/projects')).toBe(false)
  })

  it('CONTROL — a page that owns nothing below it adds nothing, and neither does a catch-all', () => {
    const html = build([
      { route: '/', title: 'Home', sections: [] },
      { route: '/board', title: 'Board', sections: [{ type: 'Board' }] },
    ])
    expect(scriptOf(html)).toBe('')
    const wiki = build([
      { route: '/', title: 'Home', sections: [] },
      { route: '/wiki/:path*', title: '[...path]', isDynamic: true, subroutes: true, sections: [{ type: 'Wiki' }] },
    ])
    expect(scriptOf(wiki).split('/,/').length).toBe(1)
  })
})
