import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '~/test/render';
import { BackToTop } from '../back-to-top';

let style: HTMLStyleElement;

// jsdom loads no app CSS, and the button hides itself only through Tailwind's `invisible`.
beforeEach(() => {
  style = document.createElement('style');
  style.textContent = '.invisible { visibility: hidden; }';
  document.head.append(style);
});

afterEach(() => {
  style.remove();
});

const backToTop = () => screen.queryByRole('button', { name: 'Back to top' });

function scrollPage(y: number) {
  vi.stubGlobal('scrollY', y);
  fireEvent.scroll(globalThis.window);
}

function stubMatchMedia(reduce: boolean) {
  const matchMedia = vi.fn((query: string) => ({
    matches: reduce && query === '(prefers-reduced-motion: reduce)',
  }));
  vi.stubGlobal('matchMedia', matchMedia);
  return matchMedia;
}

describe('BackToTop', () => {
  it('is hidden at the top of the page', () => {
    renderWithProviders(<BackToTop />);

    expect(backToTop()).not.toBeInTheDocument();
  });

  it('stays hidden when scrolled exactly 600px', () => {
    renderWithProviders(<BackToTop />);

    scrollPage(600);

    expect(backToTop()).not.toBeInTheDocument();
  });

  it('appears once scrolled past 600px', () => {
    renderWithProviders(<BackToTop />);

    scrollPage(601);

    expect(screen.getByRole('button', { name: 'Back to top' })).toBeVisible();
  });

  it('is visible on mount when the page is already scrolled', () => {
    vi.stubGlobal('scrollY', 900);

    renderWithProviders(<BackToTop />);

    expect(screen.getByRole('button', { name: 'Back to top' })).toBeVisible();
  });

  it('hides again when scrolled back to the top', () => {
    vi.stubGlobal('scrollY', 900);
    renderWithProviders(<BackToTop />);

    scrollPage(0);

    expect(backToTop()).not.toBeInTheDocument();
  });

  it('uses the threshold it is given', () => {
    renderWithProviders(<BackToTop threshold={200} />);

    scrollPage(201);

    expect(screen.getByRole('button', { name: 'Back to top' })).toBeVisible();
  });

  it('re-evaluates visibility when the threshold changes', () => {
    vi.stubGlobal('scrollY', 300);
    const { rerender } = renderWithProviders(<BackToTop />);
    expect(backToTop()).not.toBeInTheDocument();

    rerender(<BackToTop threshold={200} />);

    expect(screen.getByRole('button', { name: 'Back to top' })).toBeVisible();
  });

  describe('when clicked', () => {
    it('scrolls smoothly to the top when matchMedia is unavailable', async () => {
      const scrollToSpy = vi.fn();
      vi.stubGlobal('scrollTo', scrollToSpy);
      vi.stubGlobal('scrollY', 900);
      const { user } = renderWithProviders(<BackToTop />);

      await user.click(screen.getByRole('button', { name: 'Back to top' }));

      expect(scrollToSpy).toHaveBeenCalledTimes(1);
      expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    });

    it('scrolls smoothly when the user has no reduced-motion preference', async () => {
      const scrollToSpy = vi.fn();
      vi.stubGlobal('scrollTo', scrollToSpy);
      stubMatchMedia(false);
      vi.stubGlobal('scrollY', 900);
      const { user } = renderWithProviders(<BackToTop />);

      await user.click(screen.getByRole('button', { name: 'Back to top' }));

      expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    });

    it('jumps without animation when the user prefers reduced motion', async () => {
      const scrollToSpy = vi.fn();
      vi.stubGlobal('scrollTo', scrollToSpy);
      const matchMedia = stubMatchMedia(true);
      vi.stubGlobal('scrollY', 900);
      const { user } = renderWithProviders(<BackToTop />);

      await user.click(screen.getByRole('button', { name: 'Back to top' }));

      expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
      expect(matchMedia).toHaveBeenCalledWith(
        '(prefers-reduced-motion: reduce)'
      );
    });
  });
});
