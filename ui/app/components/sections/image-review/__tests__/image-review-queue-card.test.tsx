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
import { ImageReviewQueueCard } from '../image-review-queue-card';

const model = buildModelListItem({
  id: 'model-1',
  name: 'HIV Latency Model',
  image_review_status: 'pending_image_check',
  containers: [
    {
      kind: 'docker',
      file: 'Dockerfile',
      image_name: 'mism/hiv-latency:1.0',
      registry: 'ghcr.io',
    },
  ],
});
const checker = { user: buildUser(), capabilities: { image_checker: true } };
const REASON = 'Base image is missing a pinned digest.';
const DETAIL = 'Model model-1 is not pending image check.';

interface Recorded {
  modelId: string;
  body: unknown;
}

function recordRequests(
  imageReviewStatus: 'image_approved' | 'image_rejected'
) {
  const requests: Recorded[] = [];
  server.use(
    http.post(
      '/api/v1/models/{model_id}/image-review',
      async ({ params, request, response }) => {
        requests.push({ modelId: params.model_id, body: await request.json() });
        return response(200).json(
          buildModelDetail({
            id: 'model-1',
            image_review_status: imageReviewStatus,
          })
        );
      }
    )
  );
  return requests;
}

function failRequests() {
  server.use(
    http.post('/api/v1/models/{model_id}/image-review', ({ response }) =>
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
    http.post(
      '/api/v1/models/{model_id}/image-review',
      async ({ response }) => {
        await gate;
        return response(200).json(
          buildModelDetail({
            id: 'model-1',
            image_review_status: 'image_approved',
          })
        );
      }
    )
  );
  return release;
}

function renderCard(card = model) {
  return renderWithProviders(<ImageReviewQueueCard model={card} />, checker);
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

describe('ImageReviewQueueCard', () => {
  it("shows the 'Image Pending Review' badge and links the title to the model page", () => {
    renderCard();

    expect(screen.getByText('Image Pending Review')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'HIV Latency Model' })
    ).toHaveAttribute('href', '/models/model-1');
  });

  it("shows the submitted container's kind, image, registry and Dockerfile", () => {
    renderCard();

    expect(
      screen.getByText(
        (_content, element) =>
          element?.textContent ===
          'docker · mism/hiv-latency:1.0 · ghcr.io (Dockerfile)'
      )
    ).toBeInTheDocument();
  });

  it('omits the separators for container fields that are empty', () => {
    renderCard(
      buildModelListItem({
        id: 'model-1',
        name: 'HIV Latency Model',
        containers: [
          { kind: 'docker', file: '', image_name: '', registry: '' },
        ],
      })
    );

    expect(screen.getByText('docker')).toBeInTheDocument();
    expect(screen.queryByText(/·/)).not.toBeInTheDocument();
    expect(screen.queryByText('()')).not.toBeInTheDocument();
  });

  it('renders without a container line when the model has no containers', () => {
    renderCard(
      buildModelListItem({ id: 'model-1', name: 'HIV Latency Model' })
    );

    expect(
      screen.getByRole('link', { name: 'HIV Latency Model' })
    ).toBeInTheDocument();
    expect(screen.queryByText('docker')).not.toBeInTheDocument();
  });

  it("Approve posts approve: true with an empty reason to the model's image-review endpoint, without a dialog", async () => {
    const requests = recordRequests('image_approved');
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

  it("Reject opens the 'Reject image' dialog for this model without sending a request", async () => {
    const { user } = renderCard();

    const dialog = await openDialog(user);

    expect(dialog).toHaveTextContent('Reject image');
    expect(dialog).toHaveTextContent('HIV Latency Model');
  });

  it('closes the dialog after a successful reject', async () => {
    const requests = recordRequests('image_rejected');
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
    recordRequests('image_rejected');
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
