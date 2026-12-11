export type ResourceType = 'model' | 'dataset';

/**
 * Widget type, which determines both the UI rendering and the shape of the
 * facet's entry in `SearchRequest.filters`:
 *
 *   - `terms`    → the selected bucket keys (any match).
 *   - `toggle`   → `[true]`, only sent when on.
 *   - `range`    → {from, to}, compiled to `{gte, lte}`.
 */
export type FacetWidget = 'terms' | 'toggle' | 'range';

export type FacetValue =
  | { kind: 'terms'; values: string[] }
  | { kind: 'toggle'; value: boolean }
  | { kind: 'range'; from?: string; to?: string };

export type SortField = '_score' | 'name' | 'created_at' | 'updated_at';
export type SortOrder = 'asc' | 'desc';

export interface SearchState {
  /** Full-text query. */
  query: string;
  /** Which tab is active. Compiled to the resource_type filter. */
  resourceType: ResourceType;
  facets: Record<string, FacetValue>;
  sortField: SortField;
  sortOrder: SortOrder;
  offset: number;
  limit: number;
}

export const DEFAULT_LIMIT = 25;

export const DEFAULT_SEARCH_STATE: SearchState = {
  query: '',
  resourceType: 'model',
  facets: {},
  sortField: '_score',
  sortOrder: 'desc',
  offset: 0,
  limit: DEFAULT_LIMIT,
};
