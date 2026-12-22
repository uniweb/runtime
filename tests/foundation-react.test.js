/**
 * The React a server hands a foundation (`src/foundation-react.js`): React's own, except that a
 * component loaded with `lazy` is drawn by the browser alone, so a page's HTML holds its `fallback`
 * whatever the process drew before it.
 *
 * ⛔ Until 2026-12-22 the first page to draw one held the fallback and every later page the component,
 * and an address below an app's page was answered as found, then as not found.
 */
import { describe, it, expect } from 'vitest'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as React from 'react'
import * as FoundationReact from '../src/foundation-react.js'
import { initPrerender } from '../src/ssr-renderer.js'
import { createPageRenderer } from '../src/page-renderer.js'
import { BRIDGES } from '../build-worker.js'

const SHELL = '<!DOCTYPE html><html><head></head><body><div id="root"></div></body></html>'

const content = () => ({
  config: { name: 'T', defaultLanguage: 'en' },
  theme: {},
  pages: [
    { route: '/', isIndex: true, title: 'Home', sections: [{ type: 'Members', content: {} }] },
    { route: '/members', title: 'Members', subroutes: true, sections: [{ type: 'Members', content: {} }] },
  ],
})

// The app of a site's members: a module of its own, which says an address it doesn't have names nothing.
function App() {
  const routing = globalThis.uniweb.routingComponents
  if (routing.useLocation().pathname === '/members/nothing') routing.notFound?.()
  return React.createElement('p', null, 'the app')
}

/** A foundation whose one section loads the app with the `lazy` of the React it was handed. */
function foundationWith({ createElement, lazy, Suspense }) {
  let loads = 0
  const Lazy = lazy(async () => {
    loads++
    return { default: App }
  })
  const Members = () => createElement(Suspense, { fallback: createElement('p', null, 'loading') }, createElement(Lazy))
  return { foundation: { default: { meta: { Members: {} } }, Members }, loads: () => loads }
}

/** What each address says, drawn twice over in one process, as a host draws one visit after another. */
async function drawnTwice(foundation) {
  const drawn = []
  for (let visit = 0; visit < 2; visit++) {
    const { activeWebsite: website } = initPrerender(content(), foundation, [])
    const renderer = createPageRenderer({ website, shell: SHELL })
    for (const path of ['/members', '/members/nothing']) {
      const { outcome, html } = renderer.render(path)
      drawn.push({ outcome, holds: html.includes('the app') ? 'the app' : 'loading', html })
    }
    await new Promise((resolve) => setTimeout(resolve))
  }
  return drawn
}

describe('a component loaded with lazy, on a server', () => {
  it('⭐ is its fallback on every page, whatever was drawn before', async () => {
    const { foundation, loads } = foundationWith(FoundationReact)
    const drawn = await drawnTwice(foundation)
    expect(drawn.map((d) => d.holds)).toEqual(['loading', 'loading', 'loading', 'loading'])
    expect(drawn.map((d) => d.outcome)).toEqual(['rendered', 'rendered', 'rendered', 'rendered'])
    expect(loads(), 'the server asked for a module it never waits for').toBe(0)
  })

  it('and the same by `React.lazy`', async () => {
    const { foundation } = foundationWith(FoundationReact.default)
    expect((await drawnTwice(foundation)).map((d) => d.holds)).toEqual(['loading', 'loading', 'loading', 'loading'])
  })

  it('CONTROL — with React’s own, a page depends on what was drawn before it', async () => {
    const { foundation } = foundationWith(React)
    const drawn = await drawnTwice(foundation)
    expect(drawn.map((d) => d.holds)).toEqual(['loading', 'loading', 'the app', 'the app'])
    expect(drawn.map((d) => d.outcome)).toEqual(['rendered', 'rendered', 'rendered', 'notFound'])
  })

  it('⭐ the HTML holds none of React’s development notes, which name the builder’s files', async () => {
    const { foundation } = foundationWith(FoundationReact)
    const [{ html }] = await drawnTwice(foundation)
    expect(html).toContain('<!--$!--><p>loading</p><!--/$-->')
    expect(html).not.toMatch(/data-msg|data-cstck|file:\/\//)
  })
})

describe('everything else of it', () => {
  it('is React’s own, by the same names', () => {
    const names = Object.keys(React).filter((name) => name !== 'default')
    expect(Object.keys(FoundationReact).filter((name) => name !== 'default').sort()).toEqual(names.sort())
    for (const name of names) if (name !== 'lazy') expect(FoundationReact[name], name).toBe(React[name])
    for (const name of Object.keys(React.default)) if (name !== 'lazy') expect(FoundationReact.default[name], name).toBe(React.default[name])
  })

  it('is what a host’s isolate answers `react` with', () => {
    const { from } = BRIDGES.find((bridge) => bridge.spec === 'react')
    // Read from the worker's entry, which `build-worker.js` writes into `dist/`.
    const file = fileURLToPath(new URL(from, new URL('../dist/', import.meta.url)))
    expect(file).toBe(fileURLToPath(new URL('../src/foundation-react.js', import.meta.url)))
    expect(existsSync(file)).toBe(true)
  })
})
