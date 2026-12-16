import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { components } from '~/api/generated/schema';
import { renderWithProviders } from '~/test/render';
import { IODetailBlocks, ioDetailSubsections } from '../io-detail';

type IO = components['schemas']['IODetailDTO'];
type Parameter = components['schemas']['ParameterDTO'];
type Protocol = components['schemas']['ExperimentProtocolDTO'];

const ABSENT = '—Not recorded';

const BLANK_PROTOCOL: Protocol = {
  description: '',
  timestep: null,
  timestep_unit: '',
  duration: null,
  duration_unit: '',
  observables: [],
};

function parameter(overrides: Partial<Parameter> = {}): Parameter {
  return {
    name: 'p',
    unit: 'u',
    biological_meaning: 'm',
    description: '',
    ...overrides,
  };
}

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

function headers() {
  return screen.getAllByRole('columnheader').map((h) => h.textContent);
}

function rowCells(n: number) {
  return within(screen.getAllByRole('row')[n])
    .getAllByRole('cell')
    .map((c) => c.textContent);
}

function subheadings() {
  return screen
    .queryAllByRole('heading', { level: 3 })
    .map((h) => ({ id: h.id, label: h.textContent }));
}

function renderIO(io: IO | null | undefined) {
  return renderWithProviders(<IODetailBlocks io={io} />);
}

describe('IODetailBlocks', () => {
  it.each([null, undefined])('renders nothing for io %s', (io) => {
    renderIO(io);

    expect(screen.queryAllByRole('heading')).toEqual([]);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('renders no blocks for empty lists and a null protocol', () => {
    renderIO({
      parameters: [],
      initial_conditions: [],
      data_inputs: [],
      outputs: [],
      experiment_protocol: null,
    });

    expect(screen.queryAllByRole('heading')).toEqual([]);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  describe('parameters', () => {
    it('tabulates parameters by name, default, unit and biological meaning', () => {
      renderIO({
        parameters: [
          {
            name: 'k_on',
            default_value: 0.5,
            unit: '1/s',
            biological_meaning: 'Binding rate',
            description: 'ignored',
          },
        ],
      });

      expect(
        screen.getByRole('heading', { level: 3, name: 'Parameters' })
      ).toHaveAttribute('id', 'parameters');
      expect(headers()).toEqual(['Name', 'Default', 'Unit', 'Meaning']);
      expect(rowCells(1)).toEqual(['k_on', '0.5', '1/s', 'Binding rate']);
    });

    it('falls back from meaning to description, then marks missing meaning and unit as not recorded', () => {
      renderIO({
        parameters: [
          {
            name: 'a',
            default_value: 1,
            unit: '',
            biological_meaning: '',
            description: 'Rate constant',
          },
          {
            name: 'b',
            default_value: 2,
            unit: '',
            biological_meaning: '',
            description: '',
          },
        ],
      });

      expect(rowCells(1)).toEqual(['a', '1', ABSENT, 'Rate constant']);
      expect(rowCells(2)).toEqual(['b', '2', ABSENT, ABSENT]);
    });

    it.each<[unknown, string]>([
      [0, '0'],
      [false, 'false'],
      ['fast', 'fast'],
      [{ min: 0, max: 1 }, '{"min":0,"max":1}'],
      [[1, 2], '[1,2]'],
    ])(
      'formats a default of %j without [object Object]',
      (default_value, shown) => {
        renderIO({ parameters: [parameter({ default_value })] });

        expect(rowCells(1)[1]).toBe(shown);
      }
    );

    it.each([null, undefined, ''])(
      'marks a missing default (%j) as not recorded',
      (default_value) => {
        renderIO({ parameters: [parameter({ default_value })] });

        expect(rowCells(1)[1]).toBe(ABSENT);
      }
    );
  });

  it('tabulates initial conditions by name, value and unit', () => {
    renderIO({
      initial_conditions: [{ name: 'T0', value: 1000, unit: 'cells' }],
    });

    expect(
      screen.getByRole('heading', { level: 3, name: 'Initial conditions' })
    ).toHaveAttribute('id', 'initial-conditions');
    expect(headers()).toEqual(['Name', 'Value', 'Unit']);
    expect(rowCells(1)).toEqual(['T0', '1000', 'cells']);
  });

  it('tabulates data inputs, labelling each Required or Optional', () => {
    renderIO({
      data_inputs: [
        {
          name: 'patients.csv',
          format: 'csv',
          required: true,
          purpose: 'Cohort',
        },
        { name: 'extra', format: '', required: false, purpose: '' },
      ],
    });

    expect(
      screen.getByRole('heading', { level: 3, name: 'Data inputs' })
    ).toHaveAttribute('id', 'data-inputs');
    expect(headers()).toEqual(['Name', 'Format', 'Required', 'Purpose']);
    expect(rowCells(1)).toEqual(['patients.csv', 'csv', 'Required', 'Cohort']);
    expect(rowCells(2)).toEqual(['extra', ABSENT, 'Optional', ABSENT]);
  });

  it('tabulates outputs, using the quantity kind and falling back to the description', () => {
    renderIO({
      outputs: [
        {
          name: 'viral_load',
          quantity_kind: 'concentration',
          description: 'ignored',
          unit: 'copies/mL',
          format: 'csv',
          destination: '',
        },
        {
          name: 'summary',
          quantity_kind: '',
          description: 'Summary table',
          unit: '',
          format: '',
          destination: '',
        },
      ],
    });

    expect(
      screen.getByRole('heading', { level: 3, name: 'Outputs' })
    ).toHaveAttribute('id', 'outputs');
    expect(headers()).toEqual(['Name', 'Quantity', 'Unit', 'Format']);
    expect(rowCells(1)).toEqual([
      'viral_load',
      'concentration',
      'copies/mL',
      'csv',
    ]);
    expect(rowCells(2)).toEqual(['summary', 'Summary table', ABSENT, ABSENT]);
  });

  describe('experiment protocol', () => {
    it('describes the experiment protocol with timestep, duration and observables', () => {
      renderIO({
        experiment_protocol: {
          description: 'Infect at t=0 and follow for 100 days.',
          timestep: 0.1,
          timestep_unit: 'day',
          duration: 100,
          duration_unit: 'days',
          observables: ['viral_load', 'cd4_count'],
        },
      });

      expect(
        screen.getByRole('heading', { level: 3, name: 'Experiment protocol' })
      ).toHaveAttribute('id', 'experiment-protocol');
      expect(
        screen.getByText('Infect at t=0 and follow for 100 days.')
      ).toBeInTheDocument();
      expect(field('Timestep')).toHaveTextContent(exactly('0.1 day'));
      expect(field('Duration')).toHaveTextContent(exactly('100 days'));
      const observables = within(field('Observables'));
      expect(observables.getByText('viral_load')).toBeInTheDocument();
      expect(observables.getByText('cd4_count')).toBeInTheDocument();
    });

    it('shows a zero timestep and omits unset protocol parts', () => {
      renderIO({
        experiment_protocol: {
          ...BLANK_PROTOCOL,
          timestep: 0,
          timestep_unit: 's',
        },
      });

      expect(
        screen.getByRole('heading', { name: 'Experiment protocol' })
      ).toBeInTheDocument();
      expect(termLabels()).toEqual(['Timestep']);
      expect(field('Timestep')).toHaveTextContent(exactly('0 s'));
    });

    it('shows a protocol that has only a duration, without a unit', () => {
      renderIO({ experiment_protocol: { ...BLANK_PROTOCOL, duration: 100 } });

      expect(
        screen.getByRole('heading', { name: 'Experiment protocol' })
      ).toBeInTheDocument();
      expect(termLabels()).toEqual(['Duration']);
      expect(field('Duration')).toHaveTextContent(exactly('100'), {
        normalizeWhitespace: false,
      });
    });

    it('shows no Observables field when the protocol omits observables', () => {
      renderIO({
        experiment_protocol: {
          description: 'Infect at t=0.',
          timestep_unit: '',
          duration_unit: '',
        },
      });

      expect(screen.getByText('Infect at t=0.')).toBeInTheDocument();
      expect(termLabels()).toEqual([]);
    });

    it('hides a protocol that has nothing in it', () => {
      renderIO({ experiment_protocol: BLANK_PROTOCOL });

      expect(
        screen.queryByRole('heading', { name: 'Experiment protocol' })
      ).not.toBeInTheDocument();
    });
  });

  describe('subsections', () => {
    it('renders the blocks in order with the ids ioDetailSubsections lists', () => {
      const io: IO = {
        parameters: [parameter()],
        initial_conditions: [{ name: 'T0', unit: 'cells' }],
        data_inputs: [{ name: 'in', purpose: '', format: '', required: true }],
        outputs: [
          {
            name: 'out',
            description: '',
            quantity_kind: '',
            unit: '',
            format: '',
            destination: '',
          },
        ],
        experiment_protocol: { ...BLANK_PROTOCOL, description: 'x' },
      };
      renderIO(io);

      expect(subheadings()).toEqual(ioDetailSubsections(io));
      expect(ioDetailSubsections(io)).toEqual([
        { id: 'parameters', label: 'Parameters' },
        { id: 'initial-conditions', label: 'Initial conditions' },
        { id: 'data-inputs', label: 'Data inputs' },
        { id: 'outputs', label: 'Outputs' },
        { id: 'experiment-protocol', label: 'Experiment protocol' },
      ]);
    });

    it.each([null, undefined])('lists no blocks for io %s', (io) => {
      expect(ioDetailSubsections(io)).toEqual([]);
    });

    it('lists only populated blocks', () => {
      expect(
        ioDetailSubsections({
          outputs: [
            {
              name: 'out',
              description: '',
              quantity_kind: '',
              unit: '',
              format: '',
              destination: '',
            },
          ],
        })
      ).toEqual([{ id: 'outputs', label: 'Outputs' }]);
      expect(
        ioDetailSubsections({ experiment_protocol: BLANK_PROTOCOL })
      ).toEqual([]);
    });
  });
});
