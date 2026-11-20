import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { buildUser } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import { Footer } from '../footer';

function column(name: string) {
  return screen.getByRole('navigation', { name });
}

function linksIn(name: string) {
  return within(column(name))
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')]);
}

describe('Footer', () => {
  it('labels each link column as a navigation landmark with its heading', () => {
    renderWithProviders(<Footer />);

    const footer = screen.getByRole('contentinfo');
    for (const name of ['Models & Data', 'Info', 'MISM']) {
      const nav = within(footer).getByRole('navigation', { name });
      expect(
        within(nav).getByRole('heading', { level: 2, name })
      ).toBeInTheDocument();
    }
  });

  describe('Models & Data', () => {
    it('lists only Search under Models & Data when signed out', () => {
      renderWithProviders(<Footer />);

      expect(linksIn('Models & Data')).toEqual([['Search', '/search']]);
    });

    it('adds Contribute a Model and My Runs for a signed-in uploader', () => {
      renderWithProviders(<Footer />, {
        user: buildUser(),
        capabilities: { uploader: true },
      });

      expect(linksIn('Models & Data')).toEqual([
        ['Search', '/search'],
        ['Contribute a Model', '/upload'],
        ['My Runs', '/runs'],
      ]);
    });
  });

  describe('Info', () => {
    it('links the Info pages in the app and the contact address by email', () => {
      renderWithProviders(<Footer />);

      expect(linksIn('Info')).toEqual([
        ['About', '/about'],
        ['FAQ', '/faq'],
        ['User Support', '/support'],
        ['Contact Us', expect.stringMatching(/^mailto:/)],
      ]);
      for (const link of within(column('Info')).getAllByRole('link')) {
        expect(link).not.toHaveAttribute('target');
      }
    });

    it('navigates within the app from an internal footer link', async () => {
      const { user, location } = renderWithProviders(<Footer />);

      await user.click(
        within(column('Info')).getByRole('link', { name: 'FAQ' })
      );

      expect(location().pathname).toBe('/faq');
    });
  });

  it('opens MISM site links in a new tab', () => {
    renderWithProviders(<Footer />);

    expect(linksIn('MISM')).toEqual([
      ['Home', 'https://immunescale.org'],
      ['About MISM', 'https://immunescale.org/about-us'],
      [
        'Research',
        'https://immunescale.org/research-and-outreach/our-research/',
      ],
      ['Community', 'https://immunescale.org/our-community'],
    ]);
    for (const link of within(column('MISM')).getAllByRole('link')) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noreferrer');
    }
  });

  it('links the wordmark home', () => {
    renderWithProviders(<Footer />);

    expect(
      screen.getByRole('link', {
        name: 'MISM — Multiscale Immune Systems Modeling',
      })
    ).toHaveAttribute('href', '/');
  });

  it('shows the copyright for the current year', () => {
    vi.setSystemTime(new Date(2031, 5, 15));
    renderWithProviders(<Footer />);

    expect(
      screen.getByText(
        '© 2031 Multiscale Immune Systems Modeling. All rights reserved.'
      )
    ).toBeInTheDocument();
  });

  it('links the privacy policy', () => {
    renderWithProviders(<Footer />);

    expect(
      within(screen.getByRole('contentinfo')).getByRole('link', {
        name: 'Privacy Policy',
      })
    ).toHaveAttribute('href', '/privacy');
  });

  it('acknowledges the NIH award', () => {
    renderWithProviders(<Footer />);

    const notice = screen.getByText(
      /National Institute of Allergy and Infectious Diseases \(NIAID\)/
    );
    expect(notice).toHaveTextContent('U54AI191253');
  });
});
