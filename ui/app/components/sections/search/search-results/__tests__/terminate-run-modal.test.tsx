import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { runKeys } from '~/api/query/runs';
import { deferred } from '~/test/deferred';
import { buildRun } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { errorResponse, http, server } from '~/test/server';
import { TerminateRunModal } from '../terminate-run-modal';

const run = buildRun({ id: 'run-1', status: 'running' });

function recordRequests() {
  const ids: string[] = [];
  server.use(
    http.delete('/api/v1/runs/{run_id}', ({ params, response }) => {
      ids.push(params.run_id);
      return response(200).json({
        run: buildRun({ id: 'run-1', status: 'cancelled' }),
      });
    })
  );
  return ids;
}

function failRequests() {
  server.use(
    http.delete('/api/v1/runs/{run_id}', ({ response }) =>
      response.untyped(
        errorResponse(403, {
          code: 'forbidden',
          detail: 'Only the user who triggered this run may cancel it.',
        })
      )
    )
  );
}

function holdRequests() {
  const gate = deferred();
  server.use(
    http.delete('/api/v1/runs/{run_id}', async ({ response }) => {
      await gate.promise;
      return response(200).json({
        run: buildRun({ id: 'run-1', status: 'cancelled' }),
      });
    })
  );
  return gate.resolve;
}

async function setup() {
  const onClose = vi.fn();
  const ui = (isOpen: boolean) => (
    <TerminateRunModal run={run} isOpen={isOpen} onClose={onClose} />
  );
  const view = renderWithProviders(ui(true));
  const dialog = await screen.findByRole('dialog');
  return {
    ...view,
    ui,
    onClose,
    dialog,
    cancel: within(dialog).getByRole('button', { name: 'Cancel' }),
    confirm: within(dialog).getByRole('button', { name: 'Confirm' }),
  };
}

describe('TerminateRunModal', () => {
  it('cancels the run, caches the response, and closes', async () => {
    const run = buildRun({ id: 'run-1', status: 'running' });
    const cancelled = { run: { ...run, status: 'cancelled' } };
    const cancelledIds: string[] = [];
    server.use(
      http.delete('/api/v1/runs/{run_id}', ({ params, response }) => {
        cancelledIds.push(params.run_id);
        return response(200).json(cancelled);
      })
    );
    const onClose = vi.fn();

    const { user, queryClient } = renderWithProviders(
      <TerminateRunModal run={run} isOpen onClose={onClose} />
    );
    expect(await screen.findByRole('dialog')).toHaveTextContent(
      'Terminate run'
    );
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(cancelledIds).toEqual(['run-1']);
    expect(queryClient.getQueryData(runKeys.detail('run-1'))).toEqual(
      cancelled
    );
  });

  it("shows 'Terminate run', the run id and what terminating does", async () => {
    const { dialog } = await setup();

    expect(dialog).toHaveTextContent('Terminate run');
    expect(dialog).toHaveTextContent('run-1');
    expect(dialog).toHaveTextContent(
      'This will stop the run immediately. Any in-progress work will be discarded and the run will be marked as cancelled.'
    );
  });

  it("on failure shows 'Failed to terminate run' and stays open", async () => {
    failRequests();
    const { user, confirm, onClose } = await setup();

    await user.click(confirm);

    expect(
      await screen.findByRole('heading', { name: 'Failed to terminate run' })
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      "You don't have permission to do this."
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(confirm).toBeEnabled();
  });

  it('Cancel calls onClose without sending a request', async () => {
    const ids = recordRequests();
    const { user, cancel, onClose } = await setup();

    await user.click(cancel);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(ids).toEqual([]);
  });

  it("the dialog's Close button calls onClose without sending a request", async () => {
    const ids = recordRequests();
    const { user, onClose } = await setup();

    await user.click(screen.getByRole('button', { name: 'Close' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(ids).toEqual([]);
  });

  it('clicking outside the dialog calls onClose without sending a request', async () => {
    const ids = recordRequests();
    const { user, onClose } = await setup();

    await user.click(document.body);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(ids).toEqual([]);
  });

  it('disables Cancel and Confirm while the terminate is pending', async () => {
    const release = holdRequests();
    const { user, confirm, cancel, onClose } = await setup();

    await user.click(confirm);

    await waitFor(() => expect(confirm).toBeDisabled());
    expect(cancel).toBeDisabled();
    release();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('hides the Close button while the terminate is pending', async () => {
    const release = holdRequests();
    const { user, confirm, onClose } = await setup();

    await user.click(confirm);

    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Close' })
      ).not.toBeInTheDocument()
    );
    release();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('ignores Escape while the terminate is pending', async () => {
    const release = holdRequests();
    const { user, confirm, dialog, onClose } = await setup();

    await user.click(confirm);
    await waitFor(() => expect(confirm).toBeDisabled());
    await user.click(dialog);
    await user.keyboard('{Escape}');

    expect(onClose).not.toHaveBeenCalled();
    expect(dialog).toBeInTheDocument();
    release();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('does not show a previous failure after being closed and reopened', async () => {
    failRequests();
    const { user, confirm, cancel, rerender, ui } = await setup();
    await user.click(confirm);
    await screen.findByRole('alert');

    await user.click(cancel);
    rerender(ui(false));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    rerender(ui(true));

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
