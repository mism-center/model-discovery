import { describe, expect, it } from 'vitest';

import { DEFAULT_SEARCH_STATE, type SearchState } from '../types';
import {
  hasExplicitFacetParams,
  removeAllFacetParams,
  removeFacetParams,
  searchStateFromParams,
  searchStateToParams,
} from '../url-codec';

describe('searchStateFromParams', () => {
  it('reads repeated terms params as one facet value', () => {
    const state = searchStateFromParams(
      new URLSearchParams('model_scales=A&model_scales=B')
    );
    expect(state.facets.model_scales).toEqual({
      kind: 'terms',
      values: ['A', 'B'],
    });
  });

  it('falls back to the default offset for negative values', () => {
    const state = searchStateFromParams(new URLSearchParams('offset=-3'));
    expect(state.offset).toBe(0);
  });

  it('decodes empty params to the default search', () => {
    expect(searchStateFromParams(new URLSearchParams(''))).toEqual(
      DEFAULT_SEARCH_STATE
    );
  });

  it('reads the query, tab, sort, order, offset and limit', () => {
    expect(
      searchStateFromParams(
        new URLSearchParams(
          'q=hiv&type=dataset&sort=name&order=asc&offset=25&limit=10'
        )
      )
    ).toEqual({
      query: 'hiv',
      resourceType: 'dataset',
      facets: {},
      sortField: 'name',
      sortOrder: 'asc',
      offset: 25,
      limit: 10,
    });
  });

  it.each(['all', 'Dataset'])(
    'treats an unrecognised tab as Models (%s)',
    (value) => {
      expect(
        searchStateFromParams(new URLSearchParams(`type=${value}`)).resourceType
      ).toBe('model');
    }
  );

  it.each(['name', 'created_at', 'updated_at', '_score'])(
    'reads each sort field the API accepts (%s)',
    (field) => {
      expect(
        searchStateFromParams(new URLSearchParams(`sort=${field}`)).sortField
      ).toBe(field);
    }
  );

  it.each(['relevance', ''])(
    'falls back to relevance for an unrecognised sort field (%j)',
    (field) => {
      expect(
        searchStateFromParams(new URLSearchParams(`sort=${field}`)).sortField
      ).toBe('_score');
    }
  );

  it('falls back to descending for an unrecognised order', () => {
    expect(
      searchStateFromParams(new URLSearchParams('order=ascending')).sortOrder
    ).toBe('desc');
  });

  it.each([
    ['offset=abc', 'offset', 0],
    ['limit=abc', 'limit', 25],
    ['limit=-5', 'limit', 25],
  ] as const)(
    'falls back to the default page for non-numeric or negative values (%s)',
    (query, key, expected) => {
      expect(searchStateFromParams(new URLSearchParams(query))[key]).toBe(
        expected
      );
    }
  );

  it.each([
    ['limit=1', 1],
    ['limit=100', 100],
  ])(
    'reads a page size at either end of the range the API accepts (%s)',
    (query, expected) => {
      expect(searchStateFromParams(new URLSearchParams(query)).limit).toBe(
        expected
      );
    }
  );

  it('drops empty terms values', () => {
    const a = searchStateFromParams(
      new URLSearchParams('model_scales=&model_scales=cellular')
    );
    const b = searchStateFromParams(new URLSearchParams('model_scales='));
    expect(a.facets.model_scales).toEqual({
      kind: 'terms',
      values: ['cellular'],
    });
    expect(b.facets).not.toHaveProperty('model_scales');
  });

  it('reads a range with only one bound', () => {
    expect(
      searchStateFromParams(new URLSearchParams('created_at_to=2024-12-31'))
        .facets.created_at
    ).toEqual({ kind: 'range', to: '2024-12-31' });
  });

  it('ignores a range whose bounds are both empty', () => {
    expect(
      searchStateFromParams(
        new URLSearchParams('created_at_from=&created_at_to=')
      ).facets
    ).not.toHaveProperty('created_at');
  });

  it('reads only configured facets into state', () => {
    expect(
      searchStateFromParams(new URLSearchParams('q=hiv&foo=bar')).facets
    ).toEqual({});
  });
});

describe('searchStateToParams', () => {
  it('round-trips through searchStateFromParams', () => {
    const state = searchStateFromParams(
      new URLSearchParams('q=hiv&model_scales=A&model_scales=B&offset=25')
    );
    expect(searchStateFromParams(searchStateToParams(state))).toEqual(state);
  });

  it('writes no params for the default search', () => {
    expect(searchStateToParams(DEFAULT_SEARCH_STATE).toString()).toBe('');
  });

  it('writes each non-default reserved field', () => {
    const params = searchStateToParams({
      ...DEFAULT_SEARCH_STATE,
      query: 'hiv',
      resourceType: 'dataset',
      sortField: 'name',
      sortOrder: 'asc',
      offset: 50,
      limit: 10,
    });
    expect(params.get('q')).toBe('hiv');
    expect(params.get('type')).toBe('dataset');
    expect(params.get('sort')).toBe('name');
    expect(params.get('order')).toBe('asc');
    expect(params.get('offset')).toBe('50');
    expect(params.get('limit')).toBe('10');
  });

  it('writes a terms facet as one repeated param per value', () => {
    const params = searchStateToParams({
      ...DEFAULT_SEARCH_STATE,
      facets: {
        model_scales: { kind: 'terms', values: ['cellular', 'tissue'] },
      },
    });
    expect(params.getAll('model_scales')).toEqual(['cellular', 'tissue']);
  });

  it('writes a toggle as =true, and omits it when off', () => {
    const on = searchStateToParams({
      ...DEFAULT_SEARCH_STATE,
      facets: { executable: { kind: 'toggle', value: true } },
    });
    const off = searchStateToParams({
      ...DEFAULT_SEARCH_STATE,
      facets: { executable: { kind: 'toggle', value: false } },
    });
    expect(on.get('executable')).toBe('true');
    expect(off.has('executable')).toBe(false);
  });

  it('writes a range as _from/_to params, omitting a missing bound', () => {
    const params = searchStateToParams({
      ...DEFAULT_SEARCH_STATE,
      facets: { created_at: { kind: 'range', from: '2024-01-01' } },
    });
    expect(params.get('created_at_from')).toBe('2024-01-01');
    expect(params.has('created_at_to')).toBe(false);
    expect(params.has('created_at')).toBe(false);
  });

  it('writes a range with only an upper bound', () => {
    const params = searchStateToParams({
      ...DEFAULT_SEARCH_STATE,
      facets: { created_at: { kind: 'range', to: '2024-12-31' } },
    });
    expect(params.get('created_at_to')).toBe('2024-12-31');
    expect(params.has('created_at_from')).toBe(false);
  });

  it('round-trips a state with every field off its default', () => {
    const state: SearchState = {
      query: 'hiv latency',
      resourceType: 'dataset',
      facets: {
        model_scales: { kind: 'terms', values: ['cellular', 'tissue'] },
        created_at: { kind: 'range', from: '2024-01-01', to: '2024-12-31' },
      },
      sortField: 'updated_at',
      sortOrder: 'asc',
      offset: 50,
      limit: 10,
    };
    expect(searchStateFromParams(searchStateToParams(state))).toEqual(state);
  });

  it('canonicalises params that spell out the defaults', () => {
    const params = new URLSearchParams(
      'type=model&sort=_score&order=desc&offset=0&limit=25&q=hiv'
    );
    expect(searchStateToParams(searchStateFromParams(params)).toString()).toBe(
      'q=hiv'
    );
  });
});

describe('hasExplicitFacetParams', () => {
  it.each(['', 'q=hiv&type=dataset&sort=name&order=asc&offset=25&limit=10'])(
    'reports no facet selection when only reserved params are present (%j)',
    (query) => {
      expect(hasExplicitFacetParams(new URLSearchParams(query))).toBe(false);
    }
  );

  it.each(['q=hiv&model_scales=cellular', 'created_at_to=2024-12-31'])(
    'reports a facet selection for terms and range params (%s)',
    (query) => {
      expect(hasExplicitFacetParams(new URLSearchParams(query))).toBe(true);
    }
  );
});

describe('removeFacetParams', () => {
  it('removes every value of a terms facet and leaves other params', () => {
    const params = new URLSearchParams(
      'q=hiv&model_scales=cellular&model_scales=tissue&organisms=human'
    );
    expect(removeFacetParams('model_scales', params).toString()).toBe(
      'q=hiv&organisms=human'
    );
  });

  it('removes both bounds of a range facet', () => {
    const params = new URLSearchParams(
      'created_at_from=2024-01-01&created_at_to=2024-12-31&model_scales=cellular'
    );
    expect(removeFacetParams('created_at', params).toString()).toBe(
      'model_scales=cellular'
    );
  });

  it('leaves the params it was given unchanged when removing one facet', () => {
    const input = new URLSearchParams('model_scales=cellular');
    removeFacetParams('model_scales', input);
    expect(input.toString()).toBe('model_scales=cellular');
  });
});

describe('removeAllFacetParams', () => {
  it('removes every facet param and keeps the reserved ones', () => {
    const params = new URLSearchParams(
      'q=hiv&type=dataset&sort=name&order=asc&offset=50&limit=10&model_scales=cellular&model_scales=tissue&created_at_from=2024-01-01&organisms=human'
    );
    expect(removeAllFacetParams(params).toString()).toBe(
      'q=hiv&type=dataset&sort=name&order=asc&offset=50&limit=10'
    );
  });

  it('leaves the params it was given unchanged when removing all facets', () => {
    const input = new URLSearchParams('q=hiv&model_scales=cellular');
    removeAllFacetParams(input);
    expect(input.toString()).toBe('q=hiv&model_scales=cellular');
  });
});
