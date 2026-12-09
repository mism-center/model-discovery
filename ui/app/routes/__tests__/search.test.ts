import { describe, expect, it } from 'vitest';

import { searchKeys } from '~/api/query/search';
import { DEFAULT_SEARCH_STATE } from '~/search/state/types';
import { buildSearchResponse, buildSearchResult } from '~/test/factories';
import { errorResponse, http, server } from '~/test/server';
import { hydrated, loaderArgs, revalidateArgs } from '~/test/route';
import { loader, meta, shouldRevalidate } from '../search';

const SEARCH = buildSearchResponse([buildSearchResult()]);

const searchOk = () =>
  http.post('/api/v1/search', ({ response }) => response(200).json(SEARCH));

describe('search loader', () => {
  it('prefetches the search the URL describes, under the key SearchProvider reads', async () => {
    server.use(searchOk());

    const { dehydratedState } = await loader(
      loaderArgs<typeof loader>(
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

    const { dehydratedState } = await loader(
      loaderArgs<typeof loader>('/search')
    );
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
      loaderArgs<typeof loader>('/search', {
        headers: { cookie: 'mism_session=abc' },
      })
    );

    expect(cookies).toEqual(['mism_session=abc']);
  });

  it('still renders when the search request fails', async () => {
    server.use(
      http.post('/api/v1/search', ({ response }) =>
        response.untyped(errorResponse(500))
      )
    );

    const result = await loader(loaderArgs<typeof loader>('/search?q=hiv'));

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
