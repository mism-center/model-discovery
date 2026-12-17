import { describe, expect, it } from 'vitest';

import { meta } from '../chat';

describe('chat meta', () => {
  it('sets the Assistant title and description', () => {
    expect(meta()).toEqual([
      { title: 'Assistant | Multiscale Model Portal | MISM' },
      {
        name: 'description',
        content:
          'Multiscale Immune Systems Modeling - Multiscale Model Portal - Ask about multiscale models and tools in natural language',
      },
    ]);
  });
});
