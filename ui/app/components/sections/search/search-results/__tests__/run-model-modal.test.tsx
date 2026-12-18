import { useState, type ComponentProps } from 'react';
import { act, screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { modelKeys } from '~/api/query/models';
import { runKeys } from '~/api/query/runs';
import {
  buildArgument,
  buildEntryPoint,
  buildIOSlot,
  buildModelDetail,
  buildModelRunsResponse,
  buildSearchResult,
  buildUserRunsResponse,
} from '~/test/factories';
import { deferred } from '~/test/deferred';
import { renderWithProviders } from '~/test/render';
import { errorResponse, http, server } from '~/test/server';
import {
  RunModelModal,
  UNVERIFIED_ENTRY_POINT_WARNING,
} from '../run-model-modal';

const RUN_STARTED = {
  id: 'run-8',
  model_id: 'model-1',
  model_version: '1.0.0',
  status: 'registered',
  created_at: '2026-03-15T11:00:00Z',
};

interface Call {
  modelId: string;
  body: unknown;
}

function recordLaunches(
  calls: Call[],
  started: typeof RUN_STARTED = RUN_STARTED
) {
  server.use(
    http.post(
      '/api/v1/models/{model_id}/runs',
      async ({ params, request, response }) => {
        calls.push({ modelId: params.model_id, body: await request.json() });
        return response(201).json(started);
      }
    )
  );
}

type Props = ComponentProps<typeof RunModelModal>;

function renderModal(
  model: Props['model'],
  props: Partial<Omit<Props, 'model'>> = {}
) {
  const onClose = vi.fn();
  const view = renderWithProviders(
    <RunModelModal model={model} isOpen onClose={onClose} {...props} />
  );
  return { ...view, onClose };
}

function Launcher(props: Props) {
  const [open, setOpen] = useState(true);
  return open ? (
    <RunModelModal
      {...props}
      isOpen
      onClose={() => {
        props.onClose();
        setOpen(false);
      }}
    />
  ) : null;
}

function renderLauncher(
  model: Props['model'],
  options: Parameters<typeof renderWithProviders>[1] = {}
) {
  const onClose = vi.fn();
  const view = renderWithProviders(
    <Launcher model={model} isOpen onClose={onClose} />,
    options
  );
  return { ...view, onClose };
}

const entryPointTrigger = () =>
  screen.getByRole('button', { name: /Entry point/ });

// The listbox must be queried synchronously after the click here: that is what
// shows the absence check in expectPickerLocked isn't just early.
async function openEntryPoints(user: UserEvent) {
  await user.click(entryPointTrigger());
  return screen.getByRole('listbox', { hidden: true });
}

async function selectEntryPoint(user: UserEvent, name: string) {
  const listbox = await openEntryPoints(user);
  await user.click(within(listbox).getByRole('option', { name, hidden: true }));
}

async function expectPickerLocked(user: UserEvent) {
  await user.click(entryPointTrigger());
  expect(
    screen.queryByRole('listbox', { hidden: true })
  ).not.toBeInTheDocument();
}

async function replaceText(user: UserEvent, field: string, text: string) {
  const input = screen.getByRole('textbox', { name: field });
  await user.clear(input);
  if (text) await user.type(input, text);
}

const launchButton = () => screen.getByRole('button', { name: 'Launch run' });

const twoEntryPoints = () => [
  buildEntryPoint({
    command: 'python a.py',
    purpose: 'Run the full simulation',
    arguments: [
      buildArgument({
        name: 'steps',
        default: 10,
        description: 'Number of time steps',
      }),
      buildArgument({ name: 'seed' }),
    ],
  }),
  buildEntryPoint({
    command: 'python b.py',
    purpose: 'Run a short smoke test',
    arguments: [buildArgument({ name: 'steps', default: 5 })],
  }),
];

const replayEntryPoints = () => [
  buildEntryPoint({
    command: 'python a.py',
    arguments: [buildArgument({ name: 'steps', default: 10 })],
  }),
  buildEntryPoint({
    command: 'python b.py',
    arguments: [
      buildArgument({ name: 'steps', default: 5 }),
      buildArgument({ name: 'seed', default: 1 }),
    ],
  }),
];

const datasetAndConfig = (configRequired: boolean) => ({
  inputs: [
    buildIOSlot({ name: 'dataset', required: true }),
    buildIOSlot({ name: 'config', required: configRequired }),
  ],
});

const MESSAGES = {
  imageRejected:
    "This model's container image was rejected during review. The owner must resubmit it before this model can run.",
  imagePending:
    "This model's container image is still pending review. It can't run until a reviewer approves the image.",
  rejected:
    "This model's metadata was rejected during review. The owner must resubmit it before this model can run.",
  pending:
    "This model's metadata is pending annotation review. It can't run until it's approved.",
  other: "This model hasn't completed metadata review and can't run yet.",
};

describe('RunModelModal form', () => {
  it("heads the dialog with Run model and the model's name", async () => {
    renderModal(buildSearchResult({ name: 'HIV Latency Model' }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Run model');
    expect(dialog).toHaveTextContent('HIV Latency Model');
  });

  it('says the model takes no custom input and allows launching when it declares no inputs', async () => {
    renderModal(buildSearchResult({ io_spec: null, entry_points: [] }));

    await screen.findByRole('dialog');
    expect(
      screen.getByText("This model doesn't accept a custom input dataset.")
    ).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(launchButton()).toBeEnabled();
  });

  it('labels one field per declared input, with its description and required marker', async () => {
    renderModal(
      buildSearchResult({
        io_spec: {
          inputs: [
            buildIOSlot({
              name: 'dataset',
              required: true,
              description: 'Initial cell counts',
            }),
            buildIOSlot({ name: 'config', required: false }),
          ],
        },
      })
    );

    await screen.findByRole('dialog');
    const dataset = screen.getByRole('textbox', { name: 'dataset' });
    expect(dataset).toBeRequired();
    expect(dataset).toHaveAccessibleDescription('Initial cell counts');
    expect(dataset).toHaveValue('');
    expect(screen.getByRole('textbox', { name: 'config' })).not.toBeRequired();
  });

  it('keeps Launch disabled until every required input has a non-blank value', async () => {
    const { user } = renderModal(
      buildSearchResult({ io_spec: datasetAndConfig(false) })
    );

    await screen.findByRole('dialog');
    expect(launchButton()).toBeDisabled();

    await replaceText(user, 'dataset', '   ');
    expect(launchButton()).toBeDisabled();

    await replaceText(user, 'dataset', 'res-1');
    expect(screen.getByRole('textbox', { name: 'config' })).toHaveValue('');
    expect(launchButton()).toBeEnabled();
  });

  it('launches with trimmed resource ids in declared order and no entry point index when none are declared', async () => {
    const calls: Call[] = [];
    recordLaunches(calls);
    const { user } = renderModal(
      buildSearchResult({
        id: 'model-1',
        io_spec: datasetAndConfig(true),
        entry_points: [],
      })
    );

    await screen.findByRole('dialog');
    await replaceText(user, 'dataset', ' res-1 ');
    await replaceText(user, 'config', 'res-2');
    await user.click(launchButton());

    await waitFor(() =>
      expect(calls).toEqual([
        {
          modelId: 'model-1',
          body: {
            input_resource_ids: ['res-1', 'res-2'],
            entrypoint_index: null,
            arguments: {},
            notes: '',
            mode: 'batch',
          },
        },
      ])
    );
  });

  it('shows no entry point picker when the model declares none', async () => {
    renderModal(buildSearchResult({ entry_points: [] }));

    await screen.findByRole('dialog');
    expect(
      screen.queryByRole('button', { name: /Entry point/ })
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Arguments')).not.toBeInTheDocument();
  });

  it('shows no Arguments section for an entry point that declares none', async () => {
    renderModal(
      buildSearchResult({
        entry_points: [
          buildEntryPoint({ command: 'python a.py', arguments: undefined }),
        ],
      })
    );

    await screen.findByRole('dialog');
    expect(entryPointTrigger()).toHaveTextContent('python a.py');
    expect(screen.queryByText('Arguments')).not.toBeInTheDocument();
  });

  it('preselects the first entry point and seeds its arguments from their declared defaults', async () => {
    renderModal(buildSearchResult({ entry_points: twoEntryPoints() }));

    await screen.findByRole('dialog');
    // Purpose on the picker, command under it.
    expect(entryPointTrigger()).toHaveTextContent('Run the full simulation');
    expect(screen.getByText('python a.py')).toBeInTheDocument();
    expect(screen.getByText('Arguments')).toBeInTheDocument();
    const steps = screen.getByRole('textbox', { name: 'steps' });
    expect(steps).toHaveValue('10');
    expect(steps).toHaveAccessibleDescription('Number of time steps');
    expect(screen.getByRole('textbox', { name: 'seed' })).toHaveValue('');
  });

  it('names an entry point with a blank command by its position', async () => {
    const { user } = renderModal(
      buildSearchResult({
        entry_points: [
          buildEntryPoint({ command: 'python a.py' }),
          buildEntryPoint({ command: '  ' }),
        ],
      })
    );

    await screen.findByRole('dialog');
    const listbox = await openEntryPoints(user);

    expect(
      within(listbox).getByRole('option', { name: 'python a.py', hidden: true })
    ).toBeInTheDocument();
    expect(
      within(listbox).getByRole('option', {
        name: 'Entry point 2',
        hidden: true,
      })
    ).toBeInTheDocument();
  });

  it('disables the picker when there is only one entry point', async () => {
    const { user } = renderModal(
      buildSearchResult({
        entry_points: [buildEntryPoint({ command: 'python a.py' })],
      })
    );

    await screen.findByRole('dialog');
    expect(entryPointTrigger()).toHaveTextContent('python a.py');
    await expectPickerLocked(user);
  });

  it("switching entry points shows the new one's purpose and re-seeds its arguments from its own defaults", async () => {
    const { user } = renderModal(
      buildSearchResult({ entry_points: twoEntryPoints() })
    );

    await screen.findByRole('dialog');
    await replaceText(user, 'steps', '99');
    await selectEntryPoint(user, 'Run a short smoke test');

    expect(entryPointTrigger()).toHaveTextContent('Run a short smoke test');
    expect(entryPointTrigger()).not.toHaveTextContent(
      'Run the full simulation'
    );
    expect(screen.getByText('python b.py')).toBeInTheDocument();
    expect(screen.queryByText('python a.py')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'steps' })).toHaveValue('5');
    expect(
      screen.queryByRole('textbox', { name: 'seed' })
    ).not.toBeInTheDocument();
  });

  it("lists entry points by purpose with their command and status, and shows the chosen one's status on the picker", async () => {
    const { user } = renderModal(
      buildSearchResult({
        entry_points: [
          buildEntryPoint({
            command: 'python a.py',
            purpose: 'Run the study',
            verification: { status: 'verified', note: '', job_id: 'j' },
          }),
          buildEntryPoint({
            command: 'python b.py',
            purpose: 'Compute the grid',
            verification: { status: 'failed', note: 'TIMEOUT L3', job_id: 'j' },
          }),
          buildEntryPoint({ command: 'python c.py' }),
        ],
      })
    );

    await screen.findByRole('dialog');
    expect(
      within(entryPointTrigger()).getByText('Verified')
    ).toBeInTheDocument();

    const listbox = await openEntryPoints(user);
    const option = (name: string) =>
      within(listbox).getByRole('option', { name, hidden: true });
    expect(
      within(option('Run the study')).getByText('python a.py')
    ).toBeInTheDocument();
    expect(
      within(option('Run the study')).getByText('Verified')
    ).toBeInTheDocument();
    expect(
      within(option('Compute the grid')).getByText('python b.py')
    ).toBeInTheDocument();
    expect(
      within(option('Compute the grid')).getByText('Not verified')
    ).toBeInTheDocument();
    // No purpose: the command is the title, not repeated underneath it.
    expect(
      within(option('python c.py')).getAllByText('python c.py')
    ).toHaveLength(1);
    expect(
      within(option('python c.py')).getByText('Not verified')
    ).toBeInTheDocument();
    // The build's failure detail is not shown to the person launching.
    expect(screen.queryByText(/TIMEOUT/)).not.toBeInTheDocument();

    await user.click(option('Compute the grid'));
    expect(
      within(entryPointTrigger()).getByText('Not verified')
    ).toBeInTheDocument();
  });

  it('warns when the chosen entry point is not verified to run, but still allows launching', async () => {
    const { user } = renderModal(
      buildSearchResult({
        entry_points: [
          buildEntryPoint({
            command: 'python a.py',
            verification: { status: 'verified', note: '', job_id: 'j' },
          }),
          buildEntryPoint({
            command: 'python b.py',
            verification: {
              status: 'failed',
              note: 'RUNTIME_ERROR L3',
              job_id: 'j',
            },
          }),
          buildEntryPoint({ command: 'python c.py' }),
        ],
      })
    );

    await screen.findByRole('dialog');
    expect(
      screen.queryByText(UNVERIFIED_ENTRY_POINT_WARNING)
    ).not.toBeInTheDocument();

    await selectEntryPoint(user, 'python b.py');
    expect(
      screen.getByText(UNVERIFIED_ENTRY_POINT_WARNING)
    ).toBeInTheDocument();
    // Generic on purpose: the build's failure detail is not shown.
    expect(screen.queryByText('RUNTIME_ERROR L3')).not.toBeInTheDocument();
    expect(launchButton()).toBeEnabled();

    // Never built at all reads the same.
    await selectEntryPoint(user, 'python c.py');
    expect(
      screen.getByText(UNVERIFIED_ENTRY_POINT_WARNING)
    ).toBeInTheDocument();
  });

  it("launches with the chosen entry point's index and its trimmed argument values, omitting blank ones", async () => {
    const calls: Call[] = [];
    recordLaunches(calls);
    const { user } = renderModal(
      buildSearchResult({
        id: 'model-1',
        io_spec: null,
        entry_points: [
          buildEntryPoint({
            command: 'python a.py',
            arguments: [buildArgument({ name: 'steps', default: 10 })],
          }),
          buildEntryPoint({
            command: 'python b.py',
            arguments: [
              buildArgument({ name: 'steps', default: 5 }),
              buildArgument({ name: 'seed' }),
              buildArgument({ name: 'label', default: 'x' }),
            ],
          }),
        ],
      })
    );

    await screen.findByRole('dialog');
    await selectEntryPoint(user, 'python b.py');
    await replaceText(user, 'steps', ' 250 ');
    await replaceText(user, 'label', '   ');
    await user.click(launchButton());

    await waitFor(() =>
      expect(calls).toEqual([
        {
          modelId: 'model-1',
          body: {
            input_resource_ids: [],
            entrypoint_index: 1,
            arguments: { steps: '250' },
            notes: '',
            mode: 'batch',
          },
        },
      ])
    );
  });

  it('passes a requested interactive mode through to the launch', async () => {
    const calls: Call[] = [];
    recordLaunches(calls);
    const { user } = renderModal(buildSearchResult({ io_spec: null }), {
      mode: 'interactive',
    });

    await screen.findByRole('dialog');
    await user.click(launchButton());

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].body).toEqual({
      input_resource_ids: [],
      entrypoint_index: null,
      arguments: {},
      notes: '',
      mode: 'interactive',
    });
  });
});

describe('RunModelModal rerun prefill', () => {
  it('prefills inputs from a prior run by position, ignoring extra values', async () => {
    const calls: Call[] = [];
    recordLaunches(calls);
    const { user } = renderModal(
      buildSearchResult({ io_spec: datasetAndConfig(false) }),
      { initialInputResourceIds: ['res-a', 'res-b', 'res-c'] }
    );

    await screen.findByRole('dialog');
    expect(screen.getByRole('textbox', { name: 'dataset' })).toHaveValue(
      'res-a'
    );
    expect(screen.getByRole('textbox', { name: 'config' })).toHaveValue(
      'res-b'
    );
    await user.click(launchButton());

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].body).toEqual({
      input_resource_ids: ['res-a', 'res-b'],
      entrypoint_index: null,
      arguments: {},
      notes: '',
      mode: 'batch',
    });
  });

  it('leaves an input blank where the prior run supplied no value', async () => {
    renderModal(buildSearchResult({ io_spec: datasetAndConfig(true) }), {
      initialInputResourceIds: ['res-a'],
    });

    await screen.findByRole('dialog');
    expect(screen.getByRole('textbox', { name: 'config' })).toHaveValue('');
    expect(launchButton()).toBeDisabled();
  });

  it("preselects the prior run's entry point by command and fills its arguments from the prior run over defaults", async () => {
    renderModal(buildSearchResult({ entry_points: replayEntryPoints() }), {
      initialEntrypointCommand: 'python b.py',
      initialParameters: { steps: 250 },
    });

    await screen.findByRole('dialog');
    expect(entryPointTrigger()).toHaveTextContent('python b.py');
    expect(screen.getByRole('textbox', { name: 'steps' })).toHaveValue('250');
    expect(screen.getByRole('textbox', { name: 'seed' })).toHaveValue('1');
  });

  it("preselects the prior run's entry point with its defaults when the prior run recorded no argument values", async () => {
    renderModal(buildSearchResult({ entry_points: replayEntryPoints() }), {
      initialEntrypointCommand: 'python b.py',
    });

    await screen.findByRole('dialog');
    expect(entryPointTrigger()).toHaveTextContent('python b.py');
    expect(screen.getByRole('textbox', { name: 'steps' })).toHaveValue('5');
    expect(screen.getByRole('textbox', { name: 'seed' })).toHaveValue('1');
  });

  it("relaunches with the prior run's entry point and argument values, dropping arguments it no longer declares", async () => {
    const calls: Call[] = [];
    recordLaunches(calls);
    const { user } = renderModal(
      buildSearchResult({ id: 'model-1', entry_points: replayEntryPoints() }),
      {
        initialEntrypointCommand: 'python b.py',
        initialParameters: { steps: 250, retired: 'x' },
      }
    );

    await screen.findByRole('dialog');
    await user.click(launchButton());

    await waitFor(() =>
      expect(calls).toEqual([
        {
          modelId: 'model-1',
          body: {
            input_resource_ids: [],
            entrypoint_index: 1,
            arguments: { steps: '250', seed: '1' },
            notes: '',
            mode: 'batch',
          },
        },
      ])
    );
  });

  it("falls back to the first entry point with plain defaults when the prior run's command no longer exists", async () => {
    renderModal(buildSearchResult({ entry_points: replayEntryPoints() }), {
      initialEntrypointCommand: 'python old.py',
      initialParameters: { steps: 250 },
    });

    await screen.findByRole('dialog');
    expect(entryPointTrigger()).toHaveTextContent('python a.py');
    expect(screen.getByRole('textbox', { name: 'steps' })).toHaveValue('10');
  });

  it("restores the prior run's values when the user returns to the replayed entry point", async () => {
    const { user } = renderModal(
      buildSearchResult({ entry_points: replayEntryPoints() }),
      {
        initialEntrypointCommand: 'python b.py',
        initialParameters: { steps: 250 },
      }
    );

    await screen.findByRole('dialog');
    await selectEntryPoint(user, 'python a.py');
    expect(screen.getByRole('textbox', { name: 'steps' })).toHaveValue('10');

    await selectEntryPoint(user, 'python b.py');
    expect(screen.getByRole('textbox', { name: 'steps' })).toHaveValue('250');
  });

  it("relaunches with the prior run's values after the user switches away and back", async () => {
    const calls: Call[] = [];
    recordLaunches(calls);
    const { user } = renderModal(
      buildSearchResult({ id: 'model-1', entry_points: replayEntryPoints() }),
      {
        initialEntrypointCommand: 'python b.py',
        initialParameters: { steps: 250 },
      }
    );

    await screen.findByRole('dialog');
    await selectEntryPoint(user, 'python a.py');
    await selectEntryPoint(user, 'python b.py');
    await user.click(launchButton());

    await waitFor(() =>
      expect(calls).toEqual([
        {
          modelId: 'model-1',
          body: {
            input_resource_ids: [],
            entrypoint_index: 1,
            arguments: { steps: '250', seed: '1' },
            notes: '',
            mode: 'batch',
          },
        },
      ])
    );
  });
});

describe('RunModelModal review gates', () => {
  it.each([
    [
      'blocks launching with an explanation when the container image was rejected',
      { image_review_status: 'image_rejected' },
      MESSAGES.imageRejected,
    ],
    [
      'blocks launching while the container image awaits review',
      { image_review_status: 'pending_image_check' },
      MESSAGES.imagePending,
    ],
    [
      "blocks launching when the model's metadata was rejected",
      { registration_status: 'rejected' },
      MESSAGES.rejected,
    ],
    [
      "blocks launching while the model's metadata awaits annotation review",
      { registration_status: 'pending_review' },
      MESSAGES.pending,
    ],
    [
      'blocks launching with a general message for any other unapproved registration',
      { registration_status: 'draft' },
      MESSAGES.other,
    ],
  ])('%s', async (_title, overrides, message) => {
    renderModal(buildModelDetail(overrides));

    await screen.findByRole('dialog');
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(launchButton()).toBeDisabled();
  });

  it('does not block a search result that carries no review statuses', async () => {
    renderModal(buildSearchResult({ io_spec: null }));

    await screen.findByRole('dialog');
    for (const message of Object.values(MESSAGES)) {
      expect(screen.queryByText(message)).not.toBeInTheDocument();
    }
    expect(launchButton()).toBeEnabled();
  });

  it('does not block an approved model whose image needs no review', async () => {
    renderModal(
      buildModelDetail({
        registration_status: 'approved',
        image_review_status: 'not_applicable',
      })
    );

    await screen.findByRole('dialog');
    for (const message of Object.values(MESSAGES)) {
      expect(screen.queryByText(message)).not.toBeInTheDocument();
    }
    expect(launchButton()).toBeEnabled();
  });
});

const noInputs = () =>
  buildSearchResult({
    id: 'model-1',
    name: 'HIV Latency Model',
    io_spec: null,
  });

describe('RunModelModal launch outcome', () => {
  it('announces the started run with a link to it and closes', async () => {
    recordLaunches([]);
    const { user, onClose } = renderLauncher(noInputs());

    await screen.findByRole('dialog');
    await user.click(launchButton());

    const toast = await screen.findByRole('alertdialog', {
      name: 'Run started',
    });
    expect(toast).toHaveTextContent('HIV Latency Model is now running.');
    expect(
      within(toast).getByRole('link', { name: 'View run' })
    ).toHaveAttribute('href', '/runs?run=run-8');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('encodes the run id in the View run link', async () => {
    recordLaunches([], { ...RUN_STARTED, id: 'run 8&x' });
    const { user } = renderLauncher(noInputs());

    await screen.findByRole('dialog');
    await user.click(launchButton());

    const toast = await screen.findByRole('alertdialog', {
      name: 'Run started',
    });
    expect(
      within(toast).getByRole('link', { name: 'View run' })
    ).toHaveAttribute('href', '/runs?run=run%208%26x');
  });

  it('View run opens the run and dismisses the toast', async () => {
    recordLaunches([]);
    const { user, location } = renderLauncher(noInputs(), {
      routes: [{ path: '/runs', Component: () => <p>Runs page</p> }],
    });

    await screen.findByRole('dialog');
    await user.click(launchButton());
    const toast = await screen.findByRole('alertdialog', {
      name: 'Run started',
    });
    await user.click(within(toast).getByRole('link', { name: 'View run' }));

    expect(await screen.findByText('Runs page')).toBeInTheDocument();
    expect(location().pathname).toBe('/runs');
    expect(location().search).toBe('?run=run-8');
    await waitFor(() =>
      expect(screen.queryByText('Run started')).not.toBeInTheDocument()
    );
  });

  it.each(['Control', 'Meta', 'Shift', 'Alt'])(
    'a modified click (%s) on View run leaves the toast open',
    async (modifier) => {
      recordLaunches([]);
      const { user, location } = renderLauncher(noInputs());

      await screen.findByRole('dialog');
      await user.click(launchButton());
      const toast = await screen.findByRole('alertdialog', {
        name: 'Run started',
      });
      const link = within(toast).getByRole('link', { name: 'View run' });
      await user.keyboard(`{${modifier}>}`);
      await user.click(link);
      await user.keyboard(`{/${modifier}}`);
      await act(() => new Promise((resolve) => setTimeout(resolve, 400)));

      expect(screen.getByText('Run started')).toBeInTheDocument();
      expect(location().pathname).toBe('/');
    }
  );

  it('Dismiss closes the toast', async () => {
    recordLaunches([]);
    const { user } = renderLauncher(noInputs());

    await screen.findByRole('dialog');
    await user.click(launchButton());
    await screen.findByRole('alertdialog', { name: 'Run started' });
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));

    await waitFor(() =>
      expect(screen.queryByText('Run started')).not.toBeInTheDocument()
    );
  });

  it('marks every run list stale after a launch', async () => {
    recordLaunches([]);
    const { user, queryClient } = renderLauncher(noInputs());
    queryClient.setQueryData(runKeys.user(), buildUserRunsResponse());
    queryClient.setQueryData(
      runKeys.byModel('model-1'),
      buildModelRunsResponse()
    );
    queryClient.setQueryData(modelKeys.detail('model-1'), buildModelDetail());

    await screen.findByRole('dialog');
    await user.click(launchButton());
    await screen.findByRole('alertdialog', { name: 'Run started' });

    expect(queryClient.getQueryState(runKeys.user())?.isInvalidated).toBe(true);
    expect(
      queryClient.getQueryState(runKeys.byModel('model-1'))?.isInvalidated
    ).toBe(true);
    expect(
      queryClient.getQueryState(modelKeys.detail('model-1'))?.isInvalidated
    ).toBe(false);
  });

  it('locks the form while the launch is in flight', async () => {
    const gate = deferred();
    server.use(
      http.post('/api/v1/models/{model_id}/runs', async ({ response }) => {
        await gate.promise;
        return response(201).json(RUN_STARTED);
      })
    );
    const { user } = renderModal(
      buildSearchResult({
        io_spec: { inputs: [buildIOSlot({ name: 'dataset', required: true })] },
        entry_points: [
          buildEntryPoint({
            command: 'python a.py',
            arguments: [buildArgument({ name: 'steps' })],
          }),
          buildEntryPoint({ command: 'python b.py' }),
        ],
      })
    );

    await screen.findByRole('dialog');
    await replaceText(user, 'dataset', 'res-1');
    await user.click(launchButton());

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Launch run/ })).toBeDisabled()
    );
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: 'dataset' })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: 'steps' })).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: 'Close' })
    ).not.toBeInTheDocument();
    await expectPickerLocked(user);
    gate.resolve();
    await act(() => gate.promise);
  });

  it('ignores Escape while the launch is in flight', async () => {
    const gate = deferred();
    server.use(
      http.post('/api/v1/models/{model_id}/runs', async ({ response }) => {
        await gate.promise;
        return response(201).json(RUN_STARTED);
      })
    );
    const { user, onClose } = renderModal(buildSearchResult({ io_spec: null }));

    const dialog = await screen.findByRole('dialog');
    await user.click(launchButton());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Launch run/ })).toBeDisabled()
    );
    // Disabling the focused Launch button drops focus to the body, where
    // Escape never reaches the dialog; put focus back inside it first.
    await user.click(dialog);
    await user.keyboard('{Escape}');

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    gate.resolve();
    await act(() => gate.promise);
  });

  it('shows why a launch failed and stays open', async () => {
    server.use(
      http.post('/api/v1/models/{model_id}/runs', ({ response }) =>
        response.untyped(
          errorResponse(409, {
            code: 'conflict',
            detail: 'This model has no container image to run.',
          })
        )
      )
    );
    const { user, onClose } = renderModal(buildSearchResult({ io_spec: null }));

    await screen.findByRole('dialog');
    await user.click(launchButton());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Failed to launch run');
    expect(alert).toHaveTextContent(
      'This model has no container image to run.'
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText('Run started')).not.toBeInTheDocument();
  });

  it('lets the user try again after a failure, clearing the old error', async () => {
    const gate = deferred();
    let count = 0;
    server.use(
      http.post('/api/v1/models/{model_id}/runs', async ({ response }) => {
        count += 1;
        if (count === 1) {
          return response.untyped(
            errorResponse(409, {
              code: 'conflict',
              detail: 'This model has no container image to run.',
            })
          );
        }
        await gate.promise;
        return response(201).json(RUN_STARTED);
      })
    );
    const { user } = renderModal(buildSearchResult({ io_spec: null }));

    await screen.findByRole('dialog');
    await user.click(launchButton());
    await screen.findByRole('alert');
    expect(launchButton()).toBeEnabled();
    await user.click(launchButton());

    await waitFor(() => expect(count).toBe(2));
    expect(screen.queryByText('Failed to launch run')).not.toBeInTheDocument();
    gate.resolve();
    await act(() => gate.promise);
  });

  it('Cancel closes without launching', async () => {
    const calls: Call[] = [];
    recordLaunches(calls);
    const { user, onClose } = renderModal(buildSearchResult());

    await screen.findByRole('dialog');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([]);
  });

  it('closes when the user clicks outside it', async () => {
    const { user, onClose } = renderModal(buildSearchResult({ io_spec: null }));

    await screen.findByRole('dialog');
    await user.click(document.body);

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
