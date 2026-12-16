import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '~/test/render';
import { ChatHero } from '../chat-hero';

const QUESTIONS = [
  'What models describe HIV and CD4 T-cell interaction dynamics?',
  'Which tools simulate multiscale tissue mechanics and agent-based cell behaviour?',
  'How is tumour growth modelled under immune checkpoint inhibition?',
  'What models capture circadian rhythm oscillation in mammals?',
];

describe('ChatHero', () => {
  it.each(QUESTIONS)(
    'asks the example question that was clicked: %s',
    async (question) => {
      const onAsk = vi.fn();
      const { user } = renderWithProviders(
        <ChatHero animate={false} isCollapsed={false} onAsk={onAsk} />
      );

      await user.click(screen.getByRole('button', { name: question }));

      expect(onAsk).toHaveBeenCalledExactlyOnceWith(question);
    }
  );

  it('shows the hero when not collapsed', () => {
    renderWithProviders(
      <ChatHero animate={false} isCollapsed={false} onAsk={vi.fn()} />
    );

    expect(screen.getByText('AI Mode')).toBeVisible();
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Ask about models & tools in plain language',
      })
    ).toBeVisible();
  });

  it('hides the hero when collapsed', () => {
    renderWithProviders(
      <ChatHero animate={false} isCollapsed onAsk={vi.fn()} />
    );

    expect(screen.getByText('AI Mode')).not.toBeVisible();
  });
});
