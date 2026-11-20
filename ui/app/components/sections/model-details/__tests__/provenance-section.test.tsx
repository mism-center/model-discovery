import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { components } from '~/api/generated/schema';
import { buildModelDetail, buildPublication } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { ProvenanceSection } from '../provenance-section';

type Schemas = components['schemas'];
type Overrides = Partial<Schemas['ModelDetailResponse']>;

const ABSENCE =
  'No registry identifiers or integrity data have been recorded for this model.';
const DIGEST =
  'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

function exactly(text: string) {
  return new RegExp(
    `^${text.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`)}$`
  );
}

function field(label: string) {
  const terms = screen.getAllByRole('term');
  const i = terms.findIndex((t) => t.textContent === label);
  expect(i, `no field ${label}`).toBeGreaterThanOrEqual(0);
  return screen.getAllByRole('definition')[i];
}

function termLabels() {
  return screen.queryAllByRole('term').map((t) => t.textContent);
}

function renderSection(overrides: Overrides = {}) {
  return renderWithProviders(
    <ProvenanceSection model={buildModelDetail(overrides)} />
  );
}

function contact(
  overrides: Partial<Schemas['ContactDTO']> = {}
): Schemas['ContactDTO'] {
  return {
    name: 'Ada Lovelace',
    role: '',
    email: '',
    affiliation: '',
    ...overrides,
  };
}

function related(
  overrides: Partial<Schemas['RelatedResourceDTO']> = {}
): Schemas['RelatedResourceDTO'] {
  return {
    qualifier: 'isVersionOf',
    scheme: '',
    value: 'MODEL1234',
    ...overrides,
  };
}

describe('ProvenanceSection', () => {
  it("labels the section 'Provenance' with its description", () => {
    renderSection();

    expect(
      screen.getByRole('heading', { level: 2, name: 'Provenance' })
    ).toBeInTheDocument();
    expect(screen.getByText('Identifiers and integrity.')).toBeInTheDocument();
  });

  it('states that nothing is recorded for a model with no provenance', () => {
    renderSection();

    expect(screen.getByText(ABSENCE)).toBeInTheDocument();
    expect(screen.queryAllByRole('term')).toEqual([]);
  });

  it('treats a single publication and empty collections as nothing to show', () => {
    renderSection({
      publications: [buildPublication()],
      external_ids: {},
      contacts: [],
      funding: [],
      related_resources: [],
    });

    expect(screen.getByText(ABSENCE)).toBeInTheDocument();
    expect(termLabels()).not.toContain('Publications');
  });

  it('lists neither a lone publication nor empty external IDs beside other provenance', () => {
    renderSection({
      publications: [buildPublication()],
      external_ids: {},
      funding: ['NIH'],
    });

    expect(termLabels()).toEqual(['Funding']);
  });

  describe('source', () => {
    it('links the source identifier to its URL in a new tab, with the revision', () => {
      renderSection({
        source_repository: 'biomodels',
        source_identifier: 'BIOMD0000000663',
        source_url: 'https://www.ebi.ac.uk/biomodels/BIOMD0000000663',
        source_revision: '3',
      });

      const link = within(field('Source')).getByRole('link', {
        name: 'BIOMD0000000663',
      });
      expect(link).toHaveAttribute(
        'href',
        'https://www.ebi.ac.uk/biomodels/BIOMD0000000663'
      );
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noreferrer');
      expect(field('Source')).toHaveTextContent(
        exactly('BIOMD0000000663 · revision 3')
      );
    });

    it('shows the source identifier as plain text when there is no URL', () => {
      renderSection({
        source_repository: 'biomodels',
        source_identifier: 'BIOMD0000000663',
      });

      expect(field('Source')).toHaveTextContent(exactly('BIOMD0000000663'));
      expect(
        within(field('Source')).queryByRole('link')
      ).not.toBeInTheDocument();
    });

    it.each<Overrides>([
      {
        source_repository: 'biomodels',
        source_identifier: '',
        source_url: 'https://example.org',
      },
      { source_repository: '', source_identifier: 'BIOMD0000000663' },
    ])(
      'omits Source unless both repository and identifier are set (%j)',
      (o) => {
        renderSection(o);

        expect(termLabels()).not.toContain('Source');
        expect(screen.getByText(ABSENCE)).toBeInTheDocument();
      }
    );
  });

  it('links the contact email with mailto', () => {
    renderSection({ contact_email: 'ada@example.org' });

    expect(
      within(field('Contact')).getByRole('link', { name: 'ada@example.org' })
    ).toHaveAttribute('href', 'mailto:ada@example.org');
  });

  it.each([
    [2_500_000, '2.5 MB'],
    [0, '0 B'],
  ])('shows a size of %i bytes as %s', (size_bytes, shown) => {
    renderSection({ size_bytes });

    expect(field('Size')).toHaveTextContent(exactly(shown));
  });

  it('omits Size when no size is recorded', () => {
    renderSection({ contact_email: 'ada@example.org' });

    expect(termLabels()).toEqual(['Contact']);
  });

  describe('checksum', () => {
    it("shows a shortened SHA-256 whose full value is the button's description", () => {
      renderSection({ digest_sha256: DIGEST });

      expect(
        within(field('SHA-256')).getByRole('button', {
          name: 'e3b0c44298fc…',
        })
      ).toHaveAccessibleDescription(DIGEST);
    });

    it('copies the full SHA-256 when the checksum is clicked', async () => {
      const { user } = renderSection({ digest_sha256: DIGEST });

      await user.click(
        within(field('SHA-256')).getByRole('button', { name: 'e3b0c44298fc…' })
      );

      expect(await navigator.clipboard.readText()).toBe(DIGEST);
    });
  });

  describe('metadata review', () => {
    it('shows an approved metadata review with reviewer and month, ignoring a stale reason', () => {
      renderSection({
        registration_status: 'approved',
        metadata_reviewed_by: 'grace',
        metadata_reviewed_at: '2026-03-15T12:00:00Z',
        metadata_rejection_reason: 'Stale reason',
      });

      expect(field('Metadata review')).toHaveTextContent(
        exactly('Approved · grace · Mar 2026')
      );
    });

    it('shows a rejected metadata review with its reason', () => {
      renderSection({
        registration_status: 'rejected',
        metadata_reviewed_by: 'grace',
        metadata_reviewed_at: '2026-03-15T12:00:00Z',
        metadata_rejection_reason: 'Missing license.',
      });

      const review = field('Metadata review');
      expect(review).toHaveTextContent('Rejected · grace · Mar 2026');
      expect(within(review).getByText('Missing license.')).toBeInTheDocument();
    });

    it('omits the review date when none is recorded', () => {
      renderSection({
        registration_status: 'approved',
        metadata_reviewed_by: 'grace',
        metadata_reviewed_at: null,
      });

      expect(field('Metadata review')).toHaveTextContent(
        exactly('Approved · grace')
      );
    });

    it('hides the previous review while a resubmitted package is pending', () => {
      renderSection({
        registration_status: 'pending_review',
        metadata_reviewed_by: 'grace',
        metadata_reviewed_at: '2026-03-15T12:00:00Z',
      });

      expect(termLabels()).not.toContain('Metadata review');
    });

    it('shows no metadata review when no reviewer is recorded', () => {
      renderSection({
        registration_status: 'approved',
        metadata_reviewed_by: '',
      });

      expect(termLabels()).not.toContain('Metadata review');
      expect(screen.getByText(ABSENCE)).toBeInTheDocument();
    });
  });

  describe('contacts', () => {
    it('lists contacts with mailto links and their role and affiliation', () => {
      renderSection({
        contacts: [
          contact({
            name: 'Ada Lovelace',
            email: 'ada@example.org',
            role: 'PI',
            affiliation: 'UNC',
          }),
          contact({ name: 'Grace Hopper' }),
        ],
      });

      const items = within(field('Contacts')).getAllByRole('listitem');
      const first = within(items[0]);
      expect(first.getByText('Ada Lovelace')).toBeInTheDocument();
      expect(items[0]).toHaveTextContent('Ada Lovelace · ada@example.org');
      expect(
        first.getByRole('link', { name: 'ada@example.org' })
      ).toHaveAttribute('href', 'mailto:ada@example.org');
      expect(first.getByText('PI · UNC')).toBeInTheDocument();
      expect(items[1]).toHaveTextContent(exactly('Grace Hopper'));
    });
  });

  describe('publications', () => {
    it('links each publication by URL, else DOI, in a new tab, titled by its title or link', () => {
      renderSection({
        publications: [
          buildPublication({
            title: 'Paper A',
            url: 'https://example.org/a',
            doi: '10.1000/a',
          }),
          buildPublication({ title: 'Paper B', doi: '10.1000/b' }),
          buildPublication({ title: '', doi: '10.1000/d' }),
        ],
      });

      const publications = within(field('Publications'));
      expect(
        publications.getByRole('link', { name: 'Paper A' })
      ).toHaveAttribute('href', 'https://example.org/a');
      expect(
        publications.getByRole('link', { name: 'Paper B' })
      ).toHaveAttribute('href', 'https://doi.org/10.1000/b');
      expect(
        publications.getByRole('link', { name: 'https://doi.org/10.1000/d' })
      ).toHaveAttribute('href', 'https://doi.org/10.1000/d');
      for (const link of publications.getAllByRole('link')) {
        expect(link).toHaveAttribute('target', '_blank');
        expect(link).toHaveAttribute('rel', 'noreferrer');
      }
    });

    it('shows a publication without URL or DOI as plain text', () => {
      renderSection({
        publications: [
          buildPublication({ title: 'Paper A', url: 'https://example.org/a' }),
          buildPublication({ title: 'Paper C' }),
        ],
      });

      const publications = within(field('Publications'));
      expect(publications.getByText('Paper C')).toBeInTheDocument();
      expect(
        publications.queryByRole('link', { name: 'Paper C' })
      ).not.toBeInTheDocument();
    });
  });

  it('names related resources by a readable qualifier and scheme:value', () => {
    renderSection({
      related_resources: [
        related({
          qualifier: 'bqmodel:isDerivedFrom',
          scheme: 'biomodels.db',
          value: 'BIOMD0000000001',
        }),
        related(),
      ],
    });

    const resources = within(field('Related'));
    expect(resources.getByText('Is derived from')).toBeInTheDocument();
    expect(
      resources.getByText('biomodels.db:BIOMD0000000001')
    ).toBeInTheDocument();
    expect(resources.getByText('Is version of')).toBeInTheDocument();
    expect(resources.getByText('MODEL1234')).toBeInTheDocument();
  });

  it('lists external IDs as key and value', () => {
    renderSection({ external_ids: { pmid: '12345678' } });

    const ids = within(field('External IDs'));
    expect(ids.getByText('pmid:')).toBeInTheDocument();
    expect(ids.getByText('12345678')).toBeInTheDocument();
  });

  it('joins funding sources with commas', () => {
    renderSection({ funding: ['NIH R01 AI000000', 'NSF 1234'] });

    expect(field('Funding')).toHaveTextContent(
      exactly('NIH R01 AI000000, NSF 1234')
    );
  });

  it('orders the fields with Source first and long-form lists after the scalars', () => {
    renderSection({
      source_repository: 'biomodels',
      source_identifier: 'BIOMD0000000663',
      contact_email: 'ada@example.org',
      size_bytes: 1000,
      digest_sha256: DIGEST,
      registration_status: 'approved',
      metadata_reviewed_by: 'grace',
      contacts: [contact()],
      publications: [
        buildPublication({ title: 'Paper A' }),
        buildPublication({ title: 'Paper B' }),
      ],
      related_resources: [related()],
      external_ids: { pmid: '1' },
      funding: ['NIH'],
    });

    expect(termLabels()).toEqual([
      'Source',
      'Contact',
      'Size',
      'SHA-256',
      'Metadata review',
      'Contacts',
      'Publications',
      'Related',
      'External IDs',
      'Funding',
    ]);
  });
});
