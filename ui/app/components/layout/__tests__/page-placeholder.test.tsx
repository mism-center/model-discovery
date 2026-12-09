import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '~/test/render';
import { PagePlaceholder } from '../page-placeholder';

function renderPlaceholder() {
  return renderWithProviders(
    <PagePlaceholder
      title="Frequently asked questions"
      description="Answers to common questions are on their way."
    />
  );
}

describe('PagePlaceholder', () => {
  it('shows the title as the page heading with the description', () => {
    renderPlaceholder();

    const main = within(screen.getByRole('main'));
    expect(
      main.getByRole('heading', {
        level: 1,
        name: 'Frequently asked questions',
      })
    ).toBeInTheDocument();
    expect(
      main.getByText('Answers to common questions are on their way.')
    ).toBeInTheDocument();
    expect(main.getByText('Coming soon')).toBeInTheDocument();
  });

  it('takes the visitor back to search', async () => {
    const { user, location } = renderPlaceholder();

    await user.click(screen.getByRole('button', { name: 'Back to search' }));

    expect(location().pathname).toBe('/search');
  });
});
