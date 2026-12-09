import { describe, expect, it } from 'vitest';

import type { SearchFilter } from '~/api';
import { facetsForResourceType } from '../facets.config';
import { buildSearchRequest } from '../request-builder';
import {
  DEFAULT_SEARCH_STATE,
  type FacetValue,
  type ResourceType,
  type SearchState,
} from '../types';

function state(overrides: Partial<SearchState> = {}): SearchState {
  return { ...DEFAULT_SEARCH_STATE, ...overrides };
}

const MODEL_FILTER: SearchFilter = {
  field: 'resource_type',
  op: 'eq',
  value: 'model',
};

describe('buildSearchRequest', () => {
  it('compiles the default state into an unfiltered first-page model search', () => {
    expect(buildSearchRequest(DEFAULT_SEARCH_STATE)).toEqual({
      query: null,
      filters: [{ field: 'resource_type', op: 'eq', value: 'model' }],
      aggs: expect.any(Array),
      sort: { field: '_score', order: 'desc' },
      offset: 0,
      limit: 25,
    });
  });

  it('sends the full-text query as typed', () => {
    expect(buildSearchRequest(state({ query: 'hiv latency' })).query).toBe(
      'hiv latency'
    );
  });

  it("filters to the active tab's resource type", () => {
    expect(
      buildSearchRequest(state({ resourceType: 'dataset' })).filters
    ).toEqual([{ field: 'resource_type', op: 'eq', value: 'dataset' }]);
  });

  it('passes sort, offset and limit through', () => {
    expect(
      buildSearchRequest(
        state({ sortField: 'name', sortOrder: 'asc', offset: 50, limit: 10 })
      )
    ).toMatchObject({
      sort: { field: 'name', order: 'asc' },
      offset: 50,
      limit: 10,
    });
  });

  describe('terms facets', () => {
    it.each([
      ['model', 'registration_status', 'in', 'pending_review'],
      ['model', 'image_review_status', 'in', 'pending_image_check'],
      ['model', 'source_repository', 'in', 'BioModels'],
      ['model', 'execution_type', 'in', 'batch'],
      ['model', 'owner', 'in', 'user-1'],
      ['model', 'model_scales', 'overlap', 'cellular'],
      ['model', 'model_class', 'overlap', 'agent_based'],
      ['model', 'formalism', 'overlap', 'ode'],
      ['model', 'organisms', 'overlap', 'human'],
      ['model', 'biological_processes', 'overlap', 'apoptosis'],
      ['model', 'molecular_entities', 'overlap', 'il_2'],
      ['model', 'infectious_agents', 'overlap', 'hiv_1'],
      ['model', 'health_conditions', 'overlap', 'tuberculosis'],
      ['model', 'proteins_genes', 'overlap', 'cd4'],
      ['model', 'domains', 'overlap', 'immunology'],
      ['dataset', 'format_tags', 'overlap', 'csv'],
    ] as const)(
      'compiles each terms facet with the operator its backend field accepts (%s, %s)',
      (tab, facetId, op, value) => {
        const { filters } = buildSearchRequest(
          state({
            resourceType: tab,
            facets: { [facetId]: { kind: 'terms', values: [value] } },
          })
        );
        const expected = [
          { field: 'resource_type', op: 'eq', value: tab },
          { field: facetId, op, value: [value] },
        ];
        expect(filters).toEqual(expect.arrayContaining(expected));
        expect(filters).toHaveLength(expected.length);
      }
    );

    it('sends no filter for a terms facet with nothing selected', () => {
      expect(
        buildSearchRequest(
          state({ facets: { model_scales: { kind: 'terms', values: [] } } })
        ).filters
      ).toEqual([MODEL_FILTER]);
    });

    it('sends the MISM source key as the empty source_repository that uploads carry', () => {
      const { filters } = buildSearchRequest(
        state({
          facets: {
            source_repository: {
              kind: 'terms',
              values: ['MISM', 'BioModels'],
            },
          },
        })
      );
      const expected = [
        MODEL_FILTER,
        { field: 'source_repository', op: 'in', value: ['', 'BioModels'] },
      ];
      expect(filters).toEqual(expect.arrayContaining(expected));
      expect(filters).toHaveLength(expected.length);
    });

    it('leaves a MISM value alone on facets other than Model Source', () => {
      const { filters } = buildSearchRequest(
        state({ facets: { owner: { kind: 'terms', values: ['MISM'] } } })
      );
      const expected = [
        MODEL_FILTER,
        { field: 'owner', op: 'in', value: ['MISM'] },
      ];
      expect(filters).toEqual(expect.arrayContaining(expected));
      expect(filters).toHaveLength(expected.length);
    });
  });

  describe('range facets', () => {
    it("compiles a range's lower bound to gte, with no upper bound when none is set", () => {
      const { filters } = buildSearchRequest(
        state({
          facets: { created_at: { kind: 'range', from: '2024-01-01' } },
        })
      );
      const expected = [
        MODEL_FILTER,
        { field: 'created_at', op: 'gte', value: '2024-01-01' },
      ];
      expect(filters).toEqual(expect.arrayContaining(expected));
      expect(filters).toHaveLength(expected.length);
    });

    it('sends both bounds of a range', () => {
      const { filters } = buildSearchRequest(
        state({
          facets: {
            created_at: {
              kind: 'range',
              from: '2024-01-01',
              to: '2024-12-31',
            },
          },
        })
      );
      expect(filters).toHaveLength(3);
      expect(filters).toContainEqual({
        field: 'created_at',
        op: 'gte',
        value: '2024-01-01',
      });
      expect(filters).toContainEqual(
        expect.objectContaining({ field: 'created_at', op: 'lte' })
      );
    });

    it('sends no filter for a range whose bounds are empty', () => {
      expect(
        buildSearchRequest(
          state({
            facets: { created_at: { kind: 'range', from: '', to: '' } },
          })
        ).filters
      ).toEqual([MODEL_FILTER]);
    });
  });

  describe('toggle facets', () => {
    it('compiles a toggle to eq true only while it is on', () => {
      const on = buildSearchRequest(
        state({ facets: { model_scales: { kind: 'toggle', value: true } } })
      );
      const off = buildSearchRequest(
        state({ facets: { model_scales: { kind: 'toggle', value: false } } })
      );
      const expected = [
        MODEL_FILTER,
        { field: 'model_scales', op: 'eq', value: true },
      ];
      expect(on.filters).toEqual(expect.arrayContaining(expected));
      expect(on.filters).toHaveLength(expected.length);
      expect(off.filters).toEqual([MODEL_FILTER]);
    });
  });

  it.each<[ResourceType, Record<string, FacetValue>]>([
    [
      'dataset',
      {
        model_class: { kind: 'terms', values: ['agent_based'] },
        source_repository: { kind: 'terms', values: ['BioModels'] },
      },
    ],
    ['model', { format_tags: { kind: 'terms', values: ['csv'] } }],
  ])("ignores facets that the active tab doesn't show (%s)", (tab, facets) => {
    expect(
      buildSearchRequest(state({ resourceType: tab, facets })).filters
    ).toEqual([{ field: 'resource_type', op: 'eq', value: tab }]);
  });

  describe('aggs', () => {
    it('requests buckets for every terms facet on the Models tab and none for the date range', () => {
      const termsFields = facetsForResourceType('model')
        .filter((f) => f.widget === 'terms')
        .map((f) => f.field);
      const { aggs } = buildSearchRequest(DEFAULT_SEARCH_STATE);
      expect(aggs).toEqual(expect.arrayContaining(termsFields));
      expect(aggs).toContain('registration_status');
      expect(aggs).toContain('image_review_status');
      expect(aggs).not.toContain('created_at');
      expect(aggs).not.toContain('format_tags');
    });

    it("requests the Datasets tab's buckets, not the Models tab's", () => {
      const { aggs } = buildSearchRequest(state({ resourceType: 'dataset' }));
      expect(aggs).toContain('format_tags');
      expect(aggs).toContain('model_scales');
      expect(aggs).not.toContain('model_class');
      expect(aggs).not.toContain('source_repository');
      expect(aggs).not.toContain('execution_type');
      expect(aggs).not.toContain('registration_status');
      expect(aggs).not.toContain('created_at');
    });
  });
});
