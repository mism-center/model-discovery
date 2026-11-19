import { screen, waitFor } from '@testing-library/react';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import {
  buildErrorResponse,
  buildModelDetail,
  buildModelListItem,
  buildUser,
} from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { http, server } from '~/test/server';
import { ReviewQueueCard } from '../review-queue-card';

const model = buildModelListItem({
  id: 'model-1',
  name: 'HIV Latency Model',
  owner: 'owner-1',
  registration_status: 'pending_review',
  description: 'Agent-based model of HIV latency in CD4+ T cells.',
});
const reviewer = {
  user: buildUser({ sub: 'reviewer-1' }),
  capabilities: { upload_reviewer: true },
};
const REASON = 'Missing entry point documentation.';
const DETAIL = 'Model model-1 is not pending review.';

interface Recorded {
  modelId: string;
  body: unknown;
}

function recordRequests(registrationStatus: 'approved' | 'rejected') {
  const requests: Recorded[] = [];
  server.use(
    http.post(
      '/api/v1/models/{model_id}/review',
      async ({ params, request, response }) => {
        requests.push({ modelId: params.model_id, body: await request.json() });
        return response(200).json(
          buildModelDetail({
            id: 'model-1',
            registration_status: registrationStatus,
          })
        );
      }
    )
  );
  return requests;
}

function failRequests() {
  server.use(
    http.post('/api/v1/models/{model_id}/review', ({ response }) =>
      response.untyped(
        HttpResponse.json(
          buildErrorResponse({
            code: 'invalid_state_transition',
            detail: DETAIL,
          }),
          { status: 400 }
        )
      )
    )
  );
}

function holdRequests() {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.post('/api/v1/models/{model_id}/review', async ({ response }) => {
      await gate;
      return response(200).json(
        buildModelDetail({ id: 'model-1', registration_status: 'approved' })
      );
    })
  );
  return release;
}

function renderCard(
  options: Parameters<typeof renderWithProviders>[1] = reviewer
) {
  return renderWithProviders(<ReviewQueueCard model={model} />, options);
}

function approveButton() {
  return screen.getByRole('button', { name: 'Approve' });
}

function rejectButton() {
  return screen.getByRole('button', { name: 'Reject' });
}

async function openDialog(user: ReturnType<typeof renderCard>['user']) {
  await user.click(rejectButton());
  return screen.findByRole('dialog');
}

async function waitForDialogToClose() {
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  );
}

describe('ReviewQueueCard', () => {
  it("shows the 'Annotation Pending Review' badge and links the title to the model page", () => {
    renderCard();

    expect(screen.getByText('Annotation Pending Review')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'HIV Latency Model' })
    ).toHaveAttribute('href', '/models/model-1');
  });

  it('shows the model description under the title', () => {
    renderCard();

    expect(
      screen.getByText('Agent-based model of HIV latency in CD4+ T cells.')
    ).toBeInTheDocument();
  });

  it('enables Approve and Reject for an upload_reviewer who does not own the model', () => {
    renderCard();

    expect(approveButton()).toBeEnabled();
    expect(rejectButton()).toBeEnabled();
  });

  it("enables Approve and Reject for the model's owner without the upload_reviewer capability", () => {
    renderCard({ user: buildUser({ sub: 'owner-1' }) });

    expect(approveButton()).toBeEnabled();
    expect(rejectButton()).toBeEnabled();
  });

  it('disables Approve and Reject for a signed-in user who is neither the owner nor an upload_reviewer', () => {
    renderCard({
      user: buildUser({ sub: 'someone-else' }),
      capabilities: { image_checker: true, uploader: true, executor: true },
    });

    expect(approveButton()).toBeDisabled();
    expect(rejectButton()).toBeDisabled();
  });

  it('disables Approve and Reject when signed out', () => {
    renderCard({});

    expect(approveButton()).toBeDisabled();
    expect(rejectButton()).toBeDisabled();
  });

  it("Approve posts approve: true with an empty reason to the model's review endpoint, without a dialog", async () => {
    const requests = recordRequests('approved');
    const { user } = renderCard();

    await user.click(approveButton());

    await waitFor(() =>
      expect(requests).toEqual([
        { modelId: 'model-1', body: { approve: true, reason: '' } },
      ])
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('disables Approve and Reject while the approval is pending', async () => {
    const release = holdRequests();
    const { user } = renderCard();
    const approve = approveButton();
    const reject = rejectButton();

    await user.click(approve);

    await waitFor(() => expect(approve).toBeDisabled());
    expect(reject).toBeDisabled();
    release();
    await waitFor(() => expect(approve).toBeEnabled());
    expect(reject).toBeEnabled();
  });

  it("shows 'Failed to approve' with the server's message when approval fails, and re-enables the actions", async () => {
    failRequests();
    const { user } = renderCard();

    await user.click(approveButton());

    expect(
      await screen.findByRole('heading', { name: 'Failed to approve' })
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(DETAIL);
    expect(approveButton()).toBeEnabled();
    expect(rejectButton()).toBeEnabled();
  });

  it("Reject opens the 'Reject metadata' dialog for this model without sending a request", async () => {
    const { user } = renderCard();

    const dialog = await openDialog(user);

    expect(dialog).toHaveTextContent('Reject metadata');
    expect(dialog).toHaveTextContent('HIV Latency Model');
  });

  it('closes the dialog after a successful reject', async () => {
    const requests = recordRequests('rejected');
    const { user } = renderCard();

    await openDialog(user);
    await user.type(screen.getByRole('textbox', { name: 'Reason' }), REASON);
    await user.click(rejectButton());

    await waitForDialogToClose();
    expect(requests).toEqual([
      { modelId: 'model-1', body: { approve: false, reason: REASON } },
    ]);
  });

  it('reopening the dialog after Cancel starts with an empty reason', async () => {
    const { user } = renderCard();

    await openDialog(user);
    await user.type(
      screen.getByRole('textbox', { name: 'Reason' }),
      'Draft reason'
    );
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitForDialogToClose();
    await user.click(rejectButton());

    expect(await screen.findByRole('textbox', { name: 'Reason' })).toHaveValue(
      ''
    );
  });

  it('reopening the dialog after a failed reject shows no stale error', async () => {
    failRequests();
    const { user } = renderCard();

    await openDialog(user);
    await user.type(screen.getByRole('textbox', { name: 'Reason' }), REASON);
    await user.click(rejectButton());
    await screen.findByRole('heading', { name: 'Failed to reject' });
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitForDialogToClose();
    await openDialog(user);

    expect(
      screen.queryByRole('heading', { name: 'Failed to reject' })
    ).not.toBeInTheDocument();
  });

  it('reopening the dialog after a successful reject starts with an empty reason', async () => {
    recordRequests('rejected');
    const { user } = renderCard();

    await openDialog(user);
    await user.type(screen.getByRole('textbox', { name: 'Reason' }), REASON);
    await user.click(rejectButton());
    await waitForDialogToClose();
    await user.click(rejectButton());

    expect(await screen.findByRole('textbox', { name: 'Reason' })).toHaveValue(
      ''
    );
  });
});
