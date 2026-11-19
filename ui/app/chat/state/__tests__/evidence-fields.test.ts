import { describe, expect, it } from 'vitest';

import type { CairnsEvidenceCard } from '~/api/endpoints/cairns';
import type { components } from '~/api/generated/schema';
import { evidenceFields } from '../evidence-fields';

type ToolMetadata = components['schemas']['CairnsToolMetadataDTO'];

function buildEvidenceCard(
  overrides: Partial<CairnsEvidenceCard> = {}
): CairnsEvidenceCard {
  return {
    tool_id: 'biomodels_biomd0000000663',
    name: 'Wodarz2007 - HIV/CD4 T-cell interaction',
    source: 'BioModels',
    score: 0,
    snippet: '',
    url: '',
    ...overrides,
  };
}

function buildToolMetadata(
  overrides: Partial<ToolMetadata> = {}
): ToolMetadata {
  return {
    identifier: '',
    name: '',
    description: '',
    url: '',
    version: '',
    license: '',
    ...overrides,
  };
}

function withDescription(description: string) {
  return buildEvidenceCard({ metadata: buildToolMetadata({ description }) });
}

describe('evidenceFields', () => {
  it("labels a MISM record 'MISM'", () => {
    const card = buildEvidenceCard({ source: 'MISM_models' });

    expect(evidenceFields(card).sourceLabel).toBe('MISM');
  });

  it('shows any other source as CAIRNS names it', () => {
    const card = buildEvidenceCard({ source: 'BioModels' });

    expect(evidenceFields(card).sourceLabel).toBe('BioModels');
  });

  it('decodes the listed HTML entities in the description, case-insensitively, and trims it', () => {
    const card = withDescription(
      '  Tom &amp; Jerry &lt;b&gt; &QUOT;x&quot; it&apos;s &#39;y&#39;&nbsp;z  '
    );

    expect(evidenceFields(card).description).toBe(
      "Tom & Jerry <b> \"x\" it's 'y' z"
    );
  });

  it('decodes entities in a single pass', () => {
    expect(evidenceFields(withDescription('&amp;lt;')).description).toBe(
      '&lt;'
    );
  });

  it('treats a description that is only whitespace or &nbsp; as absent', () => {
    expect(
      evidenceFields(withDescription(' &nbsp; ')).description
    ).toBeUndefined();
  });

  it('never gives a MISM record an external link', () => {
    const card = buildEvidenceCard({
      source: 'MISM_models',
      url: 'https://example.org/a',
      metadata: buildToolMetadata({ url: 'https://example.org/b' }),
    });

    expect(evidenceFields(card).url).toBeUndefined();
  });

  it("prefers the card's url to the metadata's", () => {
    const card = buildEvidenceCard({
      url: 'https://www.ebi.ac.uk/biomodels/BIOMD0000000663',
      metadata: buildToolMetadata({ url: 'https://example.org/other' }),
    });

    expect(evidenceFields(card).url).toBe(
      'https://www.ebi.ac.uk/biomodels/BIOMD0000000663'
    );
  });

  it("falls back to the metadata's url when the card has none", () => {
    const card = buildEvidenceCard({
      url: '',
      metadata: buildToolMetadata({ url: 'https://example.org/record' }),
    });

    expect(evidenceFields(card).url).toBe('https://example.org/record');
  });

  it("uses the first citation's name", () => {
    const card = buildEvidenceCard({
      metadata: buildToolMetadata({
        citation: [
          {
            name: 'Wodarz D, Hamer DH. Math Biosci 2007',
            doi: '',
            pmid: '17439283',
            abstract: '',
          },
          { name: 'Another paper', doi: '', pmid: '', abstract: '' },
        ],
      }),
    });

    expect(evidenceFields(card).citation).toBe(
      'Wodarz D, Hamer DH. Math Biosci 2007'
    );
  });

  it('has no citation when the record lists none', () => {
    const card = buildEvidenceCard({
      metadata: buildToolMetadata({ citation: [] }),
    });

    expect(evidenceFields(card).citation).toBeUndefined();
  });

  it('reads categories, topic names and languages from the metadata', () => {
    const card = buildEvidenceCard({
      metadata: buildToolMetadata({
        application_category: ['Simulation'],
        topic_category: [
          {
            name: 'Immunology',
            identifier: 'topic_0804',
            url: '',
            in_defined_term_set: '',
          },
          {
            name: 'Virology',
            identifier: '',
            url: '',
            in_defined_term_set: '',
          },
        ],
        programming_language: ['SBML'],
      }),
    });

    expect(evidenceFields(card)).toMatchObject({
      categories: ['Simulation'],
      topics: ['Immunology', 'Virology'],
      languages: ['SBML'],
    });
  });

  it('drops topic terms with no name', () => {
    const card = buildEvidenceCard({
      metadata: buildToolMetadata({
        topic_category: [
          {
            name: 'Immunology',
            identifier: '',
            url: '',
            in_defined_term_set: '',
          },
          { name: '', identifier: '', url: '', in_defined_term_set: '' },
        ],
      }),
    });

    expect(evidenceFields(card).topics).toEqual(['Immunology']);
  });

  it('handles a card saved before CAIRNS returned metadata', () => {
    const card = buildEvidenceCard({ url: 'https://example.org/record' });

    expect(evidenceFields(card)).toEqual({
      name: 'Wodarz2007 - HIV/CD4 T-cell interaction',
      sourceLabel: 'BioModels',
      description: undefined,
      url: 'https://example.org/record',
      citation: undefined,
      categories: [],
      topics: [],
      languages: [],
    });
  });
});
