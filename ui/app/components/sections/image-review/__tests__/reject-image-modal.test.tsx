import { screen, waitFor, within } from '@testing-library/react';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import {
  buildErrorResponse,
  buildModelDetail,
  buildModelListItem,
} from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { http, server } from '~/test/server';
import { RejectImageModal } from '../reject-image-modal';

const model = buildModelListItem({
  id: 'model-1',
  name: 'HIV Latency Model',
  image_review_status: 'pending_image_check',
});
const REASON = 'Base image is missing a pinned digest.';
const DETAIL = 'Model model-1 is not pending image check.';

interface Recorded {
  modelId: string;
  body: unknown;
}

function recordRequests() {
  const requests: Recorded[] = [];
  server.use(
    http.post(
      '/api/v1/models/{model_id}/image-review',
      async ({ params, request, response }) => {
        requests.push({ modelId: params.model_id, body: await request.json() });
        return response(200).json(
          buildModelDetail({
            id: 'model-1',
            image_review_status: 'image_rejected',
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
            image_review_status: 'image_rejected',
          })
        );
      }
    )
  );
  return release;
}

async function setup() {
  const onClose = vi.fn();
  const view = renderWithProviders(
    <RejectImageModal model={model} isOpen onClose={onClose} />
  );
  const dialog = await screen.findByRole('dialog');
  return {
    ...view,
    onClose,
    dialog,
    reason: screen.getByRole('textbox', { name: 'Reason' }),
    reject: within(dialog).getByRole('button', { name: 'Reject' }),
    cancel: within(dialog).getByRole('button', { name: 'Cancel' }),
  };
}

describe('RejectImageModal', () => {
  it("shows 'Reject image' and the model's name", async () => {
    const { dialog } = await setup();

    expect(dialog).toHaveTextContent('Reject image');
    expect(dialog).toHaveTextContent('HIV Latency Model');
  });

  it("labels the reason field 'Reason', marks it required and says the owner will see it", async () => {
    const { reason } = await setup();

    expect(reason).toBeRequired();
    expect(reason).toHaveAccessibleDescription(
      "Shown to the model's owner so they know what to fix before resubmitting."
    );
  });

  it('disables Reject until a reason is typed', async () => {
    const { user, reason, reject } = await setup();

    expect(reject).toBeDisabled();
    await user.type(reason, 'Missing docs');
    expect(reject).toBeEnabled();
  });

  it('keeps Reject disabled when the reason is only whitespace', async () => {
    const { user, reason, reject } = await setup();

    await user.type(reason, '   ');

    expect(reject).toBeDisabled();
  });

  it("posts approve: false with the trimmed reason to the model's image-review endpoint", async () => {
    const requests = recordRequests();
    const { user, reason, reject } = await setup();

    await user.type(reason, `  ${REASON}  `);
    await user.click(reject);

    await waitFor(() =>
      expect(requests).toEqual([
        { modelId: 'model-1', body: { approve: false, reason: REASON } },
      ])
    );
  });

  it('calls onClose once the reject succeeds', async () => {
    recordRequests();
    const { user, reason, reject, onClose } = await setup();

    await user.type(reason, REASON);
    await user.click(reject);

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it("on failure shows 'Failed to reject' with the server's message, keeps the reason and stays open", async () => {
    failRequests();
    const { user, reason, reject, onClose } = await setup();

    await user.type(reason, REASON);
    await user.click(reject);

    expect(
      await screen.findByRole('heading', { name: 'Failed to reject' })
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(DETAIL);
    expect(reason).toHaveValue(REASON);
    expect(onClose).not.toHaveBeenCalled();
    expect(reject).toBeEnabled();
  });

  it('Cancel calls onClose without sending a request', async () => {
    const requests = recordRequests();
    const { user, reason, cancel, onClose } = await setup();

    await user.type(reason, 'Draft reason');
    await user.click(cancel);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(requests).toEqual([]);
  });

  it("the dialog's Close button calls onClose without sending a request", async () => {
    const requests = recordRequests();
    const { user, reason, onClose } = await setup();

    await user.type(reason, 'Draft reason');
    await user.click(screen.getByRole('button', { name: 'Close' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(requests).toEqual([]);
  });

  it('clicking outside the dialog calls onClose without sending a request', async () => {
    const requests = recordRequests();
    const { user, reason, onClose } = await setup();

    await user.type(reason, 'Draft reason');
    await user.click(document.body);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(requests).toEqual([]);
  });

  it('disables Cancel, the reason field and Reject while the reject is pending', async () => {
    const release = holdRequests();
    const { user, reason, reject, cancel, onClose } = await setup();

    await user.type(reason, REASON);
    await user.click(reject);

    await waitFor(() => expect(reject).toBeDisabled());
    expect(cancel).toBeDisabled();
    expect(reason).toBeDisabled();
    release();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('hides the Close button while the reject is pending', async () => {
    const release = holdRequests();
    const { user, reason, reject, onClose } = await setup();

    await user.type(reason, REASON);
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
    await user.click(reject);

    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Close' })
      ).not.toBeInTheDocument()
    );
    release();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('ignores Escape while the reject is pending', async () => {
    const release = holdRequests();
    const { user, reason, reject, dialog, onClose } = await setup();

    await user.type(reason, REASON);
    await user.click(reject);
    await waitFor(() => expect(reject).toBeDisabled());
    await user.click(dialog);
    await user.keyboard('{Escape}');

    expect(onClose).not.toHaveBeenCalled();
    expect(dialog).toBeInTheDocument();
    release();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});
