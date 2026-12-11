import type { SearchRequest } from '~/api';
import { facetsForResourceType } from './facets.config';
import type { FacetValue, SearchState } from './types';

/** CAIRNS's maximum `aggs[field].size`; the sidebar lists every bucket it gets. */
const AGG_SIZE = 100;

type SearchFilterValue = SearchRequest['filters'][string];

/**
 * Compile a typed SearchState into the CAIRNS SearchRequest.
 *
 * Rules:
 *  - The active tab becomes `filters.resource_type: [<tab>]`.
 *  - Each facet value compiles to `filters[<field>]`:
 *      terms  → the selected bucket keys (any match)
 *      toggle → [true]  (only when true)
 *      range  → { gte?, lte? }
 *  - `aggs` requests buckets for every terms facet visible on the active tab,
 *    so the sidebar always has counts to render. Toggles and ranges render no
 *    bucket list, so they request none.
 */
export function buildSearchRequest(state: SearchState): SearchRequest {
  const filters: SearchRequest['filters'] = {
    resource_type: [state.resourceType],
  };
  const aggs: SearchRequest['aggs'] = {};

  for (const facet of facetsForResourceType(state.resourceType)) {
    if (facet.uiOnly) continue;
    if (facet.widget === 'terms') aggs[facet.field] = { size: AGG_SIZE };
    const value = state.facets[facet.id];
    const filter = value && compileFacetFilter(value);
    if (filter) filters[facet.field] = filter;
  }

  return {
    mode: 'keyword',
    query: state.query || null,
    filters,
    aggs,
    sort: { field: state.sortField, order: state.sortOrder },
    offset: state.offset,
    limit: state.limit,
  };
}

function compileFacetFilter(value: FacetValue): SearchFilterValue | undefined {
  switch (value.kind) {
    case 'terms': {
      return value.values.length > 0 ? value.values : undefined;
    }
    case 'toggle': {
      return value.value ? [true] : undefined;
    }
    case 'range': {
      if (!value.from && !value.to) return undefined;
      return {
        ...(value.from ? { gte: value.from } : {}),
        ...(value.to ? { lte: value.to } : {}),
      };
    }
  }
}
