import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '~/test/render';
import MarkdownPreview from '../file-preview-markdown';

describe('MarkdownPreview', () => {
  it('renders Markdown structure', () => {
    renderWithProviders(
      <MarkdownPreview>
        {'# Results\n\nSee **figure 2**.\n\n- one\n- two'}
      </MarkdownPreview>
    );

    expect(
      screen.getByRole('heading', { level: 1, name: 'Results' })
    ).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('figure 2')).toBeInTheDocument();
  });

  it('renders GitHub-flavoured tables', () => {
    renderWithProviders(
      <MarkdownPreview>
        {'| time | value |\n| --- | --- |\n| 0 | 1 |'}
      </MarkdownPreview>
    );

    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(
      screen.getByRole('columnheader', { name: 'time' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('columnheader', { name: 'value' })
    ).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '1' })).toBeInTheDocument();
  });

  it('does not turn raw HTML in the file into elements', () => {
    renderWithProviders(
      <MarkdownPreview>
        {
          '<img src="x" onerror="alert(1)">\n\n<a href="https://evil.example">click</a>'
        }
      </MarkdownPreview>
    );

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('neutralises javascript: links', () => {
    renderWithProviders(
      <MarkdownPreview>{'[run me](javascript:alert(1))'}</MarkdownPreview>
    );

    expect(screen.getByText('run me')).not.toHaveAttribute(
      'href',
      expect.stringMatching(/^javascript:/i)
    );
  });

  it('keeps ordinary links', () => {
    renderWithProviders(
      <MarkdownPreview>{'[docs](https://example.org/docs)'}</MarkdownPreview>
    );

    expect(screen.getByRole('link', { name: 'docs' })).toHaveAttribute(
      'href',
      'https://example.org/docs'
    );
  });
});
