import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '~/test/render';
import {
  AbsentCell,
  Chip,
  ChipList,
  SectionAbsence,
  SectionCard,
  SubHeading,
  facetSearchLink,
  sectionId,
  sentenceCase,
} from '../primitives';
import { SectionCollapseProvider } from '../section-collapse';

describe('sectionId', () => {
  it.each([
    ['Overview', 'overview'],
    ['Model characterization', 'model-characterization'],
    ['Inputs & outputs', 'inputs-outputs'],
    ['Run history', 'run-history'],
    ['  Files!  ', 'files'],
    ['Step 3: results', 'step-3-results'],
  ])('turns %j into the anchor id %j', (title, expected) => {
    expect(sectionId(title)).toBe(expected);
  });
});

describe('facetSearchLink', () => {
  it('builds a filtered-search link for a terms facet', () => {
    expect(facetSearchLink('model_scales', 'Tissue')).toEqual({
      href: '/search?model_scales=Tissue',
      label: 'Search models where Model Scales includes Tissue',
    });
  });

  it('URL-encodes the value', () => {
    const link = facetSearchLink('domains', 'Cell & Tissue');
    expect(link?.href).toBe('/search?domains=Cell+%26+Tissue');
    expect(link?.label).toBe(
      'Search models where Domains includes Cell & Tissue'
    );
  });

  it('returns undefined for an undeclared facet', () => {
    expect(facetSearchLink('not_a_facet', 'x')).toBeUndefined();
  });

  it('returns undefined for a non-terms facet', () => {
    expect(facetSearchLink('created_at', '2024')).toBeUndefined();
  });
});

describe('sentenceCase', () => {
  it.each([
    ['non-spatial', 'Non-spatial'],
    ['3D', '3D'],
    ['', ''],
  ])('turns %j into %j', (value, expected) => {
    expect(sentenceCase(value)).toBe(expected);
  });
});

const toggle = () => screen.getByRole('button', { name: 'Execution' });

describe('SectionCard', () => {
  function renderCard(extra: Partial<Parameters<typeof SectionCard>[0]> = {}) {
    return renderWithProviders(
      <SectionCollapseProvider>
        <SectionCard title="Execution" {...extra}>
          <p>Body text</p>
        </SectionCard>
      </SectionCollapseProvider>
    );
  }
  it('under a provider renders its title as a level-2 heading with an expanded toggle', () => {
    renderCard();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Execution' })
    ).toBeInTheDocument();
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Body text')).toBeInTheDocument();
  });

  it("keeps its description out of the heading's and toggle's name", () => {
    renderCard({ description: 'Runtime environment.' });
    expect(
      screen.getByRole('heading', { level: 2, name: 'Execution' })
    ).toBeInTheDocument();
    expect(toggle()).toBeInTheDocument();
    expect(screen.getByText('Runtime environment.')).toBeInTheDocument();
  });

  it('hides its contents when its toggle is clicked', async () => {
    const { user } = renderCard();
    await user.click(toggle());
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Body text')).not.toBeInTheDocument();
  });

  it('shows its contents again on a second click', async () => {
    const { user } = renderCard();
    await user.click(toggle());
    await user.click(toggle());
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Body text')).toBeInTheDocument();
  });

  it('toggle controls the panel named after the section id', () => {
    renderWithProviders(
      <SectionCollapseProvider>
        <SectionCard title="Inputs & outputs">
          <p>Body</p>
        </SectionCard>
      </SectionCollapseProvider>
    );
    expect(
      screen.getByRole('button', { name: 'Inputs & outputs' })
    ).toHaveAttribute('aria-controls', 'inputs-outputs-panel');
  });

  it('renders its action as a separate control that does not toggle the section', async () => {
    const onUpload = vi.fn();
    const { user } = renderCard({
      action: (
        <button type="button" onClick={onUpload}>
          Upload
        </button>
      ),
    });
    await user.click(screen.getByRole('button', { name: 'Upload' }));
    expect(onUpload).toHaveBeenCalledTimes(1);
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
  });

  it('without a provider is a plain heading that always shows its contents', () => {
    renderWithProviders(
      <SectionCard title="Execution">
        <p>Body text</p>
      </SectionCard>
    );
    expect(
      screen.getByRole('heading', { level: 2, name: 'Execution' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Execution' })
    ).not.toBeInTheDocument();
    expect(screen.getByText('Body text')).toBeInTheDocument();
  });
});

describe('SectionAbsence', () => {
  it('states the given absence', () => {
    renderWithProviders(
      <SectionAbsence>
        No execution environment has been recorded.
      </SectionAbsence>
    );
    expect(
      screen.getByText('No execution environment has been recorded.')
    ).toBeInTheDocument();
    expect(screen.queryByText('Not recorded')).not.toBeInTheDocument();
  });
});

describe('AbsentCell', () => {
  it("hides its dash from assistive tech and says 'Not recorded' instead", () => {
    renderWithProviders(<AbsentCell />);
    expect(screen.getByText('—')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('Not recorded')).toBeInTheDocument();
  });
});

describe('SubHeading', () => {
  it('renders a level-3 heading carrying its anchor id', () => {
    renderWithProviders(<SubHeading id="parameters">Parameters</SubHeading>);
    expect(
      screen.getByRole('heading', { level: 3, name: 'Parameters' })
    ).toHaveAttribute('id', 'parameters');
  });
});

const tissueLink = () =>
  screen.getByRole('link', {
    name: 'Search models where Model Scales includes Tissue',
  });

describe('Chip', () => {
  it('with a terms facet links to a search filtered to its value', () => {
    renderWithProviders(<Chip facet="model_scales">Tissue</Chip>);
    expect(tissueLink()).toHaveAttribute('href', '/search?model_scales=Tissue');
    expect(tissueLink()).toHaveTextContent('Tissue');
  });

  it('navigates in-app to the filtered search when clicked', async () => {
    const { user, location } = renderWithProviders(
      <Chip facet="model_scales">Tissue</Chip>
    );
    await user.click(tissueLink());
    expect(location().pathname).toBe('/search');
    expect(location().search).toBe('?model_scales=Tissue');
  });

  it('filters on its value prop when given one', () => {
    renderWithProviders(
      <Chip facet="organisms" value="Homo sapiens">
        Human
      </Chip>
    );
    const link = screen.getByRole('link', {
      name: 'Search models where Organisms includes Homo sapiens',
    });
    expect(link).toHaveAttribute('href', '/search?organisms=Homo+sapiens');
    expect(link).toHaveTextContent('Human');
  });

  it('with an undeclared facet is plain text', () => {
    renderWithProviders(<Chip facet="not_a_facet">Tissue</Chip>);
    expect(screen.getByText('Tissue')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('without a facet is plain text', () => {
    renderWithProviders(<Chip>Required</Chip>);
    expect(screen.getByText('Required')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('whose children are not a string and that has no value stays plain', () => {
    renderWithProviders(
      <Chip facet="organisms">
        <em>Human</em>
      </Chip>
    );
    expect(screen.getByText('Human')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});

describe('ChipList', () => {
  it.each([[null], [undefined], [[]]])(
    "states 'Not recorded' for %j",
    (values) => {
      renderWithProviders(<ChipList values={values} facet="model_scales" />);
      expect(screen.getByText('Not recorded')).toBeInTheDocument();
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
    }
  );

  it('links each value to its filtered search, in order', () => {
    renderWithProviders(
      <ChipList values={['Tissue', 'Cellular']} facet="model_scales" />
    );
    expect(
      screen.getAllByRole('link').map((link) => link.getAttribute('href'))
    ).toEqual(['/search?model_scales=Tissue', '/search?model_scales=Cellular']);
  });

  it('without a facet shows plain values', () => {
    renderWithProviders(<ChipList values={['Tissue', 'Cellular']} />);
    expect(screen.getByText('Tissue')).toBeInTheDocument();
    expect(screen.getByText('Cellular')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
