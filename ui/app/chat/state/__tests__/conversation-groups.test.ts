import { describe, expect, it } from 'vitest';

import { conversationTitle, groupConversations } from '../conversation-groups';
import type { ChatTurn, Conversation } from '../types';

const NOW = new Date(2026, 10, 19, 15, 30).getTime();
const TODAY_MIDNIGHT = new Date(2026, 10, 19).getTime();

function conversation(
  id: string,
  createdAt: number,
  turns: ChatTurn[] = []
): Conversation {
  return { id, createdAt, turns };
}

function askedTurn(id: string, question: string): ChatTurn {
  return { id, question, askedAt: NOW, status: 'answered', answer: 'Yes.' };
}

describe('conversationTitle', () => {
  it("is the conversation's first question", () => {
    const c = conversation('c', NOW, [
      askedTurn('t1', 'Which models cover HIV?'),
      askedTurn('t2', 'Which of those are executable?'),
    ]);

    expect(conversationTitle(c)).toBe('Which models cover HIV?');
  });

  it("falls back to 'New conversation' when nothing has been asked", () => {
    expect(conversationTitle(conversation('c', NOW))).toBe('New conversation');
  });
});

describe('groupConversations', () => {
  it('returns no groups for no conversations', () => {
    expect(groupConversations([], NOW)).toEqual([]);
  });

  it('bands Today, Previous 7 days, Older in that order, keeping the given order within each', () => {
    const older1 = conversation('older1', new Date(2026, 10, 1, 10).getTime());
    const today1 = conversation('today1', new Date(2026, 10, 19, 9).getTime());
    const week1 = conversation('week1', new Date(2026, 10, 16, 12).getTime());
    const today2 = conversation('today2', new Date(2026, 10, 19, 8).getTime());
    const older2 = conversation('older2', new Date(2026, 9, 20, 10).getTime());

    expect(
      groupConversations([older1, today1, week1, today2, older2], NOW)
    ).toEqual([
      { label: 'Today', conversations: [today1, today2] },
      { label: 'Previous 7 days', conversations: [week1] },
      { label: 'Older', conversations: [older1, older2] },
    ]);
  });

  it('drops empty bands', () => {
    const today1 = conversation('today1', new Date(2026, 10, 19, 9).getTime());
    const older1 = conversation('older1', new Date(2026, 10, 1, 10).getTime());

    const labels = groupConversations([today1, older1], NOW).map(
      (group) => group.label
    );

    expect(labels).toEqual(['Today', 'Older']);
  });

  it('starts Today at local midnight', () => {
    const atMidnight = conversation('a', TODAY_MIDNIGHT);
    const justBefore = conversation('b', TODAY_MIDNIGHT - 1);

    expect(groupConversations([atMidnight, justBefore], NOW)).toEqual([
      { label: 'Today', conversations: [atMidnight] },
      { label: 'Previous 7 days', conversations: [justBefore] },
    ]);
  });
});
