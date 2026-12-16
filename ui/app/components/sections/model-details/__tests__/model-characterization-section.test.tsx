import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { components } from '~/api/generated/schema';
import { buildModelDetail } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { ModelCharacterizationSection } from '../model-characterization-section';

type Overrides = Partial<components['schemas']['ModelDetailResponse']>;

const ABSENCE =
  'This model has not been characterized, so its class, formalism and dynamics are unknown.';

function exactly(text: string) {
  return new RegExp(
    `^${text.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`)}$`
  );
}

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
    <ModelCharacterizationSection model={buildModelDetail(overrides)} />
  );
}

describe('ModelCharacterizationSection', () => {
  it("labels the section 'Model characterization' with its description", () => {
    renderSection();

    expect(
      screen.getByRole('heading', {
        level: 2,
        name: 'Model characterization',
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'How this model is classified mathematically and dynamically.'
      )
    ).toBeInTheDocument();
  });

  it('states the model is uncharacterized when nothing is recorded', () => {
    renderSection();

    expect(screen.getByText(ABSENCE)).toBeInTheDocument();
    expect(screen.queryAllByRole('term')).toEqual([]);
  });

  it("treats the 'unknown' sentinel and a null multiscale as uncharacterized", () => {
    renderSection({
      determinism: 'unknown',
      time_dynamics: 'Unknown',
      spatial: ' unknown ',
      multiscale: null,
      model_class: [],
      formalism: [],
    });

    expect(screen.getByText(ABSENCE)).toBeInTheDocument();
  });

  it.each<Overrides>([
    { model_class: ['agent-based'] },
    { formalism: ['ODE'] },
    { determinism: 'deterministic' },
    { time_dynamics: 'continuous' },
    { spatial: '3D' },
    { multiscale: true },
    { multiscale: false },
  ])('shows the six fields when only %j is recorded', (overrides) => {
    renderSection(overrides);

    expect(screen.queryByText(ABSENCE)).not.toBeInTheDocument();
    expect(termLabels()).toEqual([
      'Model class',
      'Formalism',
      'Determinism',
      'Time dynamics',
      'Spatial',
      'Multiscale',
    ]);
  });

  it.each<[string, keyof Overrides, string, string]>([
    ['Determinism', 'determinism', ' stochastic ', 'Stochastic'],
    ['Time dynamics', 'time_dynamics', 'event-driven', 'Event-driven'],
    ['Spatial', 'spatial', 'non-spatial', 'Non-spatial'],
    ['Spatial', 'spatial', '3D', '3D'],
  ])(
    'sentence-cases %s %j as %s without altering the rest',
    (label, prop, value, shown) => {
      renderSection({ [prop]: value });

      expect(field(label)).toHaveTextContent(exactly(shown));
    }
  );

  it("shows 'Not recorded' for an 'unknown' value beside other data", () => {
    renderSection({ model_class: ['agent-based'], determinism: 'unknown' });

    expect(field('Determinism')).toHaveTextContent('Not recorded');
    expect(field('Determinism')).not.toHaveTextContent('Unknown');
  });

  it.each<[boolean | null | undefined, string]>([
    [true, 'Yes'],
    [false, 'No'],
    [null, 'Not recorded'],
    [undefined, 'Not recorded'],
  ])('shows multiscale %s as %s', (multiscale, shown) => {
    renderSection({ model_class: ['agent-based'], multiscale });

    expect(field('Multiscale')).toHaveTextContent(exactly(shown));
  });

  it('links model class and formalism values to their facet searches', () => {
    renderSection({ model_class: ['agent-based'], formalism: ['ODE'] });

    expect(
      within(field('Model class')).getByRole('link', {
        name: 'Search models where Model Class includes agent-based',
      })
    ).toHaveAttribute('href', '/search?model_class=agent-based');
    expect(
      within(field('Formalism')).getByRole('link', {
        name: 'Search models where Formalism includes ODE',
      })
    ).toHaveAttribute('href', '/search?formalism=ODE');
  });
});
