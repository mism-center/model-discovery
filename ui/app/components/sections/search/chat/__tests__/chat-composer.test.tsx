import { screen } from '@testing-library/react';
import { createRef, useState, type RefObject } from 'react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { renderWithProviders } from '~/test/render';
import { ChatComposer } from '../chat-composer';

interface HarnessProps {
  initial?: string;
  onChange?: (value: string) => void;
  onSubmit?: () => void;
  onCancel?: () => void;
  isGenerating?: boolean;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
}

function Harness({ initial = '', ...props }: HarnessProps) {
  const [value, setValue] = useState(initial);
  return (
    <ChatComposer
      isGenerating={props.isGenerating ?? false}
      isOnHero={false}
      onCancel={props.onCancel ?? vi.fn()}
      onChange={(next) => {
        setValue(next);
        props.onChange?.(next);
      }}
      onSubmit={props.onSubmit ?? vi.fn()}
      textareaRef={props.textareaRef ?? createRef()}
      value={value}
    />
  );
}

const textbox = () =>
  screen.getByRole('textbox', {
    name: 'Ask a question about models and tools',
  });
const sendButton = () => screen.getByRole('button', { name: 'Send question' });

describe('ChatComposer', () => {
  it('shows the draft it is given and reports each edit', async () => {
    const onChange = vi.fn();
    const { user } = renderWithProviders(
      <Harness initial="HIV" onChange={onChange} />
    );
    expect(textbox()).toHaveValue('HIV');

    await user.type(textbox(), ' models');

    expect(textbox()).toHaveValue('HIV models');
    expect(onChange).toHaveBeenLastCalledWith('HIV models');
  });

  it.each(['', '   ', '\n\t'])(
    'disables Send for a blank draft %j',
    (blank) => {
      renderWithProviders(<Harness initial={blank} />);
      expect(sendButton()).toBeDisabled();
    }
  );

  it('enables Send for a draft with text', () => {
    renderWithProviders(<Harness initial="hiv" />);
    expect(sendButton()).toBeEnabled();
  });

  it('disables Send while an answer is being generated', () => {
    renderWithProviders(<Harness initial="hiv" isGenerating />);
    expect(sendButton()).toBeDisabled();
  });

  it('submits when Send is clicked', async () => {
    const onSubmit = vi.fn();
    const { user } = renderWithProviders(
      <Harness initial="hiv" onSubmit={onSubmit} />
    );

    await user.click(sendButton());

    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('stops the browser submitting the form, which would reload the page', async () => {
    const submits: Event[] = [];
    const record = (event: Event) => submits.push(event);
    document.addEventListener('submit', record);
    onTestFinished(() => document.removeEventListener('submit', record));
    const { user } = renderWithProviders(<Harness initial="hiv" />);

    await user.click(sendButton());

    expect(submits).toHaveLength(1);
    expect(submits[0].defaultPrevented).toBe(true);
  });

  it('submits on Enter without adding a new line', async () => {
    const onSubmit = vi.fn();
    const { user } = renderWithProviders(
      <Harness initial="hiv" onSubmit={onSubmit} />
    );

    await user.click(textbox());
    await user.keyboard('{Enter}');

    expect(onSubmit).toHaveBeenCalledOnce();
    expect(textbox()).toHaveValue('hiv');
  });

  it('adds a new line on Shift+Enter instead of submitting', async () => {
    const onSubmit = vi.fn();
    const { user } = renderWithProviders(
      <Harness initial="hiv" onSubmit={onSubmit} />
    );

    await user.click(textbox());
    await user.keyboard('{Shift>}{Enter}{/Shift}');

    expect(onSubmit).not.toHaveBeenCalled();
    expect(textbox()).toHaveValue('hiv\n');
  });

  it.each([
    ['the draft is blank', { initial: '   ' }],
    ['an answer is being generated', { initial: 'hiv', isGenerating: true }],
  ])("ignores Enter when sending isn't allowed: %s", async (_, props) => {
    const onSubmit = vi.fn();
    const { user } = renderWithProviders(
      <Harness {...props} onSubmit={onSubmit} />
    );

    await user.click(textbox());
    await user.keyboard('{Enter}');

    expect(onSubmit).not.toHaveBeenCalled();
    expect(textbox()).toHaveValue(props.initial);
  });

  it('cancels on Escape while an answer is being generated', async () => {
    const onCancel = vi.fn();
    const { user } = renderWithProviders(
      <Harness isGenerating onCancel={onCancel} />
    );

    await user.click(textbox());
    await user.keyboard('{Escape}');

    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('ignores Escape when nothing is being generated', async () => {
    const onCancel = vi.fn();
    const { user } = renderWithProviders(
      <Harness isGenerating={false} onCancel={onCancel} />
    );

    await user.click(textbox());
    await user.keyboard('{Escape}');

    expect(onCancel).not.toHaveBeenCalled();
  });

  it('attaches the given ref to the textarea', () => {
    const ref = createRef<HTMLTextAreaElement>();
    renderWithProviders(<Harness textareaRef={ref} />);
    expect(ref.current).toBe(textbox());
  });
});
