import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { modelKeys } from '~/api/query/models';
import { deferred } from '~/test/deferred';
import {
  buildModelListItem,
  buildModelListResponse,
  buildSearchResult,
} from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { errorResponse, http, server } from '~/test/server';
import { DeletePendingReviewModal } from '../delete-pending-review-modal';

const model = buildSearchResult({ id: 'model-1', name: 'HIV Latency Model' });
const DETAIL =
  "Model 'model-1' is approved and publicly visible. Deletion of approved models is not permitted.";

function recordRequests() {
  const ids: string[] = [];
  server.use(
    http.delete('/api/v1/models/{model_id}', ({ params, response }) => {
      ids.push(params.model_id);
      return response(204).empty();
    })
  );
  return ids;
}

function failRequests() {
  server.use(
    http.delete('/api/v1/models/{model_id}', ({ response }) =>
      response.untyped(
        errorResponse(409, { code: 'model_already_approved', detail: DETAIL })
      )
    )
  );
}

function holdRequests() {
  const gate = deferred();
  server.use(
    http.delete('/api/v1/models/{model_id}', async ({ response }) => {
      await gate.promise;
      return response(204).empty();
    })
  );
  return gate.resolve;
}

async function setup(
  props: Partial<Parameters<typeof DeletePendingReviewModal>[0]> = {}
) {
  const onClose = vi.fn();
  const onDeleted = vi.fn();
  const ui = (extra: typeof props = {}) => (
    <DeletePendingReviewModal
      model={model}
      isOpen
      onClose={onClose}
      onDeleted={onDeleted}
      {...props}
      {...extra}
    />
  );
  const view = renderWithProviders(ui());
  const dialog = await screen.findByRole('dialog');
  return {
    ...view,
    ui,
    onClose,
    onDeleted,
    dialog,
    cancel: within(dialog).getByRole('button', { name: 'Cancel' }),
    del: within(dialog).getByRole('button', { name: 'Delete' }),
  };
}

describe('DeletePendingReviewModal', () => {
  it('names the model and warns that deletion is permanent', async () => {
    const { dialog } = await setup();

    expect(dialog).toHaveTextContent('Delete annotation');
    expect(dialog).toHaveTextContent('HIV Latency Model');
    expect(dialog).toHaveTextContent(
      'This will permanently remove the model record and all associated annotation files from the file system. This action cannot be undone.'
    );
  });

  it('Delete sends DELETE for this model', async () => {
    const ids = recordRequests();
    const { user, del } = await setup();

    await user.click(del);

    await waitFor(() => expect(ids).toEqual(['model-1']));
  });

  it('calls onDeleted, then onClose, once the delete succeeds', async () => {
    recordRequests();
    const calls: string[] = [];
    const onDeleted = vi.fn(() => calls.push('deleted'));
    const onClose = vi.fn(() => calls.push('closed'));
    const { user, del } = await setup({ onDeleted, onClose });

    await user.click(del);

    await waitFor(() => expect(calls).toEqual(['deleted', 'closed']));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('closes after a successful delete when no onDeleted is given', async () => {
    recordRequests();
    const { user, del, onClose } = await setup({ onDeleted: undefined });

    await user.click(del);

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('marks the pending-review list stale after a delete', async () => {
    recordRequests();
    const { user, del, onClose, queryClient } = await setup();
    queryClient.setQueryData(
      modelKeys.pendingReview(),
      buildModelListResponse([
        buildModelListItem({ registration_status: 'pending_review' }),
      ])
    );

    await user.click(del);
    await waitFor(() => expect(onClose).toHaveBeenCalled());

    expect(
      queryClient.getQueryState(modelKeys.pendingReview())?.isInvalidated
    ).toBe(true);
  });

  it("on failure shows 'Failed to delete annotation' with the server's message and stays open", async () => {
    failRequests();
    const { user, del, onClose, onDeleted } = await setup();

    await user.click(del);

    expect(
      await screen.findByRole('heading', {
        name: 'Failed to delete annotation',
      })
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(DETAIL);
    expect(onClose).not.toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
    expect(del).toBeEnabled();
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

  it('disables Cancel and Delete while the delete is pending', async () => {
    const release = holdRequests();
    const { user, del, cancel, onClose } = await setup();

    await user.click(del);

    await waitFor(() => expect(del).toBeDisabled());
    expect(cancel).toBeDisabled();
    release();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('hides the Close button while the delete is pending', async () => {
    const release = holdRequests();
    const { user, del, onClose } = await setup();
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();

    await user.click(del);

    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Close' })
      ).not.toBeInTheDocument()
    );
    release();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('ignores Escape while the delete is pending', async () => {
    const release = holdRequests();
    const { user, del, dialog, onClose } = await setup();

    await user.click(del);
    await waitFor(() => expect(del).toBeDisabled());
    await user.click(dialog);
    await user.keyboard('{Escape}');

    expect(onClose).not.toHaveBeenCalled();
    expect(dialog).toBeInTheDocument();
    release();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('does not show a previous failure after being closed and reopened', async () => {
    failRequests();
    const { user, del, cancel, rerender, ui } = await setup();
    await user.click(del);
    await screen.findByRole('alert');

    await user.click(cancel);
    rerender(ui({ isOpen: false }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    rerender(ui({ isOpen: true }));

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
