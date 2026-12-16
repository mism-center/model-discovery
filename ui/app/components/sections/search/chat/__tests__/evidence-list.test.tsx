import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { buildEvidenceCard } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { EvidenceList } from '../evidence-list';

const make = (id: string, name: string) =>
  buildEvidenceCard({ tool_id: id, name, source: 'tooldb' });
const a = make('tooldb_a', 'Model A');
const b = make('tooldb_b', 'Model B');
const c = make('tooldb_c', 'Model C');

const CITES_C_THEN_A = '**Model C [tooldb_c]** and **Model A [tooldb_a]**';

function renderList(
  cards: ReturnType<typeof make>[],
  answer: string,
  turnId = 't1'
) {
  return renderWithProviders(
    <EvidenceList answer={answer} cards={cards} turnId={turnId} />
  );
}

const headings = () =>
  screen
    .getAllByRole('heading', { level: 3 })
    .map((heading) => heading.textContent);
const toggle = () => screen.queryByRole('button', { name: /^Show / });

describe('EvidenceList', () => {
  it('shows only the cards the answer cites, in retrieved order', () => {
    renderList([a, b, c], CITES_C_THEN_A);

    expect(headings()).toEqual(['Search Results', 'Model A', 'Model C']);
    expect(
      screen.getByRole('button', { name: 'Show all 3 retrieved' })
    ).toBeInTheDocument();
  });

  it('toggles between every retrieved card and only the cited ones', async () => {
    const { user } = renderList([a, b, c], CITES_C_THEN_A);

    await user.click(
      screen.getByRole('button', { name: 'Show all 3 retrieved' })
    );

    expect(headings()).toEqual([
      'Search Results',
      'Model A',
      'Model B',
      'Model C',
    ]);
    expect(
      screen.getByRole('button', { name: 'Show cited only' })
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show cited only' }));

    expect(headings()).toEqual(['Search Results', 'Model A', 'Model C']);
    expect(
      screen.getByRole('button', { name: 'Show all 3 retrieved' })
    ).toBeInTheDocument();
  });

  it('shows every card without a toggle when the answer cites none', () => {
    renderList([a, b, c], 'Several models cover HIV.');

    expect(headings()).toEqual([
      'Search Results',
      'Model A',
      'Model B',
      'Model C',
    ]);
    expect(toggle()).not.toBeInTheDocument();
  });

  it('shows every card without a toggle when the answer cites all of them', () => {
    renderList([a, b], '**Model A [tooldb_a]** **Model B [tooldb_b]**');

    expect(headings()).toEqual(['Search Results', 'Model A', 'Model B']);
    expect(toggle()).not.toBeInTheDocument();
  });

  it('updates which cards are cited when the answer changes', () => {
    const { rerender } = renderList([a, b, c], CITES_C_THEN_A);

    rerender(
      <EvidenceList
        answer="**Model B [tooldb_b]**"
        cards={[a, b, c]}
        turnId="t1"
      />
    );

    expect(headings()).toEqual(['Search Results', 'Model B']);
  });

  it('renders nothing when no cards were retrieved', () => {
    renderWithProviders(
      <section aria-label="Answer">
        <EvidenceList
          answer="Several models cover HIV."
          cards={[]}
          turnId="t1"
        />
      </section>
    );

    expect(
      screen.getByRole('region', { name: 'Answer' })
    ).toBeEmptyDOMElement();
  });

  it("anchors each card for this turn's citations", () => {
    renderList([a, b], '', 'turn-7');

    expect(screen.getAllByRole('listitem').map((item) => item.id)).toEqual([
      'evidence-turn-7-tooldb_a',
      'evidence-turn-7-tooldb_b',
    ]);
  });
});
