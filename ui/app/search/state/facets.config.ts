import type { FacetWidget, ResourceType } from './types';

export interface FacetConfig {
  /** Stable identifier used in URL params and React keys. */
  id: string;
  /** API field name. Used verbatim in aggs + filters. */
  field: string;
  /** Human label shown in the sidebar. */
  label: string;
  /** Widget renderer; also decides the facet's filter shape. */
  widget: FacetWidget;
  /** Which tabs expose this facet. */
  resourceTypes: ResourceType[];
  /**
   * Optional placeholder / helper hint shown when the facet is empty.
   */
  placeholder?: string;
  /**
   * When true, this facet is a UI-only control that never compiles into an
   * API filter or aggregation request. The value is still stored in URL
   * params via the normal facet codec, but request-builder.ts skips it.
   */
  uiOnly?: boolean;
  /** Display names for specific bucket keys, used instead of the bucket label. */
  bucketLabels?: Record<string, string>;
}

export const FACETS: readonly FacetConfig[] = [
  {
    id: 'mdsc.runnable',
    field: 'mdsc.runnable',
    label: 'Runnable',
    widget: 'toggle',
    resourceTypes: ['model'],
  },
  {
    id: 'catalogs',
    field: 'catalogs',
    label: 'Model Source',
    widget: 'terms',
    resourceTypes: ['model'],
    bucketLabels: { mdsc: 'MISM' },
  },
  {
    id: 'model_scales',
    field: 'model_scales',
    label: 'Model Scales',
    widget: 'terms',
    resourceTypes: ['model', 'dataset'],
  },
  {
    id: 'model_class',
    field: 'model_class',
    label: 'Model Class',
    widget: 'terms',
    resourceTypes: ['model'],
  },
  {
    id: 'formalism',
    field: 'formalism',
    label: 'Formalism',
    widget: 'terms',
    resourceTypes: ['model'],
  },
  {
    id: 'organisms',
    field: 'organisms',
    label: 'Organisms',
    widget: 'terms',
    resourceTypes: ['model', 'dataset'],
  },
  // Biology vocabularies (schema.md Section D). Several are unpopulated across
  // the whole corpus today and will render as empty facets until ingestion
  // fills them.
  {
    id: 'biological_processes',
    field: 'biological_processes',
    label: 'Biological Processes',
    widget: 'terms',
    resourceTypes: ['model', 'dataset'],
  },
  {
    id: 'molecular_entities',
    field: 'molecular_entities',
    label: 'Molecular Entities',
    widget: 'terms',
    resourceTypes: ['model', 'dataset'],
  },
  {
    id: 'infectious_agents',
    field: 'infectious_agents',
    label: 'Infectious Agents',
    widget: 'terms',
    resourceTypes: ['model', 'dataset'],
  },
  {
    id: 'health_conditions',
    field: 'health_conditions',
    label: 'Health Conditions',
    widget: 'terms',
    resourceTypes: ['model', 'dataset'],
  },
  {
    id: 'proteins_genes',
    field: 'proteins_genes',
    label: 'Proteins / Genes',
    widget: 'terms',
    resourceTypes: ['model', 'dataset'],
  },
  {
    id: 'topics',
    field: 'topics',
    label: 'Domains',
    widget: 'terms',
    resourceTypes: ['model', 'dataset'],
  },
  {
    id: 'format_tags',
    field: 'format_tags',
    label: 'Formats',
    widget: 'terms',
    resourceTypes: ['dataset'],
  },
  {
    id: 'created_at',
    field: 'created_at',
    label: 'Created',
    widget: 'range',
    resourceTypes: ['model', 'dataset'],
  },
];

/** Facets visible for a given tab. */
export function facetsForResourceType(
  resourceType: ResourceType
): readonly FacetConfig[] {
  return FACETS.filter((facet) => facet.resourceTypes.includes(resourceType));
}

/** Look up a facet by id. Returns undefined if the id is unknown. */
export function getFacetConfig(id: string): FacetConfig | undefined {
  return FACETS.find((facet) => facet.id === id);
}
