import { QueryClient, dehydrate, type QueryKey } from '@tanstack/react-query';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { searchKeys } from '~/api/query/search';
import { DEFAULT_SEARCH_STATE } from '~/search/state/types';
import { buildSearchResult } from '~/test/factories';
import { renderRoute } from '~/test/render';
import * as searchRoute from '../search';

function dehydratedWith(entries: Array<[QueryKey, unknown]>) {
  const client = new QueryClient();
  for (const [key, value] of entries) client.setQueryData(key, value);
  return dehydrate(client);
}

describe('search route', () => {
  it("renders the URL's results from the loader's payload without searching again", () => {
    const loaderData = {
      dehydratedState: dehydratedWith([
        [
          searchKeys.query({ ...DEFAULT_SEARCH_STATE, query: 'hiv' }),
          {
            total: 1,
            results: [buildSearchResult({ name: 'HIV Latency Model' })],
            aggs: {},
          },
        ],
      ]),
    } satisfies Awaited<ReturnType<typeof searchRoute.loader>>;

    const { queryClient } = renderRoute(searchRoute, {
      url: '/search?q=hiv',
      loaderData,
    });

    expect(
      screen.getByRole('heading', { level: 3, name: 'HIV Latency Model' })
    ).toBeInTheDocument();
    expect(queryClient.isFetching()).toBe(0);
  });
});
