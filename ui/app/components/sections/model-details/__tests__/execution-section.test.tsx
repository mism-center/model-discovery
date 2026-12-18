import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { components } from '~/api/generated/schema';
import { buildContainer, buildModelDetail, buildUser } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { ExecutionSection, executionSubsections } from '../execution-section';

type Schemas = components['schemas'];
type Overrides = Partial<Schemas['ModelDetailResponse']>;

const ABSENCE =
  'No execution environment has been recorded, so this model cannot be run from the portal.';

function exactly(text: string) {
  return new RegExp(
    `^${text.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`)}$`
  );
}

function withText(text: string) {
  return (_: string, element: Element | null) => element?.textContent === text;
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

function subheadings() {
  return screen
    .queryAllByRole('heading', { level: 3 })
    .map((h) => ({ id: h.id, label: h.textContent }));
}

function listItemTexts(root?: HTMLElement) {
  const items = root
    ? within(root).getAllByRole('listitem')
    : screen.getAllByRole('listitem');
  return items.map((li) => li.textContent);
}

function renderSection(overrides: Overrides = {}) {
  return renderWithProviders(
    <ExecutionSection model={buildModelDetail(overrides)} />
  );
}

function compute(
  overrides: Partial<Schemas['ComputeDTO']> = {}
): Schemas['ComputeDTO'] {
  return { parallelism: '', typical_runtime_unit: '', ...overrides };
}

function dependency(
  overrides: Partial<Schemas['DependencyDTO']> = {}
): Schemas['DependencyDTO'] {
  return {
    name: 'numpy',
    version_constraint: '',
    kind: 'runtime',
    group: '',
    ...overrides,
  };
}

const REVIEWED: Overrides = {
  containers: [buildContainer()],
  image_reviewed_by: 'grace',
  image_reviewed_at: '2026-03-15T12:00:00Z',
};

describe('ExecutionSection', () => {
  it("labels the section 'Execution' with its description", () => {
    renderSection();

    expect(
      screen.getByRole('heading', { level: 2, name: 'Execution' })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Runtime environment, dependencies, and compute requirements.'
      )
    ).toBeInTheDocument();
  });

  it('states that no execution environment is recorded when the model has none', () => {
    renderSection();

    expect(screen.getByText(ABSENCE)).toBeInTheDocument();
    expect(screen.queryAllByRole('term')).toEqual([]);
    expect(screen.queryAllByRole('heading', { level: 3 })).toEqual([]);
  });

  it("treats blank compute, blank tests, an 'unknown' environment and whitespace notes as nothing recorded", () => {
    renderSection({
      compute: {
        cpu_cores: null,
        memory_gb: null,
        gpu_required: null,
        parallelism: '',
        typical_runtime: null,
        typical_runtime_unit: '',
      },
      tests: { framework: '', invocation: '' },
      execution_type: 'unknown',
      execution_notes: '   ',
      dependencies: [],
      containers: [],
      entry_points: [],
    });

    expect(screen.getByText(ABSENCE)).toBeInTheDocument();
    expect(screen.queryAllByRole('term')).toEqual([]);
  });

  it.each<[string, Overrides]>([
    ['language_name', { language_name: 'Python' }],
    ['execution_type', { execution_type: 'docker' }],
    ['execution_notes', { execution_notes: 'Runs in about a minute.' }],
    ['compute', { compute: compute({ cpu_cores: 2 }) }],
    ['dependencies', { dependencies: [dependency()] }],
    ['containers', { containers: [buildContainer()] }],
    [
      'entry_points',
      { entry_points: [{ command: 'python run.py', purpose: '' }] },
    ],
    ['tests', { tests: { framework: 'pytest', invocation: '' } }],
  ])('leaves the empty state when only %s is recorded', (_, override) => {
    renderSection(override);

    expect(screen.queryByText(ABSENCE)).not.toBeInTheDocument();
  });

  it.each([
    ['Python', '3.11', 'Python 3.11'],
    ['Python', '', 'Python'],
  ])(
    'shows the language name joined with its version (%s, %s)',
    (language_name, language_version, expected) => {
      renderSection({ language_name, language_version });

      expect(field('Language')).toHaveTextContent(exactly(expected), {
        normalizeWhitespace: false,
      });
    }
  );

  it("shows execution_type as 'Environment'", () => {
    renderSection({ execution_type: 'docker' });

    expect(field('Environment')).toHaveTextContent(exactly('docker'));
  });

  it('omits Environment when execution_type is unset', () => {
    renderSection({ language_name: 'Python', execution_type: null });

    expect(termLabels()).not.toContain('Environment');
  });

  it('shows the execution notes', () => {
    renderSection({ execution_notes: 'Runs in about a minute on a laptop.' });

    expect(
      screen.getByText('Runs in about a minute on a laptop.')
    ).toBeInTheDocument();
  });

  it('does not surface execution_status', () => {
    renderSection({
      language_name: 'Python',
      execution_status: 'partially_characterized',
    });

    expect(screen.queryByText(/characterized/i)).not.toBeInTheDocument();
    expect(termLabels()).toEqual(['Language']);
  });

  describe('compute requirements', () => {
    it("lists compute requirements with units under a 'Compute requirements' subheading", () => {
      renderSection({
        compute: {
          cpu_cores: 4,
          memory_gb: 16,
          gpu_required: true,
          parallelism: 'mpi',
          typical_runtime: 30,
          typical_runtime_unit: 'minutes',
        },
      });

      expect(
        screen.getByRole('heading', {
          level: 3,
          name: 'Compute requirements',
        })
      ).toHaveAttribute('id', 'compute-requirements');
      expect(termLabels()).toEqual([
        'CPU cores',
        'Memory',
        'GPU',
        'Parallelism',
        'Typical runtime',
      ]);
      expect(field('CPU cores')).toHaveTextContent(exactly('4'));
      expect(field('Memory')).toHaveTextContent(exactly('16 GB'));
      expect(field('GPU')).toHaveTextContent(exactly('Required'));
      expect(field('Parallelism')).toHaveTextContent(exactly('mpi'));
      expect(field('Typical runtime')).toHaveTextContent(exactly('30 minutes'));
    });

    it('keeps zero cores and a false GPU flag, and omits unset compute rows', () => {
      renderSection({
        compute: {
          cpu_cores: 0,
          memory_gb: null,
          gpu_required: false,
          parallelism: '',
          typical_runtime: 45,
          typical_runtime_unit: '',
        },
      });

      expect(termLabels()).toEqual(['CPU cores', 'GPU', 'Typical runtime']);
      expect(field('CPU cores')).toHaveTextContent(exactly('0'));
      expect(field('GPU')).toHaveTextContent(exactly('Not required'));
      expect(field('Typical runtime')).toHaveTextContent(exactly('45'), {
        normalizeWhitespace: false,
      });
    });
  });

  it('groups dependencies by kind, defaulting a blank kind to runtime', () => {
    renderSection({
      dependencies: [
        dependency({ name: 'numpy', version_constraint: '>=1.26' }),
        dependency({ name: 'libxml2', kind: 'system' }),
        dependency({ name: 'scipy', kind: '' }),
      ],
    });

    expect(
      screen.getByRole('heading', { level: 3, name: 'Dependencies' })
    ).toHaveAttribute('id', 'dependencies');
    expect(termLabels()).toEqual(['runtime', 'system']);
    expect(listItemTexts(field('runtime'))).toEqual(['numpy >=1.26', 'scipy']);
    expect(listItemTexts(field('system'))).toEqual(['libxml2']);
  });

  describe('containers', () => {
    it('lists each container with its image, registry and file', () => {
      renderSection({
        containers: [
          buildContainer({
            kind: 'docker',
            image_name: 'ghcr.io/mism/hiv-latency:1.0.0',
            registry: 'ghcr.io',
            file: 'Dockerfile',
          }),
          buildContainer({
            kind: 'singularity',
            image_name: '',
            registry: '',
            file: 'model.sif',
          }),
        ],
      });

      expect(
        screen.getByRole('heading', { level: 3, name: 'Containers' })
      ).toHaveAttribute('id', 'containers');
      expect(listItemTexts()).toEqual([
        'docker · ghcr.io/mism/hiv-latency:1.0.0 · ghcr.io (Dockerfile)',
        'singularity (model.sif)',
      ]);
    });

    it("shows 'Pending image review' without the previous decision's reviewer", () => {
      renderSection({
        ...REVIEWED,
        image_review_status: 'pending_image_check',
        image_rejection_reason: 'Base image is not pinned.',
      });

      expect(screen.getByText('Pending image review')).toBeInTheDocument();
      expect(screen.queryByText(/grace/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Mar 2026/)).not.toBeInTheDocument();
      expect(
        screen.queryByText('Base image is not pinned.')
      ).not.toBeInTheDocument();
    });

    it("shows 'Image approved' with reviewer and month", () => {
      renderSection({ ...REVIEWED, image_review_status: 'image_approved' });

      expect(screen.getByText('Image approved')).toBeInTheDocument();
      expect(
        screen.getByText(withText('Image approved · grace · Mar 2026'))
      ).toBeInTheDocument();
    });

    it('shows the image reviewer without a date when none is recorded', () => {
      renderSection({
        ...REVIEWED,
        image_review_status: 'image_approved',
        image_reviewed_at: null,
      });

      expect(screen.getByText('· grace')).toBeInTheDocument();
    });

    it("shows 'Image rejected' with reviewer, month and the reason", () => {
      renderSection({
        ...REVIEWED,
        image_review_status: 'image_rejected',
        image_rejection_reason: 'Base image is not pinned.',
      });

      expect(screen.getByText('Image rejected')).toBeInTheDocument();
      expect(screen.getByText('· grace · Mar 2026')).toBeInTheDocument();
      expect(screen.getByText('Base image is not pinned.')).toBeInTheDocument();
    });

    it('hides a leftover rejection reason once the image is approved', () => {
      renderSection({
        containers: [buildContainer()],
        image_review_status: 'image_approved',
        image_reviewed_by: 'grace',
        image_rejection_reason: 'Old reason',
      });

      expect(screen.queryByText('Old reason')).not.toBeInTheDocument();
    });

    it.each(['not_applicable', 'needs_rebuild'])(
      'shows no image review line for %s',
      (image_review_status) => {
        renderSection({
          containers: [buildContainer()],
          image_reviewed_by: 'grace',
          image_review_status,
        });

        expect(
          screen.queryByText(
            /Pending image review|Image approved|Image rejected/
          )
        ).not.toBeInTheDocument();
        expect(screen.queryByText(/grace/)).not.toBeInTheDocument();
        expect(screen.queryByText(image_review_status)).not.toBeInTheDocument();
      }
    );
  });

  it('lists entry points with purpose and every argument, keeping an empty description in place', () => {
    renderSection({
      entry_points: [
        {
          command: 'python run.py',
          purpose: 'Run the simulation',
          arguments: [
            { name: '--steps', description: '', data_type: 'int', position: 0 },
            {
              name: '--seed',
              description: 'Random seed',
              data_type: 'int',
              position: 1,
            },
          ],
        },
      ],
    });

    expect(
      screen.getByRole('heading', { level: 3, name: 'Entry points' })
    ).toHaveAttribute('id', 'entry-points');
    expect(screen.getByText('python run.py')).toBeInTheDocument();
    expect(screen.getByText('Run the simulation')).toBeInTheDocument();
    expect(termLabels()).toEqual(['--steps', '--seed']);
    expect(field('--steps')).toBeEmptyDOMElement();
    expect(field('--seed')).toHaveTextContent('Random seed');
  });

  it('shows the purpose of an entry point without arguments, and the arguments of one without a purpose', () => {
    renderSection({
      entry_points: [
        { command: 'python run.py', purpose: 'Run the simulation' },
        {
          command: 'python fit.py',
          purpose: '',
          arguments: [
            {
              name: '--data',
              description: 'Input CSV',
              data_type: 'str',
              position: 0,
            },
          ],
        },
      ],
    });

    expect(screen.getByText('Run the simulation')).toBeInTheDocument();
    expect(termLabels()).toEqual(['--data']);
    expect(field('--data')).toHaveTextContent(exactly('Input CSV'));
  });

  it('badges only verified entry points, saying so on hover, and shows nothing for the rest', async () => {
    const { user } = renderSection({
      entry_points: [
        {
          command: 'python run.py',
          purpose: 'Run the simulation',
          verification: {
            status: 'verified',
            note: 'ran with END_TIME=10',
            job_id: 'job-1',
          },
        },
        {
          command: 'python fit.py',
          purpose: '',
          verification: {
            status: 'failed',
            note: 'RUNTIME_ERROR L3',
            job_id: 'job-1',
          },
        },
        { command: 'python plot.py', purpose: '' },
      ],
    });

    // One badge: the verified entry. Failed and never-built entries show
    // nothing on this page, and no build detail is surfaced.
    const badge = screen.getByRole('img', { name: 'Verified to Run' });
    const runItem = screen
      .getAllByRole('listitem')
      .find((li) => within(li).queryByText('python run.py'));
    expect(runItem).toBeDefined();
    expect(within(runItem!).getByRole('img')).toBe(badge);
    expect(screen.queryByText('ran with END_TIME=10')).not.toBeInTheDocument();
    expect(screen.queryByText('RUNTIME_ERROR L3')).not.toBeInTheDocument();

    // react-aria opens a tooltip on hover only after a pointermove has set the
    // pointer modality, so put the pointer on the page first.
    await user.pointer({ target: document.body });
    await user.hover(badge);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Verified to Run'
    );
  });

  it("shows the test framework and invocation under 'Tests'", () => {
    renderSection({
      tests: { framework: 'pytest', invocation: 'pytest tests/' },
    });

    expect(
      screen.getByRole('heading', { level: 3, name: 'Tests' })
    ).toHaveAttribute('id', 'tests');
    expect(screen.getByText('pytest')).toBeInTheDocument();
    expect(screen.getByText('pytest tests/')).toBeInTheDocument();
  });

  describe('subsections', () => {
    it('renders exactly the subheadings executionSubsections lists, in the same order and with the same ids', () => {
      const model = buildModelDetail({
        compute: compute({ cpu_cores: 4 }),
        dependencies: [dependency()],
        containers: [buildContainer()],
        entry_points: [{ command: 'python run.py', purpose: '' }],
        tests: { framework: 'pytest', invocation: '' },
      });
      renderWithProviders(<ExecutionSection model={model} />);

      expect(subheadings()).toEqual(executionSubsections(model));
      expect(executionSubsections(model)).toEqual([
        { id: 'compute-requirements', label: 'Compute requirements' },
        { id: 'dependencies', label: 'Dependencies' },
        { id: 'containers', label: 'Containers' },
        { id: 'entry-points', label: 'Entry points' },
        { id: 'tests', label: 'Tests' },
      ]);
    });

    it('renders no subheading for a block with nothing to show', () => {
      const model = buildModelDetail({
        language_name: 'Python',
        compute: compute({ cpu_cores: null }),
        tests: { framework: 'pytest', invocation: '' },
      });
      renderWithProviders(<ExecutionSection model={model} />);

      expect(subheadings()).toEqual([{ id: 'tests', label: 'Tests' }]);
      expect(subheadings()).toEqual(executionSubsections(model));
    });

    it('omits blocks with nothing to show', () => {
      expect(
        executionSubsections(
          buildModelDetail({
            language_name: 'Python',
            compute: compute({ cpu_cores: null }),
            tests: { framework: '', invocation: '' },
          })
        )
      ).toEqual([]);
      expect(
        executionSubsections(
          buildModelDetail({ tests: { framework: 'pytest', invocation: '' } })
        )
      ).toEqual([{ id: 'tests', label: 'Tests' }]);
    });
  });

  describe('container image action', () => {
    it("offers the owner 'Submit container image' alongside the empty-state statement", () => {
      renderWithProviders(<ExecutionSection model={buildModelDetail()} />, {
        user: buildUser(),
      });

      expect(screen.getByText(ABSENCE)).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Submit container image' })
      ).toBeInTheDocument();
    });

    it("offers the owner exactly one 'Resubmit container image' in the Containers block", () => {
      renderWithProviders(
        <ExecutionSection
          model={buildModelDetail({ containers: [buildContainer()] })}
        />,
        { user: buildUser() }
      );

      expect(
        screen.getAllByRole('button', { name: 'Resubmit container image' })
      ).toHaveLength(1);
    });
  });
});
