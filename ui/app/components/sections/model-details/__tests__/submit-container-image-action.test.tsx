import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { components } from '~/api/generated/schema';
import {
  buildContainer,
  buildModelDetail,
  buildRegisterModelResponse,
  buildUser,
} from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { http, server } from '~/test/server';
import { SubmitContainerImageAction } from '../submit-container-image-action';

type Model = components['schemas']['ModelDetailResponse'];

function renderAction(
  model: Model,
  user: ReturnType<typeof buildUser> | null = buildUser()
) {
  return renderWithProviders(<SubmitContainerImageAction model={model} />, {
    user,
  });
}

describe('SubmitContainerImageAction', () => {
  it("offers the owner 'Submit container image' for an approved model with no container", () => {
    renderAction(buildModelDetail());

    expect(
      screen.getByRole('button', { name: 'Submit container image' })
    ).toBeInTheDocument();
  });

  it("says 'Resubmit container image' when the model already has a container", () => {
    renderAction(buildModelDetail({ containers: [buildContainer()] }));

    expect(
      screen.getByRole('button', { name: 'Resubmit container image' })
    ).toBeInTheDocument();
  });

  it.each<[string, Model, ReturnType<typeof buildUser> | null]>([
    ['signed out', buildModelDetail(), null],
    ['not the owner', buildModelDetail(), buildUser({ sub: 'user-2' })],
    [
      'registration pending review',
      buildModelDetail({ registration_status: 'pending_review' }),
      buildUser(),
    ],
    [
      'registration rejected',
      buildModelDetail({ registration_status: 'rejected' }),
      buildUser(),
    ],
    [
      'image review pending',
      buildModelDetail({ image_review_status: 'pending_image_check' }),
      buildUser(),
    ],
  ])('offers nothing when %s', (_, model, user) => {
    renderAction(model, user);

    expect(
      screen.queryByRole('button', { name: /container image/ })
    ).not.toBeInTheDocument();
  });

  it.each(['image_rejected', 'image_approved', 'not_applicable'])(
    'offers submission again after an image decision of %s',
    (image_review_status) => {
      renderAction(
        buildModelDetail({
          image_review_status,
          containers: [buildContainer()],
        })
      );

      expect(
        screen.getByRole('button', { name: 'Resubmit container image' })
      ).toBeInTheDocument();
    }
  );

  it('opens the submit dialog for this model', async () => {
    const { user } = renderAction(
      buildModelDetail({ name: 'HIV Latency Model' })
    );

    await user.click(
      screen.getByRole('button', { name: 'Submit container image' })
    );

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Submit container image');
    expect(dialog).toHaveTextContent('HIV Latency Model');
  });

  it("starts each opening from the model's values, discarding a cancelled draft", async () => {
    const IMAGE = 'ghcr.io/mism/hiv-latency:1.0.0';
    const { user } = renderAction(
      buildModelDetail({
        containers: [buildContainer({ image_name: IMAGE })],
      })
    );
    const open = () =>
      user.click(
        screen.getByRole('button', { name: 'Resubmit container image' })
      );

    await open();
    await screen.findByRole('dialog');
    const image = screen.getByRole('textbox', { name: 'Image name' });
    await user.clear(image);
    await user.type(image, 'edited');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    await open();

    await screen.findByRole('dialog');
    expect(screen.getByRole('textbox', { name: 'Image name' })).toHaveValue(
      IMAGE
    );
  });

  it('closes the dialog after a successful submission', async () => {
    server.use(
      http.post('/api/v1/models/{model_id}/image', ({ response }) =>
        response(200).json(
          buildRegisterModelResponse({
            image_review_status: 'pending_image_check',
          })
        )
      )
    );
    const { user } = renderAction(buildModelDetail());

    await user.click(
      screen.getByRole('button', { name: 'Submit container image' })
    );
    await user.type(
      await screen.findByRole('textbox', { name: 'Kind' }),
      'docker'
    );
    await user.click(screen.getByRole('button', { name: 'Submit' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
  });
});
