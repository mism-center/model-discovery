import { useQuery } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { modelDetailQueryOptions, modelKeys } from '~/api/query/models';
import { deferred } from '~/test/deferred';
import {
  buildContainer,
  buildModelDetail,
  buildRegisterModelResponse,
} from '~/test/factories';
import { createTestQueryClient, renderWithProviders } from '~/test/render';
import { errorResponse, http, server } from '~/test/server';
import { SubmitContainerImageModal } from '../submit-container-image-modal';

type Model = ReturnType<typeof buildModelDetail>;

const DETAIL =
  'Cannot transition image_review_status from pending_image_check to pending_image_check';

function model(overrides: Partial<Model> = {}) {
  return buildModelDetail({
    id: 'model-7',
    name: 'HIV Latency Model',
    ...overrides,
  });
}

const submitted = () =>
  buildRegisterModelResponse({
    id: 'model-7',
    image_review_status: 'pending_image_check',
  });

function recordRequests() {
  const requests: Array<{ modelId: string; body: unknown }> = [];
  server.use(
    http.post(
      '/api/v1/models/{model_id}/image',
      async ({ params, request, response }) => {
        requests.push({ modelId: params.model_id, body: await request.json() });
        return response(200).json(submitted());
      }
    )
  );
  return requests;
}

function failRequests() {
  server.use(
    http.post('/api/v1/models/{model_id}/image', ({ response }) =>
      response.untyped(
        errorResponse(400, { code: 'invalid_state_transition', detail: DETAIL })
      )
    )
  );
}

function holdRequests() {
  const gate = deferred();
  server.use(
    http.post('/api/v1/models/{model_id}/image', async ({ response }) => {
      await gate.promise;
      return response(200).json(submitted());
    })
  );
  return gate.resolve;
}

async function setup(modelOverrides: Partial<Model> = {}) {
  const onClose = vi.fn();
  const view = renderWithProviders(
    <SubmitContainerImageModal
      model={model(modelOverrides)}
      isOpen
      onClose={onClose}
    />
  );
  const dialog = await screen.findByRole('dialog');
  return {
    ...view,
    onClose,
    dialog,
    kind: screen.getByRole('textbox', { name: 'Kind' }),
    file: screen.getByRole('textbox', { name: 'File' }),
    imageName: screen.getByRole('textbox', { name: 'Image name' }),
    registry: screen.getByRole('textbox', { name: 'Registry' }),
    submit: within(dialog).getByRole('button', { name: 'Submit' }),
    cancel: within(dialog).getByRole('button', { name: 'Cancel' }),
  };
}

const EXISTING = [
  buildContainer({
    kind: 'docker',
    file: 'Dockerfile',
    image_name: 'ghcr.io/mism/hiv-latency:1.0.0',
    registry: 'ghcr.io',
  }),
  buildContainer({
    kind: 'singularity',
    file: 'model.def',
    image_name: '',
    registry: '',
  }),
];

describe('SubmitContainerImageModal', () => {
  it("titles a first submission 'Submit container image' with the model's name", async () => {
    const { dialog } = await setup({ containers: [], image_review_status: '' });

    expect(dialog).toHaveTextContent('Submit container image');
    expect(dialog).toHaveTextContent('HIV Latency Model');
    expect(dialog).not.toHaveTextContent('Resubmit');
  });

  it("titles a rejected image's resubmission and shows the rejection reason", async () => {
    const { dialog } = await setup({
      image_review_status: 'image_rejected',
      image_rejection_reason: 'Base image is not pinned.',
    });

    expect(dialog).toHaveTextContent('Resubmit container image');
    expect(
      screen.getByText('Rejected: Base image is not pinned.')
    ).toBeInTheDocument();
  });

  it('hides a leftover rejection reason when the image is not rejected', async () => {
    await setup({
      image_review_status: 'image_approved',
      image_rejection_reason: 'Old reason',
    });

    expect(screen.queryByText('Rejected: Old reason')).not.toBeInTheDocument();
  });

  it('asks for Kind as required and the other fields as optional, with their hints', async () => {
    const { kind, file, imageName, registry } = await setup();

    expect(kind).toBeRequired();
    expect(kind).toHaveAccessibleDescription('e.g. docker');
    expect(file).not.toBeRequired();
    expect(file).toHaveAccessibleDescription(
      'Path to the Dockerfile or build definition, if applicable.'
    );
    expect(imageName).not.toBeRequired();
    expect(registry).not.toBeRequired();
  });

  it('starts empty with Submit disabled when the model has no container', async () => {
    const { kind, file, imageName, registry, submit } = await setup({
      containers: [],
    });

    for (const input of [kind, file, imageName, registry]) {
      expect(input).toHaveValue('');
    }
    expect(submit).toBeDisabled();
  });

  it("prefills from the model's first container", async () => {
    const { kind, file, imageName, registry, submit } = await setup({
      containers: EXISTING,
    });

    expect(kind).toHaveValue('docker');
    expect(file).toHaveValue('Dockerfile');
    expect(imageName).toHaveValue('ghcr.io/mism/hiv-latency:1.0.0');
    expect(registry).toHaveValue('ghcr.io');
    expect(submit).toBeEnabled();
  });

  it('keeps Submit disabled until Kind has a non-blank value', async () => {
    const { user, kind, submit } = await setup();

    await user.type(kind, '   ');
    expect(submit).toBeDisabled();

    await user.clear(kind);
    await user.type(kind, 'docker');
    expect(submit).toBeEnabled();
  });

  describe('submitting', () => {
    it("posts the trimmed fields to the model's image endpoint", async () => {
      const requests = recordRequests();
      const { user, kind, file, imageName, registry, submit } = await setup();

      await user.type(kind, ' docker ');
      await user.type(file, ' Dockerfile ');
      await user.type(imageName, ' ghcr.io/x:1 ');
      await user.type(registry, ' ghcr.io ');
      await user.click(submit);

      await waitFor(() =>
        expect(requests).toEqual([
          {
            modelId: 'model-7',
            body: {
              kind: 'docker',
              file: 'Dockerfile',
              image_name: 'ghcr.io/x:1',
              registry: 'ghcr.io',
            },
          },
        ])
      );
    });

    it('sends blank optional fields as empty strings', async () => {
      const requests = recordRequests();
      const { user, kind, submit } = await setup();

      await user.type(kind, 'docker');
      await user.click(submit);

      await waitFor(() =>
        expect(requests.map((r) => r.body)).toEqual([
          { kind: 'docker', file: '', image_name: '', registry: '' },
        ])
      );
    });

    it('submits the prefilled container unchanged', async () => {
      const requests = recordRequests();
      const { user, submit } = await setup({ containers: EXISTING });

      await user.click(submit);

      await waitFor(() =>
        expect(requests.map((r) => r.body)).toEqual([
          {
            kind: 'docker',
            file: 'Dockerfile',
            image_name: 'ghcr.io/mism/hiv-latency:1.0.0',
            registry: 'ghcr.io',
          },
        ])
      );
    });

    it('calls onClose once the submission succeeds', async () => {
      recordRequests();
      const { user, kind, submit, onClose } = await setup();

      await user.type(kind, 'docker');
      await user.click(submit);

      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it("refreshes the model's details after a successful submission", async () => {
      recordRequests();
      server.use(
        http.get('/api/v1/models/{model_id}', ({ response }) =>
          response(200).json(
            buildModelDetail({
              id: 'model-7',
              image_review_status: 'pending_image_check',
            })
          )
        )
      );
      const queryClient = createTestQueryClient();
      queryClient.setQueryData(
        modelKeys.detail('model-7'),
        buildModelDetail({
          id: 'model-7',
          image_review_status: 'image_rejected',
        })
      );
      function Probe() {
        const { data } = useQuery(modelDetailQueryOptions('model-7'));
        return <output>{data?.image_review_status}</output>;
      }
      const { user } = renderWithProviders(
        <>
          <Probe />
          <SubmitContainerImageModal
            model={model({ image_review_status: 'image_rejected' })}
            isOpen
            onClose={vi.fn()}
          />
        </>,
        { queryClient }
      );

      await user.type(
        await screen.findByRole('textbox', { name: 'Kind' }),
        'docker'
      );
      await user.click(screen.getByRole('button', { name: 'Submit' }));

      expect(
        await within(screen.getByRole('status', { hidden: true })).findByText(
          'pending_image_check'
        )
      ).toBeInTheDocument();
    });

    it("on failure shows 'Failed to submit container image' with the server's message and keeps the form", async () => {
      failRequests();
      const { user, kind, submit, onClose } = await setup();

      await user.type(kind, 'docker');
      await user.click(submit);

      expect(
        await screen.findByRole('heading', {
          name: 'Failed to submit container image',
        })
      ).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent(DETAIL);
      expect(kind).toHaveValue('docker');
      expect(onClose).not.toHaveBeenCalled();
      expect(submit).toBeEnabled();
    });
  });

  describe('while submitting', () => {
    it('disables the fields, Cancel and Submit', async () => {
      const release = holdRequests();
      const { user, kind, file, imageName, registry, submit, cancel, onClose } =
        await setup();

      await user.type(kind, 'docker');
      await user.click(submit);

      await waitFor(() => expect(submit).toBeDisabled());
      expect(cancel).toBeDisabled();
      for (const input of [kind, file, imageName, registry]) {
        expect(input).toBeDisabled();
      }
      release();
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    });

    it('hides the Close button', async () => {
      const release = holdRequests();
      const { user, kind, submit, onClose } = await setup();

      await user.type(kind, 'docker');
      expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
      await user.click(submit);

      await waitFor(() =>
        expect(
          screen.queryByRole('button', { name: 'Close' })
        ).not.toBeInTheDocument()
      );
      release();
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    });

    it('ignores Escape', async () => {
      const release = holdRequests();
      const { user, kind, submit, dialog, onClose } = await setup();

      await user.type(kind, 'docker');
      await user.click(submit);
      await waitFor(() => expect(submit).toBeDisabled());
      await user.click(dialog);
      await user.keyboard('{Escape}');

      expect(onClose).not.toHaveBeenCalled();
      expect(dialog).toBeInTheDocument();
      release();
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    });
  });

  describe('dismissing', () => {
    it('Cancel calls onClose without sending a request', async () => {
      const requests = recordRequests();
      const { user, kind, cancel, onClose } = await setup();

      await user.type(kind, 'docker');
      await user.click(cancel);

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(requests).toEqual([]);
    });

    it('the Close button calls onClose without sending a request', async () => {
      const requests = recordRequests();
      const { user, kind, onClose } = await setup();

      await user.type(kind, 'docker');
      await user.click(screen.getByRole('button', { name: 'Close' }));

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(requests).toEqual([]);
    });

    it('Escape calls onClose without sending a request', async () => {
      const requests = recordRequests();
      const { user, kind, dialog, onClose } = await setup();

      await user.type(kind, 'docker');
      await user.click(dialog);
      await user.keyboard('{Escape}');

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(requests).toEqual([]);
    });

    it('clicking outside the dialog calls onClose without sending a request', async () => {
      const requests = recordRequests();
      const { user, kind, onClose } = await setup();

      await user.type(kind, 'docker');
      await user.click(document.body);

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(requests).toEqual([]);
    });

    it('does not show a previous failure after being closed and reopened', async () => {
      failRequests();
      const { user, kind, submit, cancel, onClose, rerender } = await setup();
      await user.type(kind, 'docker');
      await user.click(submit);
      await screen.findByRole('alert');
      await user.click(cancel);

      rerender(
        <SubmitContainerImageModal
          model={model()}
          isOpen={false}
          onClose={onClose}
        />
      );
      await waitFor(() =>
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      );
      rerender(
        <SubmitContainerImageModal model={model()} isOpen onClose={onClose} />
      );

      expect(await screen.findByRole('dialog')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });
});
