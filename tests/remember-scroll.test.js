// @vitest-environment jsdom
/**
 * Where a page is scrolled to, across a reload under the dev server (`useRememberScroll`).
 *
 * `uniweb dev` loads the page again when content is saved, and the browser can't put the scroll back
 * itself: the page is drawn by its script, after the browser has tried. So the positions last across
 * the load, in the tab's storage, and only a reload reads them: a page opened by its address has the
 * same history key (`default`) as the one before it in the tab, and starts at its top.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const KEPT = 'uniweb:dev-scroll'
let root
let scrolls

/** A page load: the runtime's module runs, and the page is drawn under a router at its first entry. */
async function load(type) {
  vi.resetModules()
  performance.getEntriesByType = () => [{ type }]
  const { useRememberScroll } = await import('../src/hooks/useRememberScroll.js')
  const Page = () => (useRememberScroll(), null)
  root = createRoot(document.createElement('div'))
  await act(async () => root.render(React.createElement(MemoryRouter, null, React.createElement(Page))))
  // The scroll is put back in an animation frame, once the page is drawn.
  await new Promise((resolve) => setTimeout(resolve, 40))
}

const scrollTo = (y) => {
  window.scrollY = y
  window.dispatchEvent(new Event('scroll'))
}

beforeEach(() => {
  sessionStorage.clear()
  scrolls = []
  window.scrollY = 0
  window.scrollTo = (x, y) => {
    scrolls.push(y)
    window.scrollY = y
  }
  globalThis.uniweb = { activeWebsite: { activePage: null }, foundationConfig: {} }
})

afterEach(async () => {
  await act(async () => root.unmount())
  delete globalThis.uniweb
  delete performance.getEntriesByType
})

describe('the scroll position under the dev server', () => {
  it('is where it was after a reload', async () => {
    await load('navigate')
    scrollTo(420)
    window.dispatchEvent(new Event('pagehide'))
    await act(async () => root.unmount())

    window.scrollY = 0
    await load('reload')
    expect(window.scrollY).toBe(420)
  })

  it('is the top of a page opened by its address, whatever the page before it left', async () => {
    sessionStorage.setItem(KEPT, JSON.stringify([['default', 420]]))
    await load('navigate')
    expect(scrolls).toEqual([])
  })

  it('is the top where nothing was kept, or nothing that can be read', async () => {
    await load('reload')
    expect(scrolls).toEqual([])
    await act(async () => root.unmount())

    sessionStorage.setItem(KEPT, 'not what was kept')
    await load('reload')
    expect(scrolls).toEqual([])
  })
})
