import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { buildAuthor, buildModelListItem } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { ReviewCard } from '../review-card';

const actions = <button type="button">Act</button>;

describe('ReviewCard', () => {
  it('shows the badge text', () => {
    renderWithProviders(
      <ReviewCard
        badge="Annotation Pending Review"
        model={buildModelListItem()}
        actions={actions}
      />
    );

    expect(screen.getByText('Annotation Pending Review')).toBeInTheDocument();
  });

  it('renders the title as a level-3 heading, not a link, by default', () => {
    renderWithProviders(
      <ReviewCard
        badge="Badge"
        model={buildModelListItem({ name: 'HIV Latency Model' })}
        actions={actions}
      />
    );

    expect(
      screen.getByRole('heading', { level: 3, name: 'HIV Latency Model' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'HIV Latency Model' })
    ).not.toBeInTheDocument();
  });

  it('with titleAs="link" links the title to the model\'s detail page, URL-encoding the id', () => {
    renderWithProviders(
      <ReviewCard
        badge="Badge"
        titleAs="link"
        model={buildModelListItem({ id: 'a/b', name: 'HIV Latency Model' })}
        actions={actions}
      />
    );

    expect(
      screen.getByRole('link', { name: 'HIV Latency Model' })
    ).toHaveAttribute('href', '/models/a%2Fb');
    expect(
      screen.queryByRole('heading', { level: 3, name: 'HIV Latency Model' })
    ).not.toBeInTheDocument();
  });

  it('shows date_published rather than created_at when the model has one', () => {
    renderWithProviders(
      <ReviewCard
        badge="Badge"
        model={buildModelListItem({
          date_published: '2025-06-15T12:00:00Z',
          created_at: '2024-03-10T12:00:00Z',
        })}
        actions={actions}
      />
    );

    expect(screen.getByText(/Jun 15, 2025/)).toBeInTheDocument();
    expect(screen.queryByText(/Mar 10, 2024/)).not.toBeInTheDocument();
  });

  it('falls back to created_at when date_published is null', () => {
    renderWithProviders(
      <ReviewCard
        badge="Badge"
        model={buildModelListItem({
          date_published: null,
          created_at: '2024-03-10T12:00:00Z',
        })}
        actions={actions}
      />
    );

    expect(screen.getByText(/Mar 10, 2024/)).toBeInTheDocument();
  });

  it('with showAuthors shows the first author and a count of the others instead of the owner', () => {
    renderWithProviders(
      <ReviewCard
        badge="Badge"
        showAuthors
        model={buildModelListItem({
          owner: 'user-1',
          authors: [
            buildAuthor({ name: 'Grace Hopper' }),
            buildAuthor({ name: 'Katherine Johnson' }),
          ],
        })}
        actions={actions}
      />
    );

    expect(screen.getByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.getByText('+ 1 other')).toBeInTheDocument();
    expect(screen.queryByText('user-1')).not.toBeInTheDocument();
  });

  it('with showAuthors but no authors falls back to the owner', () => {
    renderWithProviders(
      <ReviewCard
        badge="Badge"
        showAuthors
        model={buildModelListItem({ owner: 'user-1', authors: [] })}
        actions={actions}
      />
    );

    expect(screen.getByText('user-1')).toBeInTheDocument();
  });

  it('with showAuthors falls back to the owner when the model omits authors', () => {
    renderWithProviders(
      <ReviewCard
        badge="Badge"
        showAuthors
        model={buildModelListItem({ owner: 'user-1', authors: undefined })}
        actions={actions}
      />
    );

    expect(screen.getByText('user-1')).toBeInTheDocument();
  });

  it('without showAuthors shows the owner even when the model has authors', () => {
    renderWithProviders(
      <ReviewCard
        badge="Badge"
        model={buildModelListItem({
          owner: 'user-1',
          authors: [buildAuthor({ name: 'Grace Hopper' })],
        })}
        actions={actions}
      />
    );

    expect(screen.getByText('user-1')).toBeInTheDocument();
    expect(screen.queryByText('Grace Hopper')).not.toBeInTheDocument();
  });

  it('renders the subtitle, error and actions it is given', () => {
    renderWithProviders(
      <ReviewCard
        badge="Badge"
        model={buildModelListItem()}
        subtitle={<p>docker · ghcr.io</p>}
        error={<p>Approve failed</p>}
        actions={<button type="button">Approve</button>}
      />
    );

    expect(screen.getByText('docker · ghcr.io')).toBeInTheDocument();
    expect(screen.getByText('Approve failed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
  });
});
