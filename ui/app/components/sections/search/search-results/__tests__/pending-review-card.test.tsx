import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { buildAuthor, buildSearchResult } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { PendingReviewCard } from '../pending-review-card';

const defaultModel = () =>
  buildSearchResult({
    id: 'model-1',
    name: 'HIV Latency Model',
    authors: [
      buildAuthor({ name: 'Grace Hopper' }),
      buildAuthor({ name: 'Ada Lovelace' }),
    ],
  });

function renderCard(model = defaultModel()) {
  return renderWithProviders(<PendingReviewCard model={model} />, {
    url: '/search?registration_status=pending_review',
  });
}

describe('PendingReviewCard', () => {
  it("shows the 'Annotation Pending Review' badge and the name as a heading, not a link", () => {
    renderCard();

    expect(screen.getByText('Annotation Pending Review')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 3, name: 'HIV Latency Model' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'HIV Latency Model' })
    ).not.toBeInTheDocument();
  });

  it("shows the model's description", () => {
    renderCard();

    expect(
      screen.getByText('Agent-based model of HIV latency in CD4+ T cells.')
    ).toBeInTheDocument();
  });

  it('credits the authors rather than the owner', () => {
    renderCard();

    expect(screen.getByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.getByText('+ 1 other')).toBeInTheDocument();
    expect(screen.queryByText('user-1')).not.toBeInTheDocument();
  });

  it('Review opens the annotation editor for this model', async () => {
    const { user, location } = renderCard();

    await user.click(screen.getByRole('button', { name: 'Review' }));

    await waitFor(() => {
      expect(location().pathname).toBe('/annotation-review');
      expect(new URLSearchParams(location().search).get('id')).toBe('model-1');
    });
  });

  it('Review encodes the model id', async () => {
    const { user, location } = renderCard(
      buildSearchResult({ id: 'model&1', name: 'HIV Latency Model' })
    );

    await user.click(screen.getByRole('button', { name: 'Review' }));

    await waitFor(() =>
      expect(new URLSearchParams(location().search).get('id')).toBe('model&1')
    );
  });

  it('keeps the delete dialog closed until asked', () => {
    renderCard();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
