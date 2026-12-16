import { act, screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { buildIOSlot, buildSearchResult, buildUser } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { http, server } from '~/test/server';
import { RunControls } from '../run-controls';

const RUN_STARTED = {
  id: 'run-8',
  model_id: 'model-1',
  model_version: '1.0.0',
  status: 'registered',
  created_at: '2026-03-15T11:00:00Z',
};

const PERMISSION_TOOLTIP = "You don't have permission to run this model";

type Overrides = Parameters<typeof buildSearchResult>[0];

function renderControls(
  overrides: Overrides = {},
  options: {
    scale?: 'card' | 'page';
    user?: ReturnType<typeof buildUser> | null | 'loading';
  } = {}
) {
  const { scale, user = buildUser() } = options;
  return renderWithProviders(
    <RunControls
      model={buildSearchResult({
        id: 'model-1',
        name: 'HIV Latency Model',
        env_build_status: 'runnable',
        can_execute: true,
        ...overrides,
      })}
      scale={scale}
    />,
    { user }
  );
}

const runButton = () => screen.queryByRole('button', { name: /Run model/ });

// react-aria opens a tooltip on hover only once a pointermove has set the
// pointer modality, and user-event's first hover fires pointerenter before
// any move, so the pointer has to be on the page first.
async function hover(user: UserEvent, element: HTMLElement) {
  await user.pointer({ target: document.body });
  await user.hover(element);
}

describe('RunControls visibility', () => {
  it("renders nothing for a model that isn't runnable", () => {
    renderControls({ env_build_status: 'building' });

    expect(runButton()).toBeNull();
  });

  it('renders nothing for a signed-out visitor', () => {
    renderControls({}, { user: null });

    expect(runButton()).toBeNull();
  });

  it('renders nothing while the session is resolving', () => {
    renderControls({}, { user: 'loading' });

    expect(runButton()).toBeNull();
  });
});

describe('RunControls button', () => {
  it('is an enabled icon button named Run model in a result card', () => {
    renderControls();

    expect(screen.getByRole('button', { name: 'Run model' })).toBeEnabled();
  });

  it('labels the card button with a Run model tooltip on hover', async () => {
    const { user } = renderControls();

    await hover(user, screen.getByRole('button', { name: 'Run model' }));

    expect(await screen.findByRole('tooltip')).toHaveTextContent('Run model');
  });

  it('is disabled and explains why when the user may not run the model', async () => {
    const { user } = renderControls({ can_execute: false });

    const button = screen.getByRole('button', {
      name: 'Run model (permission required)',
    });
    await hover(user, button);

    expect(button).toBeDisabled();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      PERMISSION_TOOLTIP
    );
  });

  it('is a labelled Run model button on the detail page', () => {
    renderControls({}, { scale: 'page' });

    const button = screen.getByRole('button', { name: 'Run model' });
    expect(button).toHaveTextContent('Run model');
    expect(button).toBeEnabled();
  });

  it('shows no tooltip on the labelled detail-page button', async () => {
    const { user } = renderControls({}, { scale: 'page' });

    await hover(user, screen.getByRole('button', { name: 'Run model' }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('on the detail page, is disabled with the permission tooltip when not permitted', async () => {
    const { user } = renderControls({ can_execute: false }, { scale: 'page' });

    const button = screen.getByRole('button', { name: 'Run model' });
    await hover(user, button);

    expect(button).toBeDisabled();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      PERMISSION_TOOLTIP
    );
  });
});

describe('RunControls launch dialog', () => {
  const withDataset = {
    io_spec: { inputs: [buildIOSlot({ name: 'dataset' })] },
  };

  it('opens the launch dialog for this model', async () => {
    const { user } = renderControls(withDataset);

    await user.click(screen.getByRole('button', { name: 'Run model' }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Run model');
    expect(dialog).toHaveTextContent('HIV Latency Model');
    expect(
      within(dialog).getByRole('textbox', { name: 'dataset' })
    ).toBeInTheDocument();
  });

  it('starts each launch from a fresh form', async () => {
    const { user } = renderControls(withDataset);

    await user.click(screen.getByRole('button', { name: 'Run model' }));
    await screen.findByRole('dialog');
    await user.type(screen.getByRole('textbox', { name: 'dataset' }), 'res-1');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    await user.click(screen.getByRole('button', { name: 'Run model' }));

    await screen.findByRole('dialog');
    expect(screen.getByRole('textbox', { name: 'dataset' })).toHaveValue('');
  });

  it('closes the dialog once the run has started', async () => {
    server.use(
      http.post('/api/v1/models/{model_id}/runs', ({ response }) =>
        response(201).json(RUN_STARTED)
      )
    );
    const { user } = renderControls({ io_spec: null });

    await user.click(screen.getByRole('button', { name: 'Run model' }));
    await screen.findByRole('dialog');
    await user.click(screen.getByRole('button', { name: 'Launch run' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(await screen.findByText('Run started')).toBeInTheDocument();
  });
});
