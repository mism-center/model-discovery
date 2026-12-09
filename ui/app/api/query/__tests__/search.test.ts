import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import { serverApiClient } from '~/api/client/server-client';
import { searchKeys, searchQueryOptions } from '~/api/query/search';
import { DEFAULT_SEARCH_STATE } from '~/search/state/types';
import type { SearchState } from '~/search/state/types';
import { deferred } from '~/test/deferred';
import { buildSearchResponse, buildSearchResult } from '~/test/factories';
import { http, server, TEST_ORIGIN } from '~/test/server';

function bareClient() {
  return new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retryDelay: 0 } },
  });
}

describe('searchQueryOptions', () => {
  it('posts the request compiled from the search state and caches results under searchKeys.query', async () => {
    const STATE: SearchState = {
      ...DEFAULT_SEARCH_STATE,
      query: 'hiv',
      facets: { organisms: { kind: 'terms', values: ['Homo sapiens'] } },
      sortField: 'name',
      sortOrder: 'asc',
      offset: 25,
    };
    const bodies: unknown[] = [];
    const RESULTS = buildSearchResponse([buildSearchResult()]);
    server.use(
      http.post('/api/v1/search', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(200).json(RESULTS);
      })
    );
    const client = bareClient();

    await client.fetchQuery(searchQueryOptions(STATE));

    expect(bodies[0]).toMatchObject({
      query: 'hiv',
      filters: [
        { field: 'resource_type', op: 'eq', value: 'model' },
        { field: 'organisms', op: 'overlap', value: ['Homo sapiens'] },
      ],
      sort: { field: 'name', order: 'asc' },
      offset: 25,
      limit: 25,
    });
    expect(client.getQueryData(searchKeys.query(STATE))).toEqual(RESULTS);
  });

  it.each<[string, Partial<SearchState>]>([
    ['query', { query: 'hiv' }],
    ['resourceType', { resourceType: 'dataset' }],
    [
      'facets',
      { facets: { organisms: { kind: 'terms', values: ['Homo sapiens'] } } },
    ],
    ['sortField', { sortField: 'name' }],
    ['sortOrder', { sortOrder: 'asc' }],
    ['offset', { offset: 25 }],
    ['limit', { limit: 50 }],
  ])(
    'gives states that differ in %s a different cache key',
    (_field, change) => {
      const changed = searchQueryOptions({
        ...DEFAULT_SEARCH_STATE,
        ...change,
      }).queryKey;

      expect(changed).not.toEqual(
        searchQueryOptions(DEFAULT_SEARCH_STATE).queryKey
      );
    }
  );

  it('searches through the SSR client it is given', async () => {
    const cookies: Array<string | null> = [];
    server.use(
      http.post('/api/v1/search', ({ request, response }) => {
        cookies.push(request.headers.get('cookie'));
        return response(200).json(buildSearchResponse());
      })
    );
    const ssrClient = serverApiClient(
      new Request(TEST_ORIGIN, { headers: { cookie: 'mism_session=abc' } })
    );

    await bareClient().fetchQuery(
      searchQueryOptions(DEFAULT_SEARCH_STATE, ssrClient)
    );

    expect(cookies).toEqual(['mism_session=abc']);
  });

  it('aborts its request when the query is cancelled', async () => {
    const received = deferred();
    const release = deferred();
    let aborted = false;
    server.use(
      http.post('/api/v1/search', async ({ request, response }) => {
        received.resolve();
        await Promise.race([
          new Promise<void>((resolve) => {
            request.signal.addEventListener('abort', () => {
              aborted = true;
              resolve();
            });
          }),
          release.promise,
        ]);
        return response(200).json(buildSearchResponse());
      })
    );
    const client = bareClient();
    const options = searchQueryOptions(DEFAULT_SEARCH_STATE);

    const pending = client.fetchQuery(options).catch(() => {});
    await received.promise;
    await client.cancelQueries({ queryKey: options.queryKey });

    await vi.waitFor(() => {
      expect(aborted).toBe(true);
    });
    release.resolve();
    await pending;
  });
});
