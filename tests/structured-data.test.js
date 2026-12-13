/**
 * A page's structured data — what the site and the page are, as JSON-LD in the prerendered head
 * (`src/structured-data.js`, written by `writeHeadMeta`). Derived from what the page holds, with
 * `seo.publisher` the one fact the content has no other home for [Diego, 2026-11-28]; none where
 * the site's address is unknown; keyed by the page's canonical, which the browser compares to drop
 * the block once the visitor is on another page (`useHeadMeta`).
 */
import { describe, it, expect, vi, afterEach } from 'vitest'

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, useEffect: (effect) => { effect() }, useRef: (value) => ({ current: value }) }
})

import { Website, structuredDataIds } from '@uniweb/core'
import { pageStructuredData } from '../src/structured-data.js'
import { injectPageContent } from '../src/ssr-renderer.js'
import { useHeadMeta } from '../src/hooks/useHeadMeta.js'

const ADDRESS = 'https://calderbay.example/'
const SHELL = '<!doctype html><html><head><title>shell</title></head><body><div id="root"></div></body></html>'

function site(config = {}) {
  return new Website({
    content: {
      config: { name: 'Calder Bay Dental', defaultLanguage: 'en', ...config },
      theme: {},
      pages: [
        { route: '/', isIndex: true, title: 'Home', sections: [] },
        { route: '/services', title: 'Services', sections: [] },
        { route: '/services/cleaning', parent: '/services', title: 'Cleaning', description: 'Twice a year.', sections: [] },
      ],
    },
  })
}
const pageOf = (website, route) => website.pages.find((p) => p.route === route)
const nodes = (data, type) => data['@graph'].filter((node) => node['@type'] === type)

const PUBLISHER = { type: 'Dentist', logo: '/logo.png', profiles: ['https://www.instagram.com/calderbay', 'not a link'] }

describe('pageStructuredData', () => {
  it('the site, its publisher, the page and its breadcrumb, linked by @id on the site\'s address', () => {
    const website = site({ url: ADDRESS, seo: { publisher: PUBLISHER } })
    const data = pageStructuredData(pageOf(website, '/services/cleaning'))
    expect(data['@context']).toBe('https://schema.org')
    const [siteNode] = nodes(data, 'WebSite')
    expect(siteNode).toMatchObject({ '@id': `${ADDRESS}#website`, url: ADDRESS, name: 'Calder Bay Dental', inLanguage: 'en', publisher: { '@id': `${ADDRESS}#publisher` } })
    const [dentist] = nodes(data, 'Dentist')
    expect(dentist).toEqual({ '@type': 'Dentist', '@id': `${ADDRESS}#publisher`, name: 'Calder Bay Dental', url: ADDRESS, logo: `${ADDRESS}logo.png`, sameAs: ['https://www.instagram.com/calderbay'] })
    const [webPage] = nodes(data, 'WebPage')
    expect(webPage).toMatchObject({ name: 'Cleaning', description: 'Twice a year.', isPartOf: { '@id': `${ADDRESS}#website` } })
    const [crumbs] = nodes(data, 'BreadcrumbList')
    expect(crumbs.itemListElement.map((item) => item.name)).toEqual(['Home', 'Services', 'Cleaning'])
    expect(crumbs.itemListElement.map((item) => item.position)).toEqual([1, 2, 3])
  })

  it('the organizations the publisher belongs to, each by its address, its name or both', () => {
    const website = site({ url: ADDRESS, seo: { publisher: { ...PUBLISHER, memberOf: ['https://hub.example/', { name: 'Calder Bay Chamber' }] } } })
    const [dentist] = nodes(pageStructuredData(pageOf(website, '/')), 'Dentist')
    expect(dentist.memberOf).toEqual([
      { '@type': 'Organization', url: 'https://hub.example/' },
      { '@type': 'Organization', name: 'Calder Bay Chamber' },
    ])
  })

  it('no publisher states none: an Organization is not guessed', () => {
    const data = pageStructuredData(pageOf(site({ url: ADDRESS }), '/services'))
    expect(data['@graph'].map((node) => node['@type'])).toEqual(['WebSite', 'WebPage', 'BreadcrumbList'])
    expect(nodes(data, 'WebSite')[0]).not.toHaveProperty('publisher')
  })

  it('the home page has no breadcrumb', () => {
    const data = pageStructuredData(pageOf(site({ url: ADDRESS }), '/'))
    expect(nodes(data, 'BreadcrumbList')).toEqual([])
    expect(nodes(data, 'WebPage')[0]).not.toHaveProperty('breadcrumb')
  })

  it('a site whose address is unknown states nothing, as it states no canonical', () => {
    expect(pageStructuredData(pageOf(site(), '/services'))).toBeNull()
    expect(structuredDataIds(site(), null)).toEqual({ site: null, publisher: null, page: null })
  })
})

describe('in the prerendered head', () => {
  const block = (html) => html.match(/<script type="application\/ld\+json" data-uw-structured-data="([^"]*)">([\s\S]*?)<\/script>/)

  it('one block, keyed by the page\'s canonical, its text unable to end the script', () => {
    const website = site({ url: ADDRESS, name: 'Calder </script><script>alert(1)</script>' })
    const page = pageOf(website, '/services/cleaning')
    const html = injectPageContent(SHELL, '<p>x</p>', page)
    const [, key, json] = block(html)
    expect(key).toBe(page.getHeadMeta().canonical)
    expect(json).not.toMatch(/<\/script/i)
    expect(JSON.parse(json)['@graph'][0].name).toBe('Calder </script><script>alert(1)</script>')
    expect(html.match(/data-uw-structured-data/g)).toHaveLength(1)
  })

  it('a shell that carries one from another page keeps only this page\'s', () => {
    const website = site({ url: ADDRESS })
    const first = injectPageContent(SHELL, '', pageOf(website, '/'))
    const second = injectPageContent(first, '', pageOf(website, '/services'))
    expect(second.match(/data-uw-structured-data/g)).toHaveLength(1)
    expect(block(second)[1]).toBe(pageOf(website, '/services').getHeadMeta().canonical)
  })

  it('none where the address is unknown', () => {
    expect(injectPageContent(SHELL, '', pageOf(site(), '/services'))).not.toContain('application/ld+json')
  })
})

describe('in the browser', () => {
  const realDocument = globalThis.document
  afterEach(() => { globalThis.document = realDocument })

  it('the block stays on its own page and goes once the visitor is on another', () => {
    const blocks = [{ key: `${ADDRESS}services`, removed: false }]
    globalThis.document = {
      title: '',
      querySelector: () => null,
      querySelectorAll: (selector) =>
        selector === 'script[data-uw-structured-data]'
          ? blocks.filter((b) => !b.removed).map((b) => ({ getAttribute: () => b.key, remove: () => { b.removed = true } }))
          : [],
      createElement: () => ({ setAttribute() {}, remove() {} }),
      head: { appendChild() {} },
    }
    useHeadMeta({ title: 'Services', canonical: `${ADDRESS}services` })
    expect(blocks[0].removed).toBe(false)
    useHeadMeta({ title: 'Cleaning', canonical: `${ADDRESS}services/cleaning` })
    expect(blocks[0].removed).toBe(true)
  })
})
