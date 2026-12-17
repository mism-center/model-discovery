import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { buildEvidenceCard } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { AnswerMarkdown } from '../answer-markdown';

const ANCHOR = 'evidence-t1-biomodels_biomd0000000663';
const CITATION =
  'Wodarz2007 - HIV/CD4 T-cell interaction [biomodels_biomd0000000663]';
const CITING = `See **${CITATION}** for details.`;
const TARGET_ROW = (
  <ul>
    <li id={ANCHOR}>Wodarz card</li>
  </ul>
);

function renderAnswer(
  markdown: string,
  cards = [buildEvidenceCard()],
  extra?: React.ReactNode
) {
  return renderWithProviders(
    <>
      <AnswerMarkdown cards={cards} turnId="t1">
        {markdown}
      </AnswerMarkdown>
      {extra}
    </>
  );
}

describe('AnswerMarkdown', () => {
  it("renders the answer's markdown structure", () => {
    renderAnswer('## Overview\n\nModels:\n\n- Model A\n- Model B', []);

    expect(
      screen.getByRole('heading', { level: 2, name: 'Overview' })
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole('listitem').map((item) => item.textContent)
    ).toEqual(['Model A', 'Model B']);
  });

  it.each([
    [
      'a title',
      '# Summary',
      () => screen.getByRole('heading', { level: 1, name: 'Summary' }),
    ],
    [
      'a subheading',
      '### Details',
      () => screen.getByRole('heading', { level: 3, name: 'Details' }),
    ],
    [
      'a numbered list',
      '1. First',
      () => within(screen.getByRole('list')).getByText('First'),
    ],
    [
      'a quote',
      '> Quoted note',
      () => within(screen.getByRole('blockquote')).getByText('Quoted note'),
    ],
    ['a rule', 'Above\n\n---\n\nBelow', () => screen.getByRole('separator')],
  ])('renders %s', (_, markdown, find) => {
    renderAnswer(markdown, []);
    expect(find()).toBeInTheDocument();
  });

  it.each([
    ['inline code', 'Run `simulate`.', 'simulate'],
    ['a code block', '```\nx = 1\n```', 'x = 1'],
  ])('renders %s', (_, markdown, code) => {
    renderAnswer(markdown, []);
    expect(screen.getByRole('code')).toHaveTextContent(code);
  });

  it('renders GitHub-flavoured tables', () => {
    renderAnswer(
      '| Model | Scale |\n|---|---|\n| HIV latency | cellular |',
      []
    );

    const table = within(screen.getByRole('table'));
    expect(
      table.getByRole('columnheader', { name: 'Model' })
    ).toBeInTheDocument();
    expect(
      table.getByRole('cell', { name: 'HIV latency' })
    ).toBeInTheDocument();
  });

  it('opens answer links in a new tab without passing opener or referrer', () => {
    renderAnswer('See [BioModels](https://www.ebi.ac.uk/biomodels/).', []);

    const link = screen.getByRole('link', { name: 'BioModels' });
    expect(link).toHaveAttribute('href', 'https://www.ebi.ac.uk/biomodels/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noreferrer noopener');
  });

  it('shows raw HTML as text and neutralises javascript: links', () => {
    renderAnswer(
      'Hi <img src=x onerror=alert(1)> and [click](javascript:alert(1))',
      []
    );

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(
      screen.getByText(/<img src=x onerror=alert\(1\)>/)
    ).toBeInTheDocument();
    expect(screen.getByText('click').getAttribute('href')).not.toMatch(
      /^javascript:/i
    );
  });

  it('links a bolded citation to its evidence card', () => {
    renderAnswer(CITING);

    const link = screen.getByRole('link', { name: CITATION });
    expect(link).toHaveAttribute('href', `#${ANCHOR}`);
    expect(link).not.toHaveAttribute('target');
  });

  it.each([
    ['emphasis', '**Model *X* [biomodels_biomd0000000663]**'],
    ['code', '**Model X [`biomodels_biomd0000000663`]**'],
    ['a line break', '**Model X\\\n[biomodels_biomd0000000663]**'],
  ])(
    'recognises a citation whose bold text contains other formatting: %s',
    (_, markdown) => {
      renderAnswer(markdown);

      expect(
        screen.getByRole('link', {
          name: /^Model X\s+\[biomodels_biomd0000000663\]$/,
        })
      ).toHaveAttribute('href', `#${ANCHOR}`);
    }
  );

  it('links citations to the cards it is given now', () => {
    const { rerender } = renderAnswer(CITING, []);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();

    rerender(
      <AnswerMarkdown cards={[buildEvidenceCard()]} turnId="t1">
        {CITING}
      </AnswerMarkdown>
    );

    expect(screen.getByRole('link', { name: CITATION })).toHaveAttribute(
      'href',
      `#${ANCHOR}`
    );
  });

  it('leaves other bold text plain', () => {
    renderAnswer('**Important:** see **Other [tooldb_unknown]**.');

    expect(screen.queryAllByRole('link')).toEqual([]);
    expect(screen.getByText('Important:')).toBeInTheDocument();
    expect(screen.getByText('Other [tooldb_unknown]')).toBeInTheDocument();
  });

  it('lets a citation click jump to its card when the address bar has another hash', async () => {
    history.replaceState(null, '', '#elsewhere');
    const { user } = renderAnswer(CITING, [buildEvidenceCard()], TARGET_ROW);

    await user.click(screen.getByRole('link', { name: CITATION }));

    await waitFor(() => expect(globalThis.location.hash).toBe(`#${ANCHOR}`));
  });

  it('scrolls to the card again when its citation is clicked a second time', async () => {
    history.replaceState(null, '', `#${ANCHOR}`);
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
    const { user } = renderAnswer(CITING, [buildEvidenceCard()], TARGET_ROW);

    await user.click(screen.getByRole('link', { name: CITATION }));

    expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'start' });
    expect(scroll.mock.contexts[0]).toBe(screen.getByText('Wodarz card'));
  });

  it('leaves a second click to the browser when its card is not on the page', async () => {
    history.replaceState(null, '', `#${ANCHOR}`);
    const clicks: MouseEvent[] = [];
    const record = (event: MouseEvent) => clicks.push(event);
    document.addEventListener('click', record);
    onTestFinished(() => document.removeEventListener('click', record));
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
    const { user } = renderAnswer(CITING);

    await user.click(screen.getByRole('link', { name: CITATION }));

    expect(clicks).toHaveLength(1);
    expect(clicks[0].defaultPrevented).toBe(false);
    expect(scroll).not.toHaveBeenCalled();
  });
});
