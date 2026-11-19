import { describe, expect, it } from 'vitest';

import type { CairnsEvidenceCard } from '~/api/endpoints/cairns';
import { citationToolId, citedToolIds, evidenceAnchorId } from '../citations';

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

describe('citedToolIds', () => {
  it('returns the ids whose bracketed form appears in the answer', () => {
    const cards = [
      buildEvidenceCard({ tool_id: 'biomodels_biomd0000000663' }),
      buildEvidenceCard({ tool_id: 'tooldb_copasi', name: 'COPASI' }),
      buildEvidenceCard({
        tool_id: 'biomodels_biomd0000000700',
        name: 'Uncited',
      }),
    ];
    const answer =
      'See **Wodarz2007 - HIV/CD4 T-cell interaction [biomodels_biomd0000000663]** and **COPASI [tooldb_copasi]**.';

    expect(citedToolIds(answer, cards)).toEqual(
      new Set(['biomodels_biomd0000000663', 'tooldb_copasi'])
    );
  });

  it('does not count an id mentioned without brackets', () => {
    const answer = 'The record biomodels_biomd0000000663 is related.';

    expect(citedToolIds(answer, [buildEvidenceCard()]).size).toBe(0);
  });

  it('does not cite an id that is only a prefix of a cited one', () => {
    const cards = [
      buildEvidenceCard({ tool_id: 'biomodels_biomd0000000663' }),
      buildEvidenceCard({ tool_id: 'biomodels_biomd000000066' }),
    ];
    const answer = 'See **Wodarz2007 [biomodels_biomd0000000663]**.';

    expect(citedToolIds(answer, cards)).toEqual(
      new Set(['biomodels_biomd0000000663'])
    );
  });

  it('never cites a card without a tool id', () => {
    const cards = [buildEvidenceCard({ tool_id: '' })];

    expect(citedToolIds('Results [] were sparse.', cards).size).toBe(0);
  });
});

describe('citationToolId', () => {
  it('returns the card a bolded citation names', () => {
    const cards = [
      buildEvidenceCard({ tool_id: 'tooldb_copasi', name: 'COPASI' }),
      buildEvidenceCard(),
    ];

    expect(
      citationToolId(
        'Wodarz2007 - HIV/CD4 T-cell interaction [biomodels_biomd0000000663]',
        cards
      )
    ).toBe('biomodels_biomd0000000663');
  });

  it.each(['Important', 'Other model [biomodels_biomd9999999999]'])(
    'returns undefined for ordinary emphasis and for unknown ids (%s)',
    (text) => {
      expect(citationToolId(text, [buildEvidenceCard()])).toBeUndefined();
    }
  );

  it('ignores cards without a tool id', () => {
    expect(
      citationToolId('Empty []', [buildEvidenceCard({ tool_id: '' })])
    ).toBeUndefined();
  });
});

describe('evidenceAnchorId', () => {
  it('combines turn and tool id', () => {
    expect(evidenceAnchorId('turn-1', 'biomodels_biomd0000000663')).toBe(
      'evidence-turn-1-biomodels_biomd0000000663'
    );
  });

  it("replaces every character outside letters, digits, '_' and '-' with '-'", () => {
    expect(evidenceAnchorId('turn-1', 'MISM:model/1.0 v2')).toBe(
      'evidence-turn-1-MISM-model-1-0-v2'
    );
  });

  it('gives the same card distinct anchors in different turns', () => {
    expect(evidenceAnchorId('turn-1', 'tooldb_copasi')).not.toBe(
      evidenceAnchorId('turn-2', 'tooldb_copasi')
    );
  });
});
