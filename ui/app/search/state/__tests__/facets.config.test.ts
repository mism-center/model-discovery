import { describe, expect, it } from 'vitest';

import {
  FACETS,
  facetsForResourceType,
  getFacetConfig,
} from '../facets.config';
import type { FacetConfig } from '../facets.config';

const RESERVED = ['q', 'type', 'sort', 'order', 'offset', 'limit'];

function paramNames(facet: FacetConfig): string[] {
  if (facet.widget === 'range') return [`${facet.id}_from`, `${facet.id}_to`];
  return [facet.id];
}

describe('facetsForResourceType', () => {
  it("lists the Models tab's facets, including the status facets the sidebar hides", () => {
    const ids = facetsForResourceType('model').map((f) => f.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'registration_status',
        'image_review_status',
        'source_repository',
        'model_scales',
        'model_class',
        'formalism',
        'organisms',
        'execution_type',
        'owner',
        'created_at',
      ])
    );
    expect(ids).not.toContain('format_tags');
  });

  it('keeps model-only facets off the Datasets tab', () => {
    const ids = facetsForResourceType('dataset').map((f) => f.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'format_tags',
        'model_scales',
        'organisms',
        'owner',
        'created_at',
      ])
    );
    expect(ids).not.toContain('registration_status');
    expect(ids).not.toContain('image_review_status');
    expect(ids).not.toContain('source_repository');
    expect(ids).not.toContain('model_class');
    expect(ids).not.toContain('formalism');
    expect(ids).not.toContain('execution_type');
  });
});

describe('getFacetConfig', () => {
  it('looks a facet up by its id', () => {
    expect(getFacetConfig('model_scales')).toMatchObject({
      id: 'model_scales',
      field: 'model_scales',
      label: 'Model Scales',
      widget: 'terms',
    });
  });

  it('returns undefined for an id that is not a facet', () => {
    expect(getFacetConfig('not_a_facet')).toBeUndefined();
    expect(getFacetConfig('q')).toBeUndefined();
  });
});

describe('FACETS', () => {
  it('gives every facet a unique id', () => {
    const ids = FACETS.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("keeps every facet's URL params distinct from each other and from the reserved params", () => {
    const names = FACETS.flatMap((f) => paramNames(f));
    expect(new Set(names).size).toBe(names.length);
    for (const key of RESERVED) {
      expect(names).not.toContain(key);
    }
  });
});
