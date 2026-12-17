import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '~/test/render';
import { AIModeCard } from '../ai-mode-card';

describe('AIModeCard', () => {
  it('links the card to /chat and navigates there in-app', async () => {
    const { user, location } = renderWithProviders(<AIModeCard />);
    const link = screen.getByRole('link', { name: /Launch Assistant/ });
    expect(link).toHaveAttribute('href', '/chat');

    await user.click(link);

    expect(location().pathname).toBe('/chat');
  });

  it('pitches AI Mode with a heading and a Launch Assistant call to action', () => {
    renderWithProviders(<AIModeCard />);

    expect(
      screen.getByRole('heading', {
        level: 3,
        name: 'Complex query? Use natural language.',
      })
    ).toBeInTheDocument();
    expect(screen.getByText('AI Mode')).toBeInTheDocument();
    expect(screen.getByText('Launch Assistant')).toBeInTheDocument();
  });
});
