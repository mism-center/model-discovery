import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  buildAuthor,
  buildPublication,
  buildSearchResult,
  buildUser,
} from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { SearchResult } from '../search-result';

function renderResult(
  overrides: Parameters<typeof buildSearchResult>[0] = {},
  options: Parameters<typeof renderWithProviders>[1] = {}
) {
  return renderWithProviders(
    <SearchResult result={buildSearchResult(overrides)} />,
    options
  );
}

describe('SearchResult', () => {
  it("links a model's title to its details page", () => {
    renderResult({ id: 'model-1', name: 'HIV Latency Model' });

    const heading = screen.getByRole('heading', {
      level: 3,
      name: 'HIV Latency Model',
    });

    expect(
      within(heading).getByRole('link', { name: 'HIV Latency Model' })
    ).toHaveAttribute('href', '/models/model-1');
  });

  it("shows a dataset's title without a link and without model badges", () => {
    renderResult({
      name: 'CD4 Counts',
      resource_type: 'dataset',
      source_repository: 'zenodo',
    });

    expect(
      screen.getByRole('heading', { level: 3, name: 'CD4 Counts' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByText('Executable')).not.toBeInTheDocument();
    expect(screen.queryByText('Non-executable')).not.toBeInTheDocument();
    expect(screen.queryByText('zenodo')).not.toBeInTheDocument();
  });

  it.each([
    ['runnable', 'Executable'],
    ['', 'Non-executable'],
  ])(
    'badges a model Executable only when its environment is runnable (%j shows %s)',
    (env_build_status, label) => {
      renderResult({ env_build_status });

      expect(screen.getByText(label)).toBeInTheDocument();
    }
  );

  it('shows the repository a model was imported from', () => {
    renderResult({ source_repository: 'biomodels' });

    expect(screen.getByText('biomodels')).toBeInTheDocument();
  });

  it('shows the description', () => {
    renderResult();

    expect(
      screen.getByText('Agent-based model of HIV latency in CD4+ T cells.')
    ).toBeInTheDocument();
  });

  it('shows each model scale and domain', () => {
    renderResult({
      model_scales: ['cellular', 'tissue'],
      domains: ['immunology'],
    });

    expect(screen.getByText('cellular')).toBeInTheDocument();
    expect(screen.getByText('tissue')).toBeInTheDocument();
    expect(screen.getByText('immunology')).toBeInTheDocument();
  });

  it.each([
    [{ model_scales: ['cellular'] }, 'cellular'],
    [{ domains: ['immunology'] }, 'immunology'],
  ])(
    'shows scales and domains when the model has only one kind (%j)',
    (overrides, text) => {
      renderResult(overrides);

      expect(screen.getByText(text)).toBeInTheDocument();
    }
  );

  it('credits the first author and counts the rest, not the owner', () => {
    renderResult({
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

  it.each([
    [
      { date_published: '2024-03-15', created_at: '2026-01-15T12:00:00Z' },
      'Mar 2024',
      'Jan 2026',
    ],
    [
      { date_published: null, created_at: '2026-01-15T12:00:00Z' },
      'Jan 2026',
      'Mar 2024',
    ],
  ])(
    'dates the card by publication date, falling back to created_at (%j)',
    (overrides, shown, hidden) => {
      renderResult(overrides);

      expect(screen.getByText(shown)).toBeInTheDocument();
      expect(screen.queryByText(hidden)).not.toBeInTheDocument();
    }
  );

  it('joins format tags with slashes', () => {
    renderResult({ format_tags: ['csv', 'json'] });

    expect(screen.getByText('csv / json')).toBeInTheDocument();
  });

  it.each([
    [2_500_000, '2.5 MB'],
    [0, '0 B'],
  ])('shows the size, including zero bytes (%d)', (size_bytes, text) => {
    renderResult({ size_bytes });

    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it.each([[{}], [{ size_bytes: null }]])(
    'shows no size when the result has none (%j)',
    (overrides) => {
      renderResult(overrides);

      expect(screen.queryByText(/\s(B|KB|MB|GB|TB)$/)).not.toBeInTheDocument();
    }
  );

  it.each([
    [1, '1 Publication'],
    [2, '2 Publications'],
  ])('counts publications with the right plural (%d)', (n, text) => {
    renderResult({
      publications: Array.from({ length: n }, (_, i) =>
        buildPublication({ title: `Paper ${i}` })
      ),
    });

    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it.each([[{ publications: [] }], [{}]])(
    'shows no publication count when there are none (%j)',
    (overrides) => {
      renderResult(overrides);

      expect(screen.queryByText(/Publication/)).not.toBeInTheDocument();
    }
  );

  it('offers Run model on a runnable model the signed-in user may execute', () => {
    renderResult(
      { env_build_status: 'runnable', can_execute: true },
      { user: buildUser() }
    );

    expect(screen.getByRole('button', { name: 'Run model' })).toBeEnabled();
  });
});
