import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { components } from '~/api/generated/schema';
import { buildModelDetail } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { BiologySection } from '../biology-section';

type Overrides = Partial<components['schemas']['ModelDetailResponse']>;

const ABSENCE =
  'No biological entities or processes have been recorded for this model.';

function field(label: string) {
  const terms = screen.getAllByRole('term');
  const i = terms.findIndex((t) => t.textContent === label);
  expect(i, `no field ${label}`).toBeGreaterThanOrEqual(0);
  return screen.getAllByRole('definition')[i];
}

function termLabels() {
  return screen.queryAllByRole('term').map((t) => t.textContent);
}

function renderSection(overrides: Overrides = {}) {
  return renderWithProviders(
    <BiologySection model={buildModelDetail(overrides)} />
  );
}

describe('BiologySection', () => {
  it("labels the section 'Biology' with its description", () => {
    renderSection();

    expect(
      screen.getByRole('heading', { level: 2, name: 'Biology' })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Organisms, entities and processes this model represents.'
      )
    ).toBeInTheDocument();
  });

  it.each<[string, Overrides]>([
    ['unset lists', {}],
    [
      'empty lists',
      {
        organisms: [],
        infectious_agents: [],
        health_conditions: [],
        biological_processes: [],
        molecular_entities: [],
        proteins_genes: [],
      },
    ],
  ])('states nothing is recorded for %s', (_, overrides) => {
    renderSection(overrides);

    expect(screen.getByText(ABSENCE)).toBeInTheDocument();
    expect(screen.queryAllByRole('term')).toEqual([]);
  });

  it('shows all six fields in order once any list has values, marking the rest not recorded', () => {
    renderSection({ organisms: ['Homo sapiens'] });

    expect(screen.queryByText(ABSENCE)).not.toBeInTheDocument();
    expect(termLabels()).toEqual([
      'Organisms',
      'Infectious agents',
      'Health conditions',
      'Biological processes',
      'Molecular entities',
      'Proteins / genes',
    ]);
    for (const label of [
      'Infectious agents',
      'Health conditions',
      'Biological processes',
      'Molecular entities',
      'Proteins / genes',
    ]) {
      expect(field(label)).toHaveTextContent('Not recorded');
    }
  });

  it.each<[string, keyof Overrides, string, string, string]>([
    [
      'Organisms',
      'organisms',
      'Homo sapiens',
      'Organisms',
      '/search?organisms=Homo+sapiens',
    ],
    [
      'Infectious agents',
      'infectious_agents',
      'HIV-1',
      'Infectious Agents',
      '/search?infectious_agents=HIV-1',
    ],
    [
      'Health conditions',
      'health_conditions',
      'AIDS',
      'Health Conditions',
      '/search?health_conditions=AIDS',
    ],
    [
      'Biological processes',
      'biological_processes',
      'apoptosis',
      'Biological Processes',
      '/search?biological_processes=apoptosis',
    ],
    [
      'Molecular entities',
      'molecular_entities',
      'IL-2',
      'Molecular Entities',
      '/search?molecular_entities=IL-2',
    ],
    [
      'Proteins / genes',
      'proteins_genes',
      'CD4',
      'Proteins / Genes',
      '/search?proteins_genes=CD4',
    ],
  ])(
    "links %s values to a search on that list's own facet",
    (label, prop, value, facetLabel, href) => {
      renderSection({ [prop]: [value] });

      expect(
        within(field(label)).getByRole('link', {
          name: `Search models where ${facetLabel} includes ${value}`,
        })
      ).toHaveAttribute('href', href);
    }
  );
});
