import { describe, expect, it } from 'vitest';

import { searchResources } from '~/api/endpoints/search';
import { buildSearchResponse, buildSearchResult } from '~/test/factories';
import { http, server } from '~/test/server';

describe('searchResources', () => {
  it('posts the search request unchanged and resolves to the results', async () => {
    const bodies: unknown[] = [];
    const REQUEST = {
      query: 'hiv',
      filters: [{ field: 'resource_type', op: 'eq' as const, value: 'model' }],
      aggs: ['organisms'],
      sort: { field: '_score' as const, order: 'desc' as const },
      offset: 0,
      limit: 25,
    };
    const RESULTS = buildSearchResponse([
      buildSearchResult({ name: 'HIV Latency Model' }),
    ]);
    server.use(
      http.post('/api/v1/search', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(200).json(RESULTS);
      })
    );

    const result = await searchResources(REQUEST);

    expect(bodies).toEqual([REQUEST]);
    expect(result).toEqual(RESULTS);
  });
});
