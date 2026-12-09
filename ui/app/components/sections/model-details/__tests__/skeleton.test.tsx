import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '~/test/render';
import {
  ModelDetailsSkeleton,
  SectionListSkeleton,
  SectionNavSkeleton,
} from '../skeleton';

describe('skeletons', () => {
  it('ModelDetailsSkeleton marks the page body busy', () => {
    renderWithProviders(<ModelDetailsSkeleton />);
    expect(screen.getAllByRole('generic', { busy: true })).toHaveLength(1);
  });

  it('SectionListSkeleton marks the section body busy', () => {
    renderWithProviders(<SectionListSkeleton rows={3} />);
    expect(screen.getAllByRole('generic', { busy: true })).toHaveLength(1);
  });

  it('SectionNavSkeleton marks the rail busy', () => {
    renderWithProviders(<SectionNavSkeleton items={7} />);
    expect(screen.getAllByRole('generic', { busy: true })).toHaveLength(1);
  });
});
