import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '~/test/render';
import {
  ExecutionPill,
  RegistrationStatusPill,
  SourcePill,
} from '../model-pills';

function renderInBadges(pill: React.ReactNode) {
  renderWithProviders(
    <div role="group" aria-label="Badges">
      {pill}
    </div>
  );
}

describe('ExecutionPill', () => {
  it('labels an executable model', () => {
    renderWithProviders(<ExecutionPill executable />);

    expect(screen.getByText('Executable')).toBeInTheDocument();
    expect(screen.queryByText('Non-executable')).not.toBeInTheDocument();
  });

  it('states that a model is non-executable instead of omitting the badge', () => {
    renderWithProviders(<ExecutionPill executable={false} />);

    expect(screen.getByText('Non-executable')).toBeInTheDocument();
  });
});

describe('SourcePill', () => {
  it('shows the repository key as-is', () => {
    renderWithProviders(<SourcePill repository="physiome" />);

    expect(screen.getByText('physiome')).toBeInTheDocument();
  });

  it.each(['', null, undefined])(
    'renders nothing for an uploaded model (%j)',
    (repository) => {
      renderInBadges(<SourcePill repository={repository} />);

      expect(
        screen.getByRole('group', { name: 'Badges' })
      ).toBeEmptyDOMElement();
    }
  );
});

describe('RegistrationStatusPill', () => {
  it.each([
    ['draft', 'Draft'],
    ['annotating', 'Annotating'],
    ['annotation_failed', 'Annotation failed'],
    ['pending_review', 'Pending review'],
    ['rejected', 'Rejected'],
  ] as const)('labels the unapproved status %s', (status, label) => {
    renderWithProviders(<RegistrationStatusPill status={status} />);

    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it.each(['approved', ''] as const)(
    'renders nothing for approved or empty status (%j)',
    (status) => {
      renderInBadges(<RegistrationStatusPill status={status} />);

      expect(
        screen.getByRole('group', { name: 'Badges' })
      ).toBeEmptyDOMElement();
    }
  );
});
