/**
 * A visit that STARTS on a parametric page with nothing prerendered asks for the page's own record,
 * as a navigation does (`navigation.js`) and as a host's data step does before it prerenders
 * (`load-page-data.js`): the record names the page and says whether it exists at all.
 *
 * ⛔ Until 2026-12-14 nothing at that start asked it. Only the sections' questions were answered,
 * and where every section took the record whole from the records service, no answer was the one
 * the page names itself from (its brief, `Website#_createDynamicPage`). The page kept its
 * template's title for the whole visit, claimed no not-found, and was made again on every render.
 * Measured on a site served by a backend with no prerender in front of it.
 *
 * PageRenderer is a React component wired to react-router, so rather than mount it, the second
 * part reads the component, as `rewrite-no-reload-loop.test.js` does, so a revert fails.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Website } from '@uniweb/core'
import { deriveCacheKey } from '@uniweb/core/datastore'
import { resolveFetchConfigs } from '@uniweb/core/fetch-config'
import { buildDetailConfig } from '@uniweb/core/detail-url'

const SERVICES = { records: '/_records/ask/{locale}' }
const QUERIES = { places: { schema: '@x/place' } }
const FETCH = { query: 'places', as: 'places' }

// A record as the records service answers it: its brief by default, its sections when asked whole.
const BRIEF = { $name: 'cathedral', name: 'The Cathedral', summary: 'Ninety steps' }
const WHOLE = { $name: 'cathedral', brief: { name: 'The Cathedral', summary: 'Ninety steps' }, body: { text: 'All of it' } }

function site() {
  const asked = []
  const website = new Website({
    content: {
      config: { name: 'T', defaultLanguage: 'en', services: SERVICES, queries: QUERIES },
      theme: {},
      pages: [
        { route: '/', isIndex: true, title: 'Home', sections: [] },
        { route: '/places', title: 'Places', sections: [], fetch: FETCH },
        { route: '/places/:slug', isDynamic: true, paramName: 'slug', title: 'Place', sections: [] },
      ],
    },
    defaultFetcher: {
      resolve: async (request) => {
        asked.push(request)
        const match = request.narrow?.match?.$name
        const found = match === 'cathedral' ? [request.whole ? WHOLE : BRIEF] : []
        return { data: found, ...(request.whole ? { meta: { whole: true } } : {}) }
      },
    },
  })
  return { website, asked }
}

/** What a section that takes the record whole has the store write: the record's whole answer. */
function sectionsAnswered(website, slug) {
  const cfg = resolveFetchConfigs([FETCH], {
    services: SERVICES, queries: QUERIES,
    locale: website.getActiveLocale(), defaultLocale: website.getDefaultLocale(),
  }).get('places')
  const whole = buildDetailConfig(cfg, { paramName: 'slug', paramValue: slug }, { whole: true })
  website.dataStore.set(deriveCacheKey(whole), { data: slug === 'cathedral' ? [WHOLE] : [], meta: { whole: true } })
}

describe('the page\'s own record, asked where a visit starts', () => {
  it('the sections\' whole answer alone does not name the page', () => {
    const { website } = site()
    sectionsAnswered(website, 'cathedral')
    expect(website.getPage('/places/cathedral').title).toBe('Place')
  })

  it('⭐ asked, the record names the page, and the page is kept', async () => {
    const { website, asked } = site()
    sectionsAnswered(website, 'cathedral')
    await website.entityStore.fetchPageRecord(website.getPage('/places/cathedral'))
    // the brief question, the one the page names itself from
    expect(asked.map((r) => !!r.whole)).toEqual([false])
    const page = website.getPage('/places/cathedral')
    expect(page.title).toBe('The Cathedral')
    expect(website.getPage('/places/cathedral')).toBe(page)
  })

  it('⭐ and a record the set does not hold is a not-found', async () => {
    const { website } = site()
    sectionsAnswered(website, 'nowhere')
    await website.entityStore.fetchPageRecord(website.getPage('/places/nowhere'))
    const page = website.getPage('/places/nowhere')
    expect(page.notFound).toBe(true)
    expect(page.title).toBe('Not found')
  })

  it('CONTROL — held already, it asks nothing', async () => {
    const { website, asked } = site()
    await website.entityStore.fetchPageRecord(website.getPage('/places/cathedral'))
    asked.length = 0
    await website.entityStore.fetchPageRecord(website.getPage('/places/cathedral'))
    expect(asked).toEqual([])
  })
})

describe('PageRenderer asks it while the page waits for its record', () => {
  const source = readFileSync(fileURLToPath(new URL('../src/components/PageRenderer.jsx', import.meta.url)), 'utf8')

  it('in the effect that re-renders the page once its record arrives, for each route', () => {
    const effect = source.match(/useEffect\(\(\) => \{\s*if \(!isDynamicPending[\s\S]*?\}, \[([^\]]*)\]\)/)
    expect(effect).not.toBeNull()
    expect(effect[0]).toMatch(/website\.entityStore\?\.fetchPageRecord\(page\)\.catch\(/)
    expect(effect[0]).toMatch(/website\.dataStore\.subscribe\(forceUpdate\)/)
    expect(effect[1]).toMatch(/location\.pathname/)
  })
})
