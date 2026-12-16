import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { components } from '~/api/generated/schema';
import { buildEvidenceCard, buildToolMetadata } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { EvidenceCard } from '../evidence-card';

type Card = components['schemas']['CairnsEvidenceCardDTO'];

const term = (name: string) => ({
  name,
  identifier: '',
  url: '',
  in_defined_term_set: '',
});

function renderCard(card: Card, anchorId = 'evidence-t1-x') {
  return renderWithProviders(
    <ul>
      <EvidenceCard anchorId={anchorId} card={card} />
    </ul>
  );
}

const tooldb = (overrides: Partial<Card> = {}) =>
  buildEvidenceCard({ source: 'tooldb', ...overrides });

describe('EvidenceCard', () => {
  it("shows the record's name and source", () => {
    renderCard(
      buildEvidenceCard({
        name: 'HIV Latency Model',
        source: 'MISM_models',
        mism_model_id: 'model-1',
      })
    );

    expect(
      screen.getByRole('heading', { level: 3, name: 'HIV Latency Model' })
    ).toBeInTheDocument();
    expect(screen.getByText('MISM')).toBeInTheDocument();
  });

  it('shows the description and the citation when the record has them', () => {
    renderCard(
      tooldb({
        metadata: buildToolMetadata({
          description: 'Agent-based model of HIV latency.',
          citation: [
            {
              name: 'Wodarz D, Hamer DH. Math Biosci 2007',
              doi: '',
              pmid: '',
              abstract: '',
            },
          ],
        }),
      })
    );

    expect(
      screen.getByText('Agent-based model of HIV latency.')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Wodarz D, Hamer DH. Math Biosci 2007')
    ).toBeInTheDocument();
  });

  it('lists categories, topics and languages', () => {
    renderCard(
      tooldb({
        metadata: buildToolMetadata({
          application_category: ['Simulation', 'Systems biology'],
          topic_category: [term('Immunology'), term('Virology')],
          programming_language: ['SBML', 'Python'],
        }),
      })
    );

    expect(screen.getByText('Category')).toBeInTheDocument();
    expect(screen.getByText('Simulation, Systems biology')).toBeInTheDocument();
    expect(screen.getByText('Topics')).toBeInTheDocument();
    expect(screen.getByText('Immunology, Virology')).toBeInTheDocument();
    expect(screen.getByText('Language')).toBeInTheDocument();
    expect(screen.getByText('SBML, Python')).toBeInTheDocument();
  });

  it('omits attributes the record lacks', () => {
    renderCard(tooldb({ metadata: buildToolMetadata() }));

    expect(
      screen.getByRole('heading', {
        level: 3,
        name: 'Wodarz2007 - HIV/CD4 T-cell interaction',
      })
    ).toBeInTheDocument();
    expect(screen.queryByText('Category')).not.toBeInTheDocument();
    expect(screen.queryByText('Topics')).not.toBeInTheDocument();
    expect(screen.queryByText('Language')).not.toBeInTheDocument();
  });

  it('links to the record at its source in a new tab', () => {
    renderCard(tooldb({ url: 'https://bio.tools/abc' }));

    const link = screen.getByRole('link', { name: 'View details' });
    expect(link).toHaveAttribute('href', 'https://bio.tools/abc');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noreferrer noopener');
    expect(screen.queryByText('No link available')).not.toBeInTheDocument();
  });

  it('says no link is available when the record has neither a source page nor a registry model', () => {
    renderCard(tooldb({ url: '' }));

    expect(screen.getByText('No link available')).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'View details' })
    ).not.toBeInTheDocument();
  });

  it('links a registry model instead of its source page', () => {
    renderCard(
      buildEvidenceCard({
        source: 'MISM_models',
        url: 'https://mism-dev.renci.org/api/v1/models/model-1',
        mism_model_id: 'model-1',
      })
    );

    expect(
      screen.queryByRole('link', { name: 'View details' })
    ).not.toBeInTheDocument();
    expect(screen.queryByText('No link available')).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'View in registry' })
    ).toHaveAttribute('href', '/models/model-1');
  });

  it('carries the anchor its citations link to', () => {
    renderCard(tooldb(), 'evidence-t1-x');
    expect(screen.getByRole('listitem')).toHaveAttribute('id', 'evidence-t1-x');
  });
});
