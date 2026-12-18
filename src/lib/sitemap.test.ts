import { describe, expect, it } from 'vitest';
import { createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { isSitemapRouteIncluded, sitemapStaticPaths, sitemapXML } from './sitemap';

describe('sitemap visibility', () => {
  it('includes public pages but never an excluded private subtree, auth or customer links', () => {
    const root = createRootRoute({ staticData: { sitemap: false } });
    const home = createRoute({ getParentRoute: () => root, path: '/', staticData: { sitemap: true } });
    const study = createRoute({ getParentRoute: () => root, path: 'case-study', staticData: { sitemap: true } });
    const auth = createRoute({ getParentRoute: () => root, path: 'auth', staticData: { sitemap: false } });
    const portal = createRoute({ getParentRoute: () => root, path: 'status/$token', staticData: { sitemap: false } });
    const privateLayout = createRoute({ getParentRoute: () => root, id: '_authenticated', staticData: { sitemap: 'exclude-subtree' } });
    const privatePage = createRoute({ getParentRoute: () => privateLayout, path: 'app', staticData: { sitemap: true } });
    const router = createRouter({ routeTree: root.addChildren([home, study, auth, portal, privateLayout.addChildren([privatePage])]), history: createMemoryHistory({ initialEntries: ['/'] }) });
    expect(sitemapStaticPaths(router)).toEqual(['/', '/case-study']);
    expect(isSitemapRouteIncluded(privatePage)).toBe(false);
  });

  it('does not publish unresolved dynamic paths', () => {
    const root = createRootRoute({ staticData: { sitemap: false } });
    const dynamic = createRoute({ getParentRoute: () => root, path: 'posts/$slug', staticData: { sitemap: true } });
    const router = createRouter({ routeTree: root.addChildren([dynamic]), history: createMemoryHistory() });
    expect(sitemapStaticPaths(router)).toEqual([]);
  });
});

describe('sitemap XML', () => {
  it('uses the public origin, deduplicates entries and omits invented modification dates', () => {
    const xml = sitemapXML('https://redress.samybosvy.com', [{ path: '/' }, { path: '/case-study' }, { path: '/' }]);
    expect(xml.match(/<url>/g)).toHaveLength(2);
    expect(xml).toContain('<loc>https://redress.samybosvy.com/case-study</loc>');
    expect(xml).not.toContain('<lastmod>');
  });

  it.each(['//external.example', '/app?token=private', '/page#fragment', '/a/../app', '/%ZZ'])('rejects unsafe path %s', path => {
    expect(() => sitemapXML('https://redress.samybosvy.com', [{ path }])).toThrow('Invalid sitemap path');
  });

  it('escapes XML characters', () => {
    expect(sitemapXML('https://redress.samybosvy.com', [{ path: '/a&b' }])).toContain('/a&amp;b</loc>');
  });
});