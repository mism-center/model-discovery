import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { components } from '~/api/generated/schema';
import {
  buildAuthor,
  buildModelDetail,
  buildPublication,
} from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { ModelByline } from '../model-byline';

type Overrides = Partial<components['schemas']['ModelDetailResponse']>;

const bare = buildModelDetail({ owner: '', version: '', created_at: '' });

function renderByline(overrides: Overrides) {
  return renderWithProviders(<ModelByline model={{ ...bare, ...overrides }} />);
}

describe('ModelByline', () => {
  it('credits the authors in preference to the owner', () => {
    renderByline({
      authors: [buildAuthor({ name: 'Grace Hopper' })],
      owner: 'user-1',
    });
    expect(screen.getByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.queryByText('user-1')).not.toBeInTheDocument();
  });

  it('shows the organization', () => {
    renderByline({ organization: 'RENCI' });
    expect(screen.getByText('RENCI')).toBeInTheDocument();
  });

  it('prefixes a bare version number with v', () => {
    renderByline({ version: '2.1' });
    expect(screen.getByText('v2.1')).toBeInTheDocument();
  });

  it('leaves an already-prefixed version alone', () => {
    renderByline({ version: 'v2.1' });
    expect(screen.getByText('v2.1')).toBeInTheDocument();
  });

  it('treats an upper-case V as already prefixed', () => {
    renderByline({ version: 'V2.1' });
    expect(screen.getByText('V2.1')).toBeInTheDocument();
  });

  it('prefixes a version whose only v comes later', () => {
    renderByline({ version: '1.0-dev' });
    expect(screen.getByText('v1.0-dev')).toBeInTheDocument();
  });

  it('trims whitespace around the version before prefixing', () => {
    renderByline({ version: ' 2.1 ' });
    expect(screen.getByText('v2.1')).toBeInTheDocument();
  });

  it('shows the license verbatim', () => {
    renderByline({ license: 'CC-BY-4.0' });
    expect(screen.getByText('CC-BY-4.0')).toBeInTheDocument();
  });

  it('dates the model by its publication date in preference to its creation date', () => {
    renderByline({
      date_published: '2024-03-15',
      created_at: '2026-01-15T12:00:00Z',
    });
    expect(screen.getByText('Mar 2024')).toBeInTheDocument();
    expect(screen.queryByText('Jan 2026')).not.toBeInTheDocument();
  });

  it('falls back to the creation date when there is no publication date', () => {
    renderByline({ date_published: null, created_at: '2026-01-15T12:00:00Z' });
    expect(screen.getByText('Jan 2026')).toBeInTheDocument();
  });

  it('lists authors, organization, version, license and date in that order, dot-separated', () => {
    renderByline({
      authors: [buildAuthor({ name: 'Grace Hopper' })],
      organization: 'RENCI',
      version: '2.1',
      license: 'MIT',
      date_published: '2024-03-15',
    });
    expect(document.body).toHaveTextContent(
      /^Grace Hopper·RENCI·v2\.1·MIT·Mar 2024$/
    );
  });

  it('leaves out the separators of unrecorded facts between recorded ones', () => {
    renderByline({ organization: 'RENCI', date_published: '2024-03-15' });
    expect(document.body).toHaveTextContent(/^RENCI·Mar 2024$/);
  });

  it('shows a lone fact with no separator around it', () => {
    renderByline({ version: '2.1' });
    expect(document.body).toHaveTextContent(/^v2\.1$/);
  });

  it('cites the first identifiable publication, linking its DOI in a new tab', () => {
    renderByline({
      publications: [
        buildPublication({ title: '', doi: '', url: '' }),
        buildPublication({ title: 'Paper B', doi: '10.1000/b', url: '' }),
      ],
    });
    const link = screen.getByRole('link', { name: 'Paper B' });
    expect(link).toHaveAttribute('href', 'https://doi.org/10.1000/b');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noreferrer');
  });

  it('links the publication URL in preference to its DOI', () => {
    renderByline({
      publications: [
        buildPublication({
          title: 'Paper A',
          url: 'https://example.org/a',
          doi: '10.1000/a',
        }),
      ],
    });
    expect(screen.getByRole('link', { name: 'Paper A' })).toHaveAttribute(
      'href',
      'https://example.org/a'
    );
  });

  it('shows a citation with no URL or DOI as plain text', () => {
    renderByline({
      publications: [buildPublication({ title: 'Paper A', url: '', doi: '' })],
    });
    expect(screen.getByText('Paper A')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('labels an untitled citation with its link', () => {
    renderByline({
      publications: [
        buildPublication({ title: '', url: 'https://example.org/a', doi: '' }),
      ],
    });
    expect(
      screen.getByRole('link', { name: 'https://example.org/a' })
    ).toHaveAttribute('href', 'https://example.org/a');
  });

  it('announces the citation to screen readers', () => {
    renderByline({ publications: [buildPublication({ title: 'Paper A' })] });
    expect(screen.getByText('Citation:')).toBeInTheDocument();
  });

  it('shows no citation when no publication can be identified', () => {
    renderByline({
      organization: 'RENCI',
      publications: [buildPublication({ title: '', url: '', doi: '' })],
    });
    expect(screen.getByText('RENCI')).toBeInTheDocument();
    expect(screen.queryByText('Citation:')).not.toBeInTheDocument();
  });

  it('shows a citation even when there are no other facts', () => {
    renderByline({ publications: [buildPublication({ title: 'Paper A' })] });
    expect(screen.getByText('Paper A')).toBeInTheDocument();
  });
});
