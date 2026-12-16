import { BreadcrumbItem } from '@heroui/react';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '~/test/render';
import BreadcrumbsNav, { CompactBreadcrumbs } from '../breadcrumbs';

describe.each([
  ['BreadcrumbsNav', BreadcrumbsNav],
  ['CompactBreadcrumbs', CompactBreadcrumbs],
] as const)('%s', (_name, Trail) => {
  it('renders its items as a breadcrumb trail', () => {
    renderWithProviders(
      <Trail>
        <BreadcrumbItem href="/">Home</BreadcrumbItem>
        <BreadcrumbItem href="/search">Search</BreadcrumbItem>
        <BreadcrumbItem>HIV Latency Model</BreadcrumbItem>
      </Trail>
    );

    const nav = within(screen.getByRole('navigation', { name: 'Breadcrumbs' }));
    expect(nav.getByRole('link', { name: 'Home' })).toHaveAttribute(
      'href',
      '/'
    );
    expect(nav.getByRole('link', { name: 'Search' })).toHaveAttribute(
      'href',
      '/search'
    );
    expect(nav.getByText('HIV Latency Model')).toBeInTheDocument();
  });

  it('forwards other props to the breadcrumbs', () => {
    renderWithProviders(
      <Trail aria-label="Model trail">
        <BreadcrumbItem href="/">Home</BreadcrumbItem>
        <BreadcrumbItem>My Runs</BreadcrumbItem>
      </Trail>
    );

    expect(
      screen.getByRole('navigation', { name: 'Model trail' })
    ).toBeInTheDocument();
  });
});
