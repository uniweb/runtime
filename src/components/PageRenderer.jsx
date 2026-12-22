/**
 * PageRenderer
 *
 * Renders a page using the Layout component for proper orchestration
 * of header, body, footer, and panel areas.
 * Manages head meta tags for SEO and social sharing.
 */

import React, { useMemo, useEffect, useLayoutEffect, useReducer } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import BlockRenderer from './BlockRenderer.jsx'
import Layout from './Layout.jsx'
import { useHeadMeta } from '../hooks/useHeadMeta.js'
import { useSectionViews } from '../hooks/useSectionViews.js'
import { pageCommitted } from '../navigation.js'
import { pageOverrideCSS, writePageOverrides } from '../page-overrides.js'
import { carryQuery } from '@uniweb/core/resolve-route'
import { Default404 } from '../default-404.js'

/**
 * ChildBlocks - renders child blocks of a block
 * Exposed for use by foundation components via @uniweb/kit
 *
 * By default, renders each child as a bare component (no wrapper element,
 * no context classes, no background). This is the common case for grid cells,
 * tab panels, carousel slides, and inline children.
 *
 * Pass `wrapAs` to opt into full section treatment (wrapper element, context
 * classes, background, section ID) — rare, for independent nested sections.
 *
 * @param {Object} props
 * @param {Block[]} props.blocks - Explicit array of blocks to render
 * @param {Block} props.from - Parent block to extract childBlocks from (convenience shorthand)
 * @param {string} [props.wrapAs] - Wrapper element tag for section treatment ('div', 'article', etc.)
 *
 * @example
 * // Bare rendering (default) — grid cells, tabs, inline children
 * <ChildBlocks from={block} />
 *
 * @example
 * // Section treatment — each child gets its own wrapper, context, background
 * <ChildBlocks from={block} wrapAs="div" />
 */
export function ChildBlocks({ blocks, from, wrapAs }) {
  const blockList = blocks || from?.childBlocks || []

  return blockList.map((childBlock, index) => (
    <React.Fragment key={childBlock.id || index}>
      <BlockRenderer block={childBlock} as={wrapAs || null} stickySelf={wrapAs ? 'child' : false} />
    </React.Fragment>
  ))
}

/**
 * The page's section overrides — its component vars and its sections' `theme:` maps — as one
 * stylesheet in <head>, after the theme's, outside the React root (`page-overrides.js`).
 *
 * ⭐ Built from the page's blocks set up first, so the page's first render in the browser has them,
 * as the prerendered page does: `Layout` sets the blocks up only after this has rendered.
 * ⭐ Written in a layout effect: before the browser paints the page, and before a view transition
 * captures it, from `pageCommitted` in PageRenderer's own layout effect, which runs after this
 * child's. At the first commit it takes over the stylesheet the prerender wrote.
 */
function SectionOverrideStyles({ page, appearance }) {
  const css = useMemo(() => (page ? pageOverrideCSS(page, appearance) : ''), [page, appearance])

  useLayoutEffect(() => writePageOverrides(document, css), [css])
  useLayoutEffect(() => () => writePageOverrides(document, ''), [])

  return null
}

/**
 * PageRenderer component
 *
 * Renders the current page using the Layout system which supports:
 * - Header, body, footer areas
 * - Left and right panels
 * - Foundation-provided custom layouts
 * - Per-page layout preferences
 */
export default function PageRenderer() {
  const location = useLocation()
  const uniweb = globalThis.uniweb
  const website = uniweb?.activeWebsite
  const siteName = website?.name || ''

  // Force re-render counter — incremented by DataStore listener below
  const [, forceUpdate] = useReducer((x) => x + 1, 0)

  // ⭐ WHAT THE URL NAMES — `Website#resolveRoute`, the one rule every lane calls
  // (`@uniweb/core/resolve-route`): a page, a redirect, a page served from elsewhere, or
  // nothing. Resolved synchronously (not in an effect), and the page drawn made active below,
  // so child components like Header see it during the same render cycle.
  const navigate = useNavigate()

  const resolution = website?.resolveRoute?.(location.pathname) ?? null
  let page = resolution && resolution.kind !== 'notFound' ? resolution.page : null

  // ─── Content loading (split page content) ───
  // On first load, the current page's sections are pre-embedded → contentReady = true.
  // On SPA navigation to an unvisited page → contentReady = false → fetch → re-render.
  const contentReady = !page || !page.hasContent() || page.isContentLoaded()

  useEffect(() => {
    if (contentReady) return
    page.loadContent().then(() => forceUpdate())
  }, [page, contentReady])

  // Report which sections a visitor reached, on pages that opted in with
  // `trackSections`. Safe to call unconditionally: with no opted-in page the
  // observer module is never even downloaded.
  //
  // ⛔ It lives HERE rather than in WebsiteRenderer because it must wait for
  // `contentReady`. In split mode a page's sections arrive after the first
  // render, and an observer armed before them finds no elements and reports
  // nothing — a silent undercount, since a section that reported zero looks
  // exactly like one nobody scrolled to. WebsiteRenderer does not re-render
  // when content lands; this component does, which is what makes the effect
  // able to key on it.
  useSectionViews(contentReady)

  // ─── Compute navigation targets (before hooks, no early returns) ───

  // The redirect the URL names, as the resolver gives it: an author's `redirect:` — a page of the
  // site as THIS locale shows it, anything else as written; a page with no content to its first
  // descendant with content, in this locale too (the decision canonical, the destination localized —
  // `localeUrl`, the language switcher's rule); or the locale served unprefixed, asked for with its
  // prefix, to the path without it.
  // ⛔ This component worked the first two out for itself until 2026-09-30, and the static build
  // and every host each had a copy.
  const redirectLocation = resolution?.kind === 'redirect' ? resolution.location : null

  // ⭐ A page served from elsewhere (`rewrite:`) is the HOST's to proxy, before the app loads.
  // Reached by in-app navigation, it is loaded for real so the host can. Reached as the document's
  // own first load (`location.key === 'default'`), the host served the app instead — it does not
  // proxy — so there is no page here: the not-found page, as a static build emits none for it.
  // ⛔ Until 2026-09-30 both reloaded, and on a host that does not proxy that reload never ended.
  const isRewrite = resolution?.kind === 'rewrite'
  const rewriteNotProxied = isRewrite && location.key === 'default'

  // If no page found, try the 404 page (do NOT fall back to activePage/homepage)
  const isNotFound = (!page && !redirectLocation) || rewriteNotProxied
  if (isNotFound) {
    page = website?.getNotFoundPage?.() || null
  }

  // ⭐ THE PAGE DRAWN IS THE ACTIVE ONE, by the Page itself, as the prerender makes it
  // (`renderPage`): a header reading its next block, the language switcher, page state and a
  // contents rail all read the page on screen, the not-found page included. ⛔ Until 2026-11-06 it
  // was made active by the URL, so the not-found page drew with another page active, and a
  // parametric page whose records were not held yet was looked up anew, another Page than this one.
  if (page && website) website.setActivePage(page)

  // Head metadata — compute for all cases (redirect pages get a fallback)
  const headMeta = page?.getHeadMeta?.() || {
    title: isNotFound ? 'Page Not Found' : (page?.title || 'Website'),
    description: page?.description || ''
  }

  // ─── All hooks called unconditionally (React rules of hooks) ───

  useEffect(() => {
    if (!redirectLocation) return
    // ⭐ The query and fragment the visitor arrived with ride along, unless the destination names
    // its own — a token a site's backend mails to the root (`/?verify=…`) reaches the page the root
    // sends them to — and never onto another origin (`carryQuery`). ⛔ Until 2026-10-11 they were
    // dropped here, before any code could read them.
    const to = carryQuery(redirectLocation, { search: location.search, hash: location.hash }, window.location.origin)
    // A URL with a scheme leaves the app — another site, or a locale's own domain.
    if (/^[a-z][a-z0-9+.-]*:/i.test(to)) {
      window.location.replace(to)
    } else {
      navigate(to, { replace: true })
    }
  }, [redirectLocation, location.search, location.hash, navigate])

  useHeadMeta(headMeta, { siteName })

  // ⭐ The DOM holds the page the router committed, and the browser has not painted it yet. A view
  // transition waiting on the navigation may capture it now (`navigation.js`).
  useLayoutEffect(() => { pageCommitted() }, [location])

  // For dynamic pages created before collection data was available (hard reload),
  // the page title starts as the template name (e.g. '[id]'). Subscribe to
  // DataStore updates so we re-render once the collection loads — _createDynamicPage
  // then runs again with fresh data and sets the correct title/notFound state.
  //
  // ⭐ And ask for the page's own record, which names it, as a navigation does (`navigation.js`)
  // and as a host's data step does before it prerenders (`load-page-data.js`). Held already, it
  // costs no request. ⛔ Until 2026-12-14 nothing here asked it, so a visit that started on such a
  // page with nothing prerendered had only its sections' questions answered; where they took the
  // record whole from the records service, none was the one the page names itself from, and the
  // page kept the template's title, never claimed a not-found, and was made again on every render.
  // ⭐ Held by the page's own route, as `Website#_pageFor` keeps it: the route its record names, with
  // no locale prefix and no subroute below it. ⛔ Until 2026-12-21 this asked by the address, so on a
  // prefixed locale a record page was never found held, and stayed subscribed to the store below.
  const isDynamicPending = !!(page?.dynamicContext && !website?._dynamicPageCache?.has(page.route))
  useEffect(() => {
    if (!isDynamicPending || !website?.dataStore) return
    website.entityStore?.fetchPageRecord(page).catch(() => {})
    return website.dataStore.subscribe(forceUpdate)
  }, [isDynamicPending, website, location.pathname])

  // ─── Early returns (after all hooks) ───

  if (redirectLocation) return null

  // An in-app navigation to a rewrite route: load it for real, so a host that proxies can.
  if (isRewrite && !rewriteNotProxied) {
    window.location.reload()
    return null
  }

  if (!page) {
    // No page and no 404 page defined - show shared fallback + dev debug info
    const requestedPath = location.pathname
    const isDev = import.meta.env?.DEV
    return (
      <>
        <Default404 />
        {isDev && (
          <div style={{ marginTop: '0', padding: '1rem', background: '#f1f5f9', borderRadius: '0.5rem', textAlign: 'left', maxWidth: '32rem', margin: '0 auto' }}>
            <p style={{ fontWeight: '600', color: '#475569', marginBottom: '0.5rem' }}>Debug info</p>
            <p style={{ fontSize: '0.875rem', color: '#64748b' }}>Path: {requestedPath}</p>
            <p style={{ fontSize: '0.875rem', color: '#64748b' }}>Locale: {website?.getActiveLocale?.() || 'unknown'}</p>
            <p style={{ fontSize: '0.875rem', color: '#64748b' }}>Known routes: {website?.pageRoutes?.join(', ') || 'none'}</p>
            <p style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: '0.5rem' }}>Tip: Create a pages/404/ folder with a page.yml and content to customize this page.</p>
          </div>
        )}
      </>
    )
  }

  // Wait for content before rendering blocks (split page content); nothing renders until the
  // sections arrive. An in-app navigation waits for them before it reaches here
  // (`navigation.js`), so this is the fallback: content slower than that wait, or a navigation made
  // around the runtime's. Not at boot — the page a visit starts on carries its own sections
  // (`splitPageSections`) — and never over the prerendered HTML: the browser's first commit
  // replaces it (`createRoot`, index.jsx).
  if (!contentReady) return null

  const appearance = website?.themeData?.appearance

  // Use Layout component for proper orchestration
  return (
    <>
      <SectionOverrideStyles page={page} appearance={appearance} />
      <Layout page={page} website={website} />
    </>
  )
}
