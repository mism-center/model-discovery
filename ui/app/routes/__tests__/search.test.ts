import {
  QueryClient,
  hydrate,
  type DehydratedState,
} from '@tanstack/react-query';
import { HttpResponse } from 'msw/http';
import type { ShouldRevalidateFunctionArgs } from 'react-router';
import { describe, expect, it } from 'vitest';

import { searchKeys } from '~/api/query/search';
import { DEFAULT_SEARCH_STATE } from '~/search/state/types';
import { buildErrorResponse, buildSearchResult } from '~/test/factories';
import { TEST_ORIGIN, http, server } from '~/test/server';
import { loader, meta, shouldRevalidate } from '../search';

const SEARCH = { total: 1, results: [buildSearchResult()], aggs: {} };

function loaderArgs(
  path: string,
  { headers }: { headers?: Record<string, string> } = {}
): Parameters<typeof loader>[0] {
  return {
    request: new Request(new URL(path, TEST_ORIGIN), { headers }),
    params: {},
    context: {},
    unstable_pattern: '/search',
  };
}

function hydrated(state: DehydratedState): QueryClient {
  const client = new QueryClient();
  hydrate(client, state);
  return client;
}

function revalidateArgs(
  from: string,
  to: string,
  defaultShouldRevalidate: boolean
): ShouldRevalidateFunctionArgs {
  return {
    currentUrl: new URL(from, TEST_ORIGIN),
    nextUrl: new URL(to, TEST_ORIGIN),
    currentParams: {},
    nextParams: {},
    defaultShouldRevalidate,
  };
}

const searchOk = () =>
  http.post('/api/v1/search', ({ response }) => response(200).json(SEARCH));

describe('search loader', () => {
  it('prefetches the search the URL describes, under the key SearchProvider reads', async () => {
    server.use(searchOk());

    const { dehydratedState } = await loader(
      loaderArgs(
        '/search?q=hiv&type=dataset&model_scales=cellular&sort=name&order=asc&offset=25&limit=10'
      )
    );
    const client = hydrated(dehydratedState);

    expect(
      client.getQueryData(
        searchKeys.query({
          query: 'hiv',
          resourceType: 'dataset',
          facets: { model_scales: { kind: 'terms', values: ['cellular'] } },
          sortField: 'name',
          sortOrder: 'asc',
          offset: 25,
          limit: 10,
        })
      )
    ).toEqual(SEARCH);
  });

  it('prefetches the default search for a bare /search', async () => {
    server.use(searchOk());

    const { dehydratedState } = await loader(loaderArgs('/search'));
    const client = hydrated(dehydratedState);

    expect(client.getQueryData(searchKeys.query(DEFAULT_SEARCH_STATE))).toEqual(
      SEARCH
    );
  });

  it("forwards the visitor's cookie to the search request", async () => {
    const cookies: Array<string | null> = [];
    server.use(
      http.post('/api/v1/search', ({ request, response }) => {
        cookies.push(request.headers.get('cookie'));
        return response(200).json(SEARCH);
      })
    );

    await loader(
      loaderArgs('/search', { headers: { cookie: 'mism_session=abc' } })
    );

    expect(cookies).toEqual(['mism_session=abc']);
  });

  it('still renders when the search request fails', async () => {
    server.use(
      http.post('/api/v1/search', ({ response }) =>
        response.untyped(
          HttpResponse.json(buildErrorResponse(), { status: 500 })
        )
      )
    );

    const result = await loader(loaderArgs('/search?q=hiv'));

    expect(result.dehydratedState.queries).toEqual([]);
  });
});

describe('search meta', () => {
  it('sets the Search title and description', () => {
    expect(meta()).toEqual([
      { title: 'Search | Multiscale Model Portal | MISM' },
      {
        name: 'description',
        content:
          'Multiscale Immune Systems Modeling - Multiscale Model Portal - Search for multiscale models and datasets',
      },
    ]);
  });
});

describe('search shouldRevalidate', () => {
  it('skips the loader when the search params change', () => {
    expect(
      shouldRevalidate(
        revalidateArgs('/search?q=hiv', '/search?q=hiv&offset=25', true)
      )
    ).toBe(false);
  });

  it("defers to the router's default when the pathname changes", () => {
    expect(shouldRevalidate(revalidateArgs('/search', '/search/', true))).toBe(
      true
    );
    expect(shouldRevalidate(revalidateArgs('/search', '/search/', false))).toBe(
      false
    );
  });
});
