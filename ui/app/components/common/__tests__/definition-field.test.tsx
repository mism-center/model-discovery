import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '~/test/render';
import {
  DefinitionField,
  hasItems,
  hasValue,
  NotRecorded,
} from '../definition-field';

describe('DefinitionField', () => {
  it('renders the label as the term and the value as its definition', () => {
    renderWithProviders(
      <dl>
        <DefinitionField label="Language">Python 3.11</DefinitionField>
      </dl>
    );

    expect(screen.getByRole('term')).toHaveTextContent('Language');
    expect(screen.getByRole('definition')).toHaveTextContent('Python 3.11');
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['false', false],
    ['an empty string', ''],
    ['a whitespace string', '   '],
    ['the unknown sentinel', 'unknown'],
    ['a padded, capitalised sentinel', ' Unknown '],
  ])("states 'Not recorded' for an absent value (%s)", (_, child) => {
    renderWithProviders(
      <dl>
        <DefinitionField label="Determinism">{child}</DefinitionField>
      </dl>
    );

    expect(
      within(screen.getByRole('definition')).getByText('Not recorded')
    ).toBeInTheDocument();
  });

  it('shows a numeric zero rather than treating it as absent', () => {
    renderWithProviders(
      <dl>
        <DefinitionField label="Replicates">{0}</DefinitionField>
      </dl>
    );

    expect(screen.getByRole('definition')).toHaveTextContent('0');
    expect(screen.queryByText('Not recorded')).not.toBeInTheDocument();
  });

  it('renders element children as given', () => {
    renderWithProviders(
      <dl>
        <DefinitionField label="DOI">
          <a href="https://doi.org/10.1000/xyz">10.1000/xyz</a>
        </DefinitionField>
      </dl>
    );

    expect(
      within(screen.getByRole('definition')).getByRole('link', {
        name: '10.1000/xyz',
      })
    ).toHaveAttribute('href', 'https://doi.org/10.1000/xyz');
    expect(screen.queryByText('Not recorded')).not.toBeInTheDocument();
  });
});

describe('NotRecorded', () => {
  it("says 'Not recorded' by default", () => {
    renderWithProviders(<NotRecorded />);

    expect(screen.getByText('Not recorded')).toBeInTheDocument();
  });

  it('shows the wording it is given', () => {
    renderWithProviders(<NotRecorded>No publications listed</NotRecorded>);

    expect(screen.getByText('No publications listed')).toBeInTheDocument();
    expect(screen.queryByText('Not recorded')).not.toBeInTheDocument();
  });
});

describe('hasValue', () => {
  it.each([null, undefined, '', '   ', 'unknown', 'UNKNOWN', '  unknown  '])(
    'is false for the absent string %j',
    (value) => {
      expect(hasValue(value)).toBe(false);
    }
  );

  it.each(['stochastic', ' spatial ', 'unknown species'])(
    'is true for the real value %j',
    (value) => {
      expect(hasValue(value)).toBe(true);
    }
  );
});

describe('hasItems', () => {
  it.each([null, undefined, []])('is false for %j', (value) => {
    expect(hasItems(value)).toBe(false);
  });

  it('is true for a list with entries', () => {
    expect(hasItems(['Homo sapiens'])).toBe(true);
  });
});
