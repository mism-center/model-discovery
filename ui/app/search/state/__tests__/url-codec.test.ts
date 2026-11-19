import { describe, expect, it } from 'vitest';

import { searchStateFromParams, searchStateToParams } from '../url-codec';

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
});

describe('searchStateToParams', () => {
  it('round-trips through searchStateFromParams', () => {
    const state = searchStateFromParams(
      new URLSearchParams('q=hiv&model_scales=A&model_scales=B&offset=25')
    );
    expect(searchStateFromParams(searchStateToParams(state))).toEqual(state);
  });
});
