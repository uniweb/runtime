/**
 * A PAGE'S STRUCTURED DATA — what the site and the page are, as schema.org JSON-LD, for the
 * prerendered page's head (`writeHeadMeta`, `ssr-renderer.js`).
 *
 * What reads it is a crawler, a link preview or an assistant, each on the page a visit starts on,
 * which a static build and a host both prerender through `injectPageContent`. So this is written
 * there and nowhere else: imported by the SSR renderer alone, it adds nothing to the browser's
 * bundle. The browser removes the block once the visitor is on another page (`useHeadMeta`), so a
 * page never carries another's.
 *
 * ⭐ DERIVED, NEVER AUTHORED. It is made from what the page holds: the site's name, address and
 * language, the page's title, description and place in the site, and who the site is for
 * (`seo.publisher`), the one fact the content has no other home for [Diego, 2026-11-28], with the
 * organizations it belongs to (`memberOf`), which is how a network's site finds its members. What a
 * section shows — a question and its answer, an event — is the foundation's to state, with kit's
 * `<StructuredData>`, which points at these nodes by their `@id`s.
 *
 * A site whose address is unknown states nothing, as it states no canonical (`Page#getHeadMeta`).
 */

import { structuredDataIds } from '@uniweb/core'
import { absoluteUrl } from '@uniweb/core/site-address'

const CONTEXT = 'https://schema.org'

/** The home page's address in the site's default language. */
function homeUrl(website) {
  return website?.getPageUrl?.('/', website.siteDefaultLocale ?? website.defaultLocale) ?? null
}

/** An object without its empty fields, so the block states only what the site holds. */
function compact(node) {
  const out = {}
  for (const [key, value] of Object.entries(node)) {
    if (value === null || value === undefined || value === '') continue
    if (Array.isArray(value) && value.length === 0) continue
    out[key] = value
  }
  return out
}

/** The page's ancestors from the top, then itself: the trail a breadcrumb lists. */
function trail(page) {
  const pages = []
  for (let at = page; at; at = at.parent) pages.unshift(at)
  return pages
}

/**
 * The page's structured data: a `@graph` of the site, its publisher, the page and its breadcrumb.
 *
 * @param {Object} page - a Page, with its website
 * @returns {Object|null} the JSON-LD object, or null when the site's address is unknown
 */
export function pageStructuredData(page) {
  const website = page?.website
  const url = website?.getPageUrl?.(page)
  const home = homeUrl(website)
  if (!url || !home) return null
  const ids = structuredDataIds(website, page)
  const meta = typeof page.getHeadMeta === 'function' ? page.getHeadMeta() : {}
  const language = website.getActiveLocale?.() || null
  const publisher = website.seo?.publisher || null

  const graph = []
  graph.push(compact({
    '@type': 'WebSite',
    '@id': ids.site,
    url: home,
    name: website.name || null,
    inLanguage: language,
    publisher: publisher ? { '@id': ids.publisher } : null,
  }))
  if (publisher) {
    const logo = publisher.logo ? absoluteUrl(website.url, publisher.logo) || null : null
    const type = publisher.type || 'Organization'
    graph.push(compact({
      '@type': type,
      '@id': ids.publisher,
      name: publisher.name || website.name || null,
      url: home,
      [type === 'Person' ? 'image' : 'logo']: logo,
      sameAs: publisher.profiles,
      memberOf: publisher.memberOf?.map((one) => compact({ '@type': 'Organization', name: one.name, url: one.url })),
    }))
  }

  const isHome = page.getNavRoute?.() === '/'
  const steps = isHome ? [] : trail(page).filter((step) => step.getNavRoute?.() !== '/')
  const homePage = (website.pages || []).find((candidate) => candidate.getNavRoute?.() === '/')
  const breadcrumb = isHome
    ? null
    : [
        { name: homePage?.getLabel?.() || homePage?.getTitle?.() || website.name, item: home },
        ...steps.map((step) => ({ name: step.getLabel?.() || step.getTitle?.() || step.title, item: website.getPageUrl(step) })),
      ].filter((entry) => entry.name && entry.item)

  graph.push(compact({
    '@type': 'WebPage',
    '@id': ids.page,
    url,
    name: meta.title || null,
    description: meta.description || null,
    inLanguage: language,
    isPartOf: { '@id': ids.site },
    breadcrumb: breadcrumb?.length > 1 ? { '@id': `${url}#breadcrumb` } : null,
  }))
  if (breadcrumb?.length > 1) {
    graph.push({
      '@type': 'BreadcrumbList',
      '@id': `${url}#breadcrumb`,
      itemListElement: breadcrumb.map((entry, index) => ({ '@type': 'ListItem', position: index + 1, name: entry.name, item: entry.item })),
    })
  }
  return { '@context': CONTEXT, '@graph': graph }
}
