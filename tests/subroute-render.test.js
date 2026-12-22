/**
 * An address below a page that owns the path below it (`subroutes: true`), rendered for a visit's
 * first view.
 *
 * Such an address is that page in a state its code reads from the location, so the render is the
 * page at the address asked, never at its own route: a host hands `render()` the route
 * `resolveRoute` answered, and for a subroute that is the whole address
 * (`@uniweb/core/resolve-route`). The page's code may say a subroute names nothing, and the outcome
 * is then `notFound`, which a host sends with its not-found status, as for a missing record.
 *
 * ⛔ Until 2026-12-21 the location was the page's own route, so the first view drew the page's base
 * state at every address below it, and the browser then drew another.
 */
import { describe, it, expect } from 'vitest'
import React from 'react'
import { initPrerender } from '../src/ssr-renderer.js'
import { createPageRenderer } from '../src/page-renderer.js'

const SHELL = '<!DOCTYPE html><html><head></head><body><div id="root"></div></body></html>'

// A section that draws the address it reads, and says that any address but two names nothing, as
// kit's `Subroutes` does for a subroute none of its patterns names.
function Board() {
  const routing = globalThis.uniweb.routingComponents
  const { pathname } = routing.useLocation()
  if (pathname !== '/board' && pathname !== '/board/members') routing.notFound?.()
  return React.createElement('p', { 'data-at': pathname }, pathname)
}

const foundation = { default: { meta: { Board: {} } }, Board }

const content = () => ({
  config: { name: 'T', defaultLanguage: 'en' },
  theme: {},
  pages: [
    { route: '/', isIndex: true, title: 'Home', sections: [{ type: 'Board', content: {} }] },
    { route: '/board', title: 'Board', subroutes: true, sections: [{ type: 'Board', content: {} }] },
  ],
})

function renderer() {
  const website = initPrerender(content(), foundation, []).activeWebsite
  return createPageRenderer({ website, shell: SHELL })
}

describe('an address below a page that owns the path below it', () => {
  it('⭐ renders the page at that address: the location its code reads is its route and the subroute', () => {
    const r = renderer().render('/board/members')
    expect(r.outcome).toBe('rendered')
    expect(r.page.route).toBe('/board')
    expect(r.html).toContain('data-at="/board/members"')
  })

  it('⭐ its code saying the subroute names nothing makes the outcome notFound, with the page as it drew it', () => {
    const r = renderer().render('/board/nothing/here')
    expect(r.outcome).toBe('notFound')
    expect(r.page.route).toBe('/board')
    expect(r.html).toContain('data-at="/board/nothing/here"')
  })

  it('CONTROL — at a page’s own address its code cannot make it not found: the site names that page', () => {
    // The homepage's section says `/` names nothing; the page is the site's, so it renders.
    const r = renderer().render('/')
    expect(r.outcome).toBe('rendered')
    expect(r.html).toContain('data-at="/"')
  })

  it('CONTROL — each render reads its own address, never the one before it', () => {
    const render = renderer()
    expect(render.render('/board/nothing').outcome).toBe('notFound')
    const own = render.render('/board')
    expect(own.outcome).toBe('rendered')
    expect(own.html).toContain('data-at="/board"')
    const page = render.render(render.website.getPage('/board'))
    expect(page.outcome).toBe('rendered')
    expect(page.html).toContain('data-at="/board"')
  })
})
