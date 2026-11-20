import { FolderIcon } from '@heroicons/react/24/outline';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '~/test/render';
import { EmptyState } from '../empty-state';

const TestIcon = (props: React.SVGProps<SVGSVGElement>) => (
  <svg role="img" aria-label="Folder" {...props} />
);

describe('EmptyState', () => {
  it('shows the title as a level-3 heading', () => {
    renderWithProviders(<EmptyState icon={FolderIcon} title="No files" />);

    expect(
      screen.getByRole('heading', { level: 3, name: 'No files' })
    ).toBeInTheDocument();
  });

  it('shows the description when given', () => {
    renderWithProviders(
      <EmptyState
        icon={FolderIcon}
        title="No files"
        description="Nothing has been stored with this model yet."
      />
    );

    expect(
      screen.getByText('Nothing has been stored with this model yet.')
    ).toBeInTheDocument();
  });

  it('renders the action when given', () => {
    renderWithProviders(
      <EmptyState
        icon={FolderIcon}
        title="No files"
        action={<button type="button">Upload files</button>}
      />
    );

    expect(
      screen.getByRole('button', { name: 'Upload files' })
    ).toBeInTheDocument();
  });

  it('renders the icon but hides it from assistive technology', () => {
    renderWithProviders(<EmptyState icon={TestIcon} title="No files" />);

    expect(screen.getByRole('img', { hidden: true })).toHaveAttribute(
      'aria-label',
      'Folder'
    );
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
});
