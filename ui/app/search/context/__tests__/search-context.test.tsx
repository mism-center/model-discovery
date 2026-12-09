import { act, renderHook, waitFor } from '@testing-library/react';
import { ScrollRestoration } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError, type SearchRequest } from '~/api';
import { buildSearchResponse, buildSearchResult } from '~/test/factories';
import { deferred } from '~/test/deferred';
import { renderWithProviders } from '~/test/render';
import { errorResponse, http, server } from '~/test/server';
import {
  SearchProvider,
  useSearch,
  type SearchContextValue,
} from '../search-context';

const bodies: SearchRequest[] = [];
const current = {} as { search: SearchContextValue };

function Probe() {
  current.search = useSearch();
  return null;
}

function renderSearch(url = '/search') {
  return renderWithProviders(
    <SearchProvider>
      <Probe />
    </SearchProvider>,
    { url }
  );
}

function renderSearchWithScroll(url: string) {
  return renderWithProviders(
    <>
      <ScrollRestoration />
      <SearchProvider>
        <Probe />
      </SearchProvider>
    </>,
    { url }
  );
}

function paramsOf(location: () => { search: string }) {
  return new URLSearchParams(location().search);
}

const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

beforeEach(() => {
  bodies.length = 0;
  server.use(
    http.post('/api/v1/search', async ({ request, response }) => {
      bodies.push(await request.json());
      return response(200).json(buildSearchResponse());
    })
  );
});

describe('useSearch', () => {
  it('throws when useSearch is used outside a SearchProvider', () => {
    expect(() => renderHook(() => useSearch())).toThrow(
      'useSearch must be used inside <SearchProvider>'
    );
  });
});

describe('SearchProvider state', () => {
  it('exposes the search state the URL describes', () => {
    renderSearch(
      '/search?q=hiv&type=dataset&organisms=human&sort=name&order=asc&offset=25&limit=10'
    );
    expect(current.search.state).toEqual({
      query: 'hiv',
      resourceType: 'dataset',
      facets: { organisms: { kind: 'terms', values: ['human'] } },
      sortField: 'name',
      sortOrder: 'asc',
      offset: 25,
      limit: 10,
    });
  });

  it('searches for the state the URL describes', async () => {
    renderSearch(
      '/search?q=hiv&type=dataset&organisms=human&sort=name&order=asc&offset=25&limit=10'
    );
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({
      query: 'hiv',
      sort: { field: 'name', order: 'asc' },
      offset: 25,
      limit: 10,
    });
    expect(bodies[0].filters).toContainEqual({
      field: 'resource_type',
      op: 'eq',
      value: 'dataset',
    });
    expect(bodies[0].filters).toContainEqual({
      field: 'organisms',
      op: 'overlap',
      value: ['human'],
    });
  });

  it("searches again when the URL's state changes", async () => {
    renderSearch('/search');
    await waitFor(() => expect(bodies).toHaveLength(1));
    act(() => current.search.setQuery('hiv'));
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1].query).toBe('hiv');
  });

  it.each([
    ['/search', false, false],
    ['/search?q=hiv', true, false],
    ['/search?model_scales=cellular', true, true],
    ['/search?created_at_from=2024-01-01', true, true],
    [
      '/search?type=dataset&sort=name&order=asc&offset=25&limit=10',
      false,
      false,
    ],
  ] as const)(
    'collapses the hero for a query or a facet, and counts only facets as active (%s)',
    (url, isCompact, hasActiveFacets) => {
      renderSearch(url);
      expect(current.search.isCompact).toBe(isCompact);
      expect(current.search.hasActiveFacets).toBe(hasActiveFacets);
    }
  );

  it("reads a single facet's value from the URL", () => {
    renderSearch('/search?created_at_from=2024-01-01&organisms=human');
    expect(current.search.getFacet('created_at')).toEqual({
      kind: 'range',
      from: '2024-01-01',
    });
    expect(current.search.getFacet('organisms')).toEqual({
      kind: 'terms',
      values: ['human'],
    });
    expect(current.search.getFacet('model_scales')).toBeUndefined();
  });

  it('reflects a facet it sets once the URL updates', async () => {
    renderSearch('/search');
    act(() =>
      current.search.setFacet('model_scales', {
        kind: 'terms',
        values: ['cellular'],
      })
    );
    await waitFor(() =>
      expect(current.search.getFacet('model_scales')).toEqual({
        kind: 'terms',
        values: ['cellular'],
      })
    );
    expect(current.search.hasActiveFacets).toBe(true);
  });
});

describe('SearchProvider data', () => {
  it('reports loading, with no data or error, while the first search is in flight', async () => {
    const gate = deferred();
    server.use(
      http.post('/api/v1/search', async ({ request, response }) => {
        bodies.push(await request.json());
        await gate.promise;
        return response(200).json(buildSearchResponse([buildSearchResult()]));
      })
    );
    renderSearch();
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(current.search.isLoading).toBe(true);
    expect(current.search.isFetching).toBe(true);
    expect(current.search.data).toBeUndefined();
    expect(current.search.error).toBeNull();
    gate.resolve();
    await waitFor(() => expect(current.search.isLoading).toBe(false));
  });

  it('exposes the search response once it arrives', async () => {
    const result = buildSearchResponse([
      buildSearchResult({ name: 'HIV Latency Model' }),
    ]);
    server.use(
      http.post('/api/v1/search', ({ response }) => response(200).json(result))
    );
    renderSearch();
    await waitFor(() => expect(current.search.data).toEqual(result));
    expect(current.search.isLoading).toBe(false);
    expect(current.search.isFetching).toBe(false);
    expect(current.search.error).toBeNull();
  });

  it("exposes a failed search as an ApiError with the server's message", async () => {
    server.use(
      http.post('/api/v1/search', ({ response }) =>
        response.untyped(
          errorResponse(500, { detail: 'Search index unavailable' })
        )
      )
    );
    renderSearch();
    await waitFor(() => expect(current.search.error).not.toBeNull());
    expect(current.search.error).toBeInstanceOf(ApiError);
    expect(current.search.error).toMatchObject({
      status: 500,
      message: 'Search index unavailable',
    });
    expect(current.search.data).toBeUndefined();
    expect(current.search.isLoading).toBe(false);
  });

  it('refetch retries a failed search', async () => {
    let calls = 0;
    server.use(
      http.post('/api/v1/search', ({ response }) => {
        calls += 1;
        return response.untyped(errorResponse(500));
      })
    );
    renderSearch();
    await waitFor(() => expect(current.search.error).not.toBeNull());
    const result = buildSearchResponse([buildSearchResult()]);
    server.use(
      http.post('/api/v1/search', ({ response }) => {
        calls += 1;
        return response(200).json(result);
      })
    );
    act(() => current.search.refetch());
    await waitFor(() => expect(current.search.data).toEqual(result));
    expect(current.search.error).toBeNull();
    expect(calls).toBe(2);
  });

  it('keeps the current results and reports fetching, not loading, while refetching', async () => {
    const first = buildSearchResponse([buildSearchResult({ name: 'First' })]);
    server.use(
      http.post('/api/v1/search', ({ response }) => response(200).json(first))
    );
    renderSearch();
    await waitFor(() => expect(current.search.data).toEqual(first));
    const gate = deferred();
    const second = buildSearchResponse([
      buildSearchResult({ id: 'model-2', name: 'Second' }),
    ]);
    server.use(
      http.post('/api/v1/search', async ({ response }) => {
        await gate.promise;
        return response(200).json(second);
      })
    );
    act(() => current.search.refetch());
    await waitFor(() => expect(current.search.isFetching).toBe(true));
    expect(current.search.isLoading).toBe(false);
    expect(current.search.data).toEqual(first);
    gate.resolve();
    await waitFor(() => expect(current.search.data).toEqual(second));
  });
});

describe('SearchProvider mutators', () => {
  it('setQuery sets the query and keeps the tab, facets and sort', async () => {
    const { location } = renderSearch(
      '/search?type=dataset&model_scales=cellular&sort=name&order=asc'
    );
    act(() => current.search.setQuery('hiv'));
    await waitFor(() => expect(paramsOf(location).get('q')).toBe('hiv'));
    const params = paramsOf(location);
    expect(params.get('type')).toBe('dataset');
    expect(params.getAll('model_scales')).toEqual(['cellular']);
    expect(params.get('sort')).toBe('name');
    expect(params.get('order')).toBe('asc');
  });

  it('setQuery with an empty string removes the query', async () => {
    const { location } = renderSearch('/search?q=hiv&model_scales=cellular');
    act(() => current.search.setQuery(''));
    await waitFor(() => expect(paramsOf(location).has('q')).toBe(false));
    expect(paramsOf(location).getAll('model_scales')).toEqual(['cellular']);
  });

  it('setResourceType switches tab, wipes facets and keeps query, sort and page size', async () => {
    const { location } = renderSearch(
      '/search?q=hiv&sort=name&order=asc&limit=10&model_scales=cellular&created_at_from=2024-01-01'
    );
    act(() => current.search.setResourceType('dataset'));
    await waitFor(() => expect(paramsOf(location).get('type')).toBe('dataset'));
    const params = paramsOf(location);
    expect(params.has('model_scales')).toBe(false);
    expect(params.has('created_at_from')).toBe(false);
    expect(params.get('q')).toBe('hiv');
    expect(params.get('sort')).toBe('name');
    expect(params.get('order')).toBe('asc');
    expect(params.get('limit')).toBe('10');
  });

  it("setResourceType('model') removes the type param", async () => {
    const { location } = renderSearch('/search?type=dataset&q=hiv');
    act(() => current.search.setResourceType('model'));
    await waitFor(() => expect(paramsOf(location).has('type')).toBe(false));
    expect(paramsOf(location).get('q')).toBe('hiv');
  });

  it('setSort writes the field and an ascending order', async () => {
    const { location } = renderSearch('/search');
    act(() => current.search.setSort('name', 'asc'));
    await waitFor(() => expect(paramsOf(location).get('sort')).toBe('name'));
    expect(paramsOf(location).get('order')).toBe('asc');
  });

  it('setSort without an order sorts descending', async () => {
    const { location } = renderSearch('/search?sort=name&order=asc');
    act(() => current.search.setSort('created_at'));
    await waitFor(() =>
      expect(paramsOf(location).get('sort')).toBe('created_at')
    );
    expect(paramsOf(location).has('order')).toBe(false);
  });

  it("setSort('_score') returns to relevance order", async () => {
    const { location } = renderSearch('/search?sort=name&order=asc');
    act(() => current.search.setSort('_score'));
    await waitFor(() => expect(paramsOf(location).has('sort')).toBe(false));
    expect(paramsOf(location).has('order')).toBe(false);
  });

  it('setOffset changes the page and keeps everything else', async () => {
    const { location } = renderSearch(
      '/search?q=hiv&type=dataset&model_scales=cellular&sort=name'
    );
    act(() => current.search.setOffset(50));
    await waitFor(() => expect(paramsOf(location).get('offset')).toBe('50'));
    const params = paramsOf(location);
    expect(params.get('q')).toBe('hiv');
    expect(params.get('type')).toBe('dataset');
    expect(params.getAll('model_scales')).toEqual(['cellular']);
    expect(params.get('sort')).toBe('name');
  });

  it('setOffset(0) removes the offset', async () => {
    const { location } = renderSearch('/search?offset=50&q=hiv');
    act(() => current.search.setOffset(0));
    await waitFor(() => expect(paramsOf(location).has('offset')).toBe(false));
    expect(paramsOf(location).get('q')).toBe('hiv');
  });

  it("setFacet replaces a terms facet's values", async () => {
    const { location } = renderSearch('/search?q=hiv&model_scales=organ');
    act(() =>
      current.search.setFacet('model_scales', {
        kind: 'terms',
        values: ['cellular', 'tissue'],
      })
    );
    await waitFor(() =>
      expect(paramsOf(location).getAll('model_scales')).toEqual([
        'cellular',
        'tissue',
      ])
    );
    expect(paramsOf(location).get('q')).toBe('hiv');
  });

  it('setFacet replaces both bounds of a range', async () => {
    const { location } = renderSearch(
      '/search?created_at_from=2020-01-01&created_at_to=2020-12-31'
    );
    act(() =>
      current.search.setFacet('created_at', {
        kind: 'range',
        from: '2024-01-01',
      })
    );
    await waitFor(() =>
      expect(paramsOf(location).get('created_at_from')).toBe('2024-01-01')
    );
    expect(paramsOf(location).has('created_at_to')).toBe(false);
  });

  it('setFacet writes a range with only an upper bound', async () => {
    const { location } = renderSearch(
      '/search?created_at_from=2020-01-01&created_at_to=2020-12-31'
    );
    act(() =>
      current.search.setFacet('created_at', { kind: 'range', to: '2024-12-31' })
    );
    await waitFor(() =>
      expect(paramsOf(location).get('created_at_to')).toBe('2024-12-31')
    );
    expect(paramsOf(location).has('created_at_from')).toBe(false);
  });

  it('setFacet writes a toggle value as =true, and removes it when off', async () => {
    const { location } = renderSearch('/search');
    act(() =>
      current.search.setFacet('model_scales', { kind: 'toggle', value: true })
    );
    await waitFor(() =>
      expect(paramsOf(location).get('model_scales')).toBe('true')
    );
    act(() =>
      current.search.setFacet('model_scales', { kind: 'toggle', value: false })
    );
    await waitFor(() =>
      expect(paramsOf(location).has('model_scales')).toBe(false)
    );
  });

  it('setFacet(id, undefined) clears that facet only', async () => {
    const { location } = renderSearch(
      '/search?model_scales=cellular&organisms=human'
    );
    act(() => current.search.setFacet('model_scales', undefined));
    await waitFor(() =>
      expect(paramsOf(location).has('model_scales')).toBe(false)
    );
    expect(paramsOf(location).getAll('organisms')).toEqual(['human']);
  });

  it('setFacet ignores an id that is not a facet', async () => {
    const { location } = renderSearch(
      '/search?offset=50&model_scales=cellular'
    );
    act(() =>
      current.search.setFacet('not_a_facet', { kind: 'terms', values: ['x'] })
    );
    await flush();
    expect(location().search).toBe('?offset=50&model_scales=cellular');
  });

  it('clearFacet removes both bounds of a range facet', async () => {
    const { location } = renderSearch(
      '/search?created_at_from=2024-01-01&created_at_to=2024-12-31&model_scales=cellular'
    );
    act(() => current.search.clearFacet('created_at'));
    await waitFor(() => {
      expect(paramsOf(location).has('created_at_from')).toBe(false);
      expect(paramsOf(location).has('created_at_to')).toBe(false);
    });
    expect(paramsOf(location).getAll('model_scales')).toEqual(['cellular']);
  });

  it('clearAllFacets removes every facet and keeps query, tab, sort and page size', async () => {
    const { location } = renderSearch(
      '/search?q=hiv&type=dataset&sort=name&order=asc&limit=10&organisms=human&organisms=mouse&created_at_to=2024-12-31'
    );
    act(() => current.search.clearAllFacets());
    await waitFor(() =>
      expect(paramsOf(location).has('organisms')).toBe(false)
    );
    const params = paramsOf(location);
    expect(params.has('created_at_to')).toBe(false);
    expect(params.get('q')).toBe('hiv');
    expect(params.get('type')).toBe('dataset');
    expect(params.get('sort')).toBe('name');
    expect(params.get('order')).toBe('asc');
    expect(params.get('limit')).toBe('10');
  });

  it.each([
    ['setQuery', (s: SearchContextValue) => s.setQuery('tb')],
    [
      'setResourceType',
      (s: SearchContextValue) => s.setResourceType('dataset'),
    ],
    ['setSort', (s: SearchContextValue) => s.setSort('name', 'asc')],
    [
      'setFacet',
      (s: SearchContextValue) =>
        s.setFacet('organisms', { kind: 'terms', values: ['human'] }),
    ],
    ['clearFacet', (s: SearchContextValue) => s.clearFacet('model_scales')],
    ['clearAllFacets', (s: SearchContextValue) => s.clearAllFacets()],
  ])(
    'returns to the first page when the search changes in any way other than the page (%s)',
    async (_name, run) => {
      const { location } = renderSearch(
        '/search?q=hiv&offset=50&model_scales=cellular'
      );
      act(() => run(current.search));
      await waitFor(() => expect(paramsOf(location).has('offset')).toBe(false));
    }
  );

  it.each<
    [
      string,
      (s: SearchContextValue) => void,
      (s: SearchContextValue) => void,
      string,
      string,
    ]
  >([
    [
      'setQuery',
      (s) => s.setSort('name', 'asc'),
      (s) => s.setQuery('hiv'),
      'sort',
      'name',
    ],
    [
      'setResourceType',
      (s) => s.setQuery('hiv'),
      (s) => s.setResourceType('dataset'),
      'q',
      'hiv',
    ],
    [
      'setSort',
      (s) => s.setQuery('hiv'),
      (s) => s.setSort('name', 'asc'),
      'q',
      'hiv',
    ],
    ['setOffset', (s) => s.setQuery('hiv'), (s) => s.setOffset(25), 'q', 'hiv'],
    [
      'setFacet',
      (s) => s.setQuery('hiv'),
      (s) => s.setFacet('organisms', { kind: 'terms', values: ['human'] }),
      'q',
      'hiv',
    ],
    [
      'clearFacet',
      (s) => s.setQuery('hiv'),
      (s) => s.clearFacet('model_scales'),
      'q',
      'hiv',
    ],
    [
      'clearAllFacets',
      (s) => s.setQuery('hiv'),
      (s) => s.clearAllFacets(),
      'q',
      'hiv',
    ],
  ])(
    'applies %s on top of the change before it',
    async (_name, first, then, keptKey, keptValue) => {
      const { location } = renderSearch('/search?model_scales=cellular');
      act(() => first(current.search));
      await waitFor(() =>
        expect(paramsOf(location).get(keptKey)).toBe(keptValue)
      );
      const afterFirst = location().search;
      act(() => then(current.search));
      await waitFor(() => expect(location().search).not.toBe(afterFirst));
      expect(paramsOf(location).get(keptKey)).toBe(keptValue);
    }
  );
});

describe('SearchProvider scrolling', () => {
  it('keeps the scroll position when a facet changes', async () => {
    const scrollTo = vi.spyOn(globalThis, 'scrollTo');
    const { location } = renderSearchWithScroll(
      '/search?model_scales=cellular'
    );
    scrollTo.mockClear();
    act(() =>
      current.search.setFacet('organisms', { kind: 'terms', values: ['human'] })
    );
    await waitFor(() =>
      expect(paramsOf(location).getAll('organisms')).toEqual(['human'])
    );
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('scrolls to the top when the page changes', async () => {
    const scrollTo = vi.spyOn(globalThis, 'scrollTo');
    const { location } = renderSearchWithScroll('/search?q=hiv');
    scrollTo.mockClear();
    act(() => current.search.setOffset(25));
    await waitFor(() => expect(paramsOf(location).get('offset')).toBe('25'));
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });
});
