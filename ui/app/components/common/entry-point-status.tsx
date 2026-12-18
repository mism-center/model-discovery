import cn from 'classnames';

import type { EntryPointDTO } from '~/api';

/**
 * Split an entry point's `purpose` into a title (its first sentence, end
 * punctuation dropped) and a description (whatever follows). Annotations mostly
 * write one short sentence, so the description is usually empty -- repeating the
 * title underneath it would say the same thing twice. No purpose: the command
 * is the title, since that is all there is to tell entries apart.
 */
export function entryPointHeading(
  entryPoint: EntryPointDTO,
  index: number
): { title: string; description: string } {
  const purpose = entryPoint.purpose?.trim() ?? '';
  const [first = ''] = purpose.split(/(?<=[.!?])\s+/);
  const title =
    first.replace(/[.!?]$/, '') ||
    entryPoint.command?.trim() ||
    `Entry point ${index + 1}`;
  return { title, description: purpose.slice(first.length).trim() };
}

/**
 * The one rule for every status signal (pill, legend, run-dialog warning): read
 * from the structured `verification` field, never from `purpose` -- prose such
 * as "not yet validated" goes stale the moment a build runs the entry. Only
 * `verified` counts; failed, skipped, ran with no result, and never built are
 * all "Not verified".
 */
export function isVerified(entryPoint: EntryPointDTO | undefined): boolean {
  return entryPoint?.verification?.status === 'verified';
}

/**
 * Green "Verified" or amber "Not verified". No tooltip of its own: inside a
 * listbox option a tooltip fights the option for hover and focus, so callers
 * that want one wrap the pill themselves.
 */
export function EntryPointStatusPill({ verified }: { verified: boolean }) {
  return (
    <span
      className={cn(
        'shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold',
        verified
          ? 'bg-success-100 text-success-700'
          : 'bg-warning-100 text-warning-700'
      )}
    >
      {verified ? 'Verified' : 'Not verified'}
    </span>
  );
}
