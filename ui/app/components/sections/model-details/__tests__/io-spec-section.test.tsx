import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { components } from '~/api/generated/schema';
import { buildModelDetail } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { IOSpecSection, ioSectionSubsections } from '../io-spec-section';

type Schemas = components['schemas'];
type IOSpec = Schemas['IOSpecDTO'];
type IO = Schemas['IODetailDTO'];

const ABSENCE =
  'This model has not been characterized, so its inputs and outputs are unknown.';

const PARAMETER: Schemas['ParameterDTO'] = {
  name: 'k_on',
  default_value: 0.5,
  unit: '1/s',
  biological_meaning: 'Binding rate',
  description: '',
};

const OUTPUT: Schemas['OutputDTO'] = {
  name: 'viral_load',
  description: '',
  quantity_kind: '',
  unit: '',
  format: '',
  destination: '',
};

const SLOT: Schemas['IOSlotDTO'] = {
  name: 'cohort',
  required: true,
  description: '',
};

const SCHEMA = { type: 'object', properties: { steps: { type: 'integer' } } };
const SCHEMA_TEXT = JSON.stringify(SCHEMA, null, 2);

function renderSection(io?: IO, io_spec?: IOSpec) {
  const model = buildModelDetail({ io, io_spec });
  const view = renderWithProviders(<IOSpecSection model={model} />);
  return { ...view, model };
}

function h3Names() {
  return screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
}

function anchoredSubheadings() {
  return screen
    .getAllByRole('heading', { level: 3 })
    .filter((h) => h.id !== '')
    .map((h) => ({ id: h.id, label: h.textContent }));
}

function schemaText() {
  return screen.getByText(SCHEMA_TEXT, { normalizer: (s) => s });
}

describe('IOSpecSection', () => {
  it("labels the section 'Inputs & outputs' with its description", () => {
    renderSection();

    expect(
      screen.getByRole('heading', { level: 2, name: 'Inputs & outputs' })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'The data this model consumes and produces when executed.'
      )
    ).toBeInTheDocument();
  });

  it('states the model is uncharacterized when it has no I/O at all', () => {
    renderSection();

    expect(screen.getByText(ABSENCE)).toBeInTheDocument();
  });

  it('treats empty lists and an empty parameters schema as no I/O', () => {
    renderSection(
      { parameters: [], outputs: [], experiment_protocol: null },
      { inputs: [], outputs: [], parameters_schema: {} }
    );

    expect(screen.getByText(ABSENCE)).toBeInTheDocument();
    expect(screen.queryByText('Parameters schema')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Inputs' })
    ).not.toBeInTheDocument();
  });

  it('shows the characterization blocks instead of the absence statement', () => {
    renderSection({ parameters: [PARAMETER] });

    expect(
      screen.getByRole('heading', { level: 3, name: 'Parameters' })
    ).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.queryByText(ABSENCE)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Run handshake' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Inputs' })
    ).not.toBeInTheDocument();
  });

  it.each<[string, IO]>([
    ['Initial conditions', { initial_conditions: [{ name: 'T0', unit: '' }] }],
    [
      'Data inputs',
      {
        data_inputs: [{ name: 'in', purpose: '', format: '', required: true }],
      },
    ],
    ['Outputs', { outputs: [OUTPUT] }],
    [
      'Experiment protocol',
      {
        experiment_protocol: {
          description: 'Infect at t=0.',
          timestep_unit: '',
          duration_unit: '',
        },
      },
    ],
  ])('shows the characterization when it has only %s', (heading, io) => {
    renderSection(io);

    expect(
      screen.getByRole('heading', { level: 3, name: heading })
    ).toBeInTheDocument();
    expect(screen.queryByText(ABSENCE)).not.toBeInTheDocument();
  });

  describe('slots', () => {
    it("shows Inputs and Outputs columns without a 'Run handshake' heading when only slots exist", () => {
      renderSection(undefined, { inputs: [SLOT], outputs: [] });

      expect(
        screen.getByRole('heading', { level: 3, name: 'Inputs' })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('heading', { level: 3, name: 'Outputs' })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: 'Run handshake' })
      ).not.toBeInTheDocument();
      expect(screen.getAllByText('None declared.')).toHaveLength(1);
      expect(screen.queryByText(ABSENCE)).not.toBeInTheDocument();
    });

    it('shows the slot columns when only outputs are declared', () => {
      renderSection(undefined, { outputs: [SLOT] });

      expect(
        within(screen.getByRole('list')).getByText('cohort')
      ).toBeInTheDocument();
      expect(screen.getByText('None declared.')).toBeInTheDocument();
      expect(screen.queryByText(ABSENCE)).not.toBeInTheDocument();
    });

    it('lists each slot with its name, a Required badge only when required, description and tags', () => {
      renderSection(undefined, {
        inputs: [
          {
            name: 'cohort',
            required: true,
            description: 'Patient cohort',
            tags: ['csv', 'clinical'],
          },
          { name: 'seed', required: false, description: '', tags: [] },
        ],
        outputs: [],
      });

      const items = screen.getAllByRole('listitem');
      const first = within(items[0]);
      expect(first.getByText('cohort')).toBeInTheDocument();
      expect(first.getByText('Required')).toBeInTheDocument();
      expect(first.getByText('Patient cohort')).toBeInTheDocument();
      expect(first.getByText('csv')).toBeInTheDocument();
      expect(first.getByText('clinical')).toBeInTheDocument();
      const second = within(items[1]);
      expect(second.getByText('seed')).toBeInTheDocument();
      expect(second.queryByText('Required')).not.toBeInTheDocument();
    });

    it("places a 'Run handshake' subheading after the characterization when both exist", () => {
      renderSection({ parameters: [PARAMETER] }, { inputs: [SLOT] });

      expect(h3Names()).toEqual([
        'Parameters',
        'Run handshake',
        'Inputs',
        'Outputs',
      ]);
      expect(
        screen.getByRole('heading', { level: 3, name: 'Run handshake' })
      ).toHaveAttribute('id', 'run-handshake');
    });
  });

  describe('parameters schema', () => {
    it("shows the parameters schema as indented JSON under 'Parameters schema'", () => {
      renderSection(undefined, { parameters_schema: SCHEMA });

      expect(screen.getByText('Parameters schema')).toBeInTheDocument();
      expect(schemaText()).toBeInTheDocument();
      expect(screen.queryByText(ABSENCE)).not.toBeInTheDocument();
    });

    it('lets the schema box receive keyboard focus', async () => {
      const model = buildModelDetail({
        io_spec: { parameters_schema: SCHEMA },
      });
      const { user } = renderWithProviders(<IOSpecSection model={model} />);

      await user.click(screen.getByText('Parameters schema'));
      await user.tab();

      expect(schemaText()).toHaveFocus();
    });
  });

  describe('subsections', () => {
    it.each<[string, IO | undefined, IOSpec | undefined, unknown[]]>([
      [
        'characterization and slots',
        { parameters: [PARAMETER] },
        { inputs: [SLOT] },
        [
          { id: 'parameters', label: 'Parameters' },
          { id: 'run-handshake', label: 'Run handshake' },
        ],
      ],
      [
        'characterization only',
        { parameters: [PARAMETER] },
        undefined,
        [{ id: 'parameters', label: 'Parameters' }],
      ],
      [
        'characterization and output slots',
        { parameters: [PARAMETER] },
        { outputs: [SLOT] },
        [
          { id: 'parameters', label: 'Parameters' },
          { id: 'run-handshake', label: 'Run handshake' },
        ],
      ],
      [
        'characterization and a schema but no slots',
        { parameters: [PARAMETER] },
        { parameters_schema: SCHEMA },
        [{ id: 'parameters', label: 'Parameters' }],
      ],
      ['slots only', undefined, { outputs: [SLOT] }, []],
      ['neither', undefined, undefined, []],
    ])(
      "ioSectionSubsections appends 'Run handshake' only when characterization and slots both exist (%s)",
      (_, io, io_spec, expected) => {
        expect(ioSectionSubsections(buildModelDetail({ io, io_spec }))).toEqual(
          expected
        );
      }
    );

    it('renders exactly the anchored subheadings ioSectionSubsections lists', () => {
      const { model } = renderSection(
        { parameters: [PARAMETER], outputs: [OUTPUT] },
        { inputs: [SLOT] }
      );

      expect(anchoredSubheadings()).toEqual(ioSectionSubsections(model));
    });
  });
});
