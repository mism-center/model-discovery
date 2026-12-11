import type { ModelDetailResponse } from '~/api/endpoints/models';
import {
  Field,
  SectionAbsence,
  SectionCard,
  TermChipList,
  hasItems,
} from './primitives';

/**
 * The biological subject matter. Pairs with model characterization — that
 * section is the mathematics, this one is what the mathematics is about — so the
 * two sit together rather than being split by the operational sections.
 *
 * `organisms` lives here rather than under provenance: the schema classifies it
 * as scientific metadata (schema.md `biology.species`), and it is the most
 * orienting biological fact, so it leads.
 */
export function BiologySection({ model }: { model: ModelDetailResponse }) {
  const hasContent = [
    model.organisms,
    model.infectious_agents,
    model.health_conditions,
    model.biological_processes,
    model.molecular_entities,
    model.proteins_genes,
  ].some((values) => hasItems(values));

  return (
    <SectionCard
      title="Biology"
      description="Organisms, entities and processes this model represents."
    >
      {hasContent ? (
        <dl className="grid gap-5 sm:grid-cols-2">
          <Field label="Organisms">
            <TermChipList terms={model.organisms} facet="organisms" />
          </Field>
          <Field label="Infectious agents">
            <TermChipList
              terms={model.infectious_agents}
              facet="infectious_agents"
            />
          </Field>
          <Field label="Health conditions">
            <TermChipList
              terms={model.health_conditions}
              facet="health_conditions"
            />
          </Field>
          <Field label="Biological processes">
            <TermChipList
              terms={model.biological_processes}
              facet="biological_processes"
            />
          </Field>
          <Field label="Molecular entities">
            <TermChipList
              terms={model.molecular_entities}
              facet="molecular_entities"
            />
          </Field>
          <Field label="Proteins / genes">
            <TermChipList terms={model.proteins_genes} facet="proteins_genes" />
          </Field>
        </dl>
      ) : (
        <SectionAbsence>
          No biological entities or processes have been recorded for this model.
        </SectionAbsence>
      )}
    </SectionCard>
  );
}
