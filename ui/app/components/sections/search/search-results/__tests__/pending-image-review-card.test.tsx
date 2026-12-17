import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  buildAuthor,
  buildContainer,
  buildSearchResult,
} from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { PendingImageReviewCard } from '../pending-image-review-card';

function renderCard(overrides: Parameters<typeof buildSearchResult>[0] = {}) {
  return renderWithProviders(
    <PendingImageReviewCard
      model={buildSearchResult({
        id: 'model-1',
        name: 'HIV Latency Model',
        ...overrides,
      })}
    />,
    { url: '/search?image_review_status=pending_image_check' }
  );
}

const textIs = (text: string) =>
  screen.getByText((_, element) => element?.textContent === text);

describe('PendingImageReviewCard', () => {
  it("shows the 'Image Pending Review' badge and the name as a heading, not a link", () => {
    renderCard();

    expect(screen.getByText('Image Pending Review')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 3, name: 'HIV Latency Model' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'HIV Latency Model' })
    ).not.toBeInTheDocument();
  });

  it("describes the submitted container's kind, image, registry and file", () => {
    renderCard({ containers: [buildContainer({ file: 'Dockerfile' })] });

    expect(
      textIs('docker · ghcr.io/mism/hiv-latency:1.0.0 · ghcr.io (Dockerfile)')
    ).toBeInTheDocument();
  });

  it('omits the separators for empty container fields', () => {
    renderCard({
      containers: [buildContainer({ image_name: '', registry: '', file: '' })],
    });

    expect(screen.getByText('docker')).toBeInTheDocument();
    expect(screen.queryByText(/[·()]/)).not.toBeInTheDocument();
  });

  it('describes only the first container', () => {
    renderCard({
      containers: [
        buildContainer({ image_name: 'first/image:1' }),
        buildContainer({ image_name: 'second/image:2' }),
      ],
    });

    expect(screen.getByText(/first\/image:1/)).toBeInTheDocument();
    expect(screen.queryByText(/second\/image:2/)).not.toBeInTheDocument();
  });

  it('shows the description when the model has no container', () => {
    renderCard();

    expect(
      screen.getByText('Agent-based model of HIV latency in CD4+ T cells.')
    ).toBeInTheDocument();
  });

  it('shows the container instead of the description', () => {
    renderCard({ containers: [buildContainer()] });

    expect(
      screen.queryByText('Agent-based model of HIV latency in CD4+ T cells.')
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/ghcr\.io\/mism\/hiv-latency:1\.0\.0/)
    ).toBeInTheDocument();
  });

  it("View model opens the model's page", async () => {
    const { user, location } = renderCard();

    await user.click(screen.getByRole('button', { name: 'View model' }));

    await waitFor(() => expect(location().pathname).toBe('/models/model-1'));
  });

  it('View model encodes the model id', async () => {
    const { user, location } = renderCard({ id: 'org/model 1' });

    await user.click(screen.getByRole('button', { name: 'View model' }));

    await waitFor(() =>
      expect(location().pathname).toBe('/models/org%2Fmodel%201')
    );
  });

  it('offers no delete action', () => {
    renderCard();

    expect(
      screen.queryByRole('button', { name: /delete/i })
    ).not.toBeInTheDocument();
  });

  it('credits the authors rather than the owner', () => {
    renderCard({
      owner: 'user-1',
      authors: [
        buildAuthor({ name: 'Grace Hopper' }),
        buildAuthor({ name: 'Ada Lovelace' }),
      ],
    });

    expect(screen.getByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.getByText('+ 1 other')).toBeInTheDocument();
    expect(screen.queryByText('user-1')).not.toBeInTheDocument();
  });
});
