import type { Client } from 'openapi-fetch';

import type { components, paths } from '~/api/generated/schema';
import { apiClient } from '~/api/client/client';

type ApiClientType = Client<paths>;

export type SearchRequest = components['schemas']['SearchRequest'];
export type SearchResponse = components['schemas']['SearchResponseWithRun'];
export type SearchSort = components['schemas']['SortSpec'];
export type SearchResultItem = components['schemas']['SearchResultWithRun'];
export type SearchRecord = components['schemas']['SearchRecord'];
export type SearchResultRun = components['schemas']['SearchResultRun'];
export type AggResult = components['schemas']['Agg'];
export type AggBucket = components['schemas']['Bucket'];

/**
 * Faceted search across every catalog CAIRNS indexes, MDSC included.
 */
export async function searchResources(
  request: SearchRequest,
  options: { signal?: AbortSignal; client?: ApiClientType } = {}
): Promise<SearchResponse> {
  const { data } = await (options.client ?? apiClient).POST('/api/v1/search', {
    body: request,
    signal: options.signal,
  });
  // errorMiddleware throws on non-2xx, so data is always defined here.
  return data as SearchResponse;
}
