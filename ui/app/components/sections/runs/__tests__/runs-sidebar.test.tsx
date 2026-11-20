import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildResourceSummary, buildRun, buildUserRun } from '~/test/factories';
import { renderWithProviders } from '~/test/render';
import type { RunFilters } from '../run-filters';
import { RunsSidebar } from '../runs-sidebar';

const alpha = buildResourceSummary({ id: 'model-a', name: 'Alpha Model' });
const beta = buildResourceSummary({ id: 'model-b', name: 'Beta Model' });

const ALPHA_DONE = buildUserRun({
  model: alpha,
  run: buildRun({ id: 'run-1', model_id: 'model-a', status: 'completed' }),
});
const ALPHA_FAILED = buildUserRun({
  model: alpha,
  run: buildRun({ id: 'run-2', model_id: 'model-a', status: 'failed' }),
});
const BETA_DONE = buildUserRun({
  model: beta,
  run: buildRun({ id: 'run-3', model_id: 'model-b', status: 'completed' }),
});
const RUNS = [ALPHA_DONE, ALPHA_FAILED, BETA_DONE];

const filters = (overrides: Partial<RunFilters> = {}): RunFilters => ({
  q: '',
  models: [],
  hasOutputs: false,
  ...overrides,
});

function setup(props: { runs?: typeof RUNS; filters?: RunFilters } = {}) {
  const onModelsChange = vi.fn();
  const onDateChange = vi.fn();
  const onHasOutputsChange = vi.fn();
  const element = (
    next: { runs?: typeof RUNS; filters?: RunFilters } = props
  ) => (
    <RunsSidebar
      runs={next.runs ?? RUNS}
      filters={next.filters ?? filters()}
      onModelsChange={onModelsChange}
      onDateChange={onDateChange}
      onHasOutputsChange={onHasOutputsChange}
    />
  );
  const view = renderWithProviders(element());
  return {
    ...view,
    onModelsChange,
    onDateChange,
    onHasOutputsChange,
    rerenderWith: (next: { runs?: typeof RUNS; filters?: RunFilters }) =>
      view.rerender(element(next)),
  };
}

const modelTrigger = () => screen.getByRole('button', { name: /^Model/ });
const createdTrigger = () => screen.getByRole('button', { name: /^Created/ });
const clearIn = (trigger: HTMLElement) =>
  within(trigger).queryByRole('button', { name: 'Clear' });
const calendarButtons = () =>
  screen.getAllByRole('button', { name: /^Calendar/ });
const valueNow = (spinners: HTMLElement[]) =>
  spinners.map((s) => s.getAttribute('aria-valuenow'));

let style: HTMLStyleElement;

beforeEach(() => {
  style = document.createElement('style');
  style.textContent = '.invisible { visibility: hidden; }';
  document.head.append(style);
});

afterEach(() => {
  style.remove();
});

describe('RunsSidebar', () => {
  describe('Model facet', () => {
    it('starts with the Model and Created facets expanded', () => {
      setup();

      expect(modelTrigger()).toHaveAttribute('aria-expanded', 'true');
      expect(createdTrigger()).toHaveAttribute('aria-expanded', 'true');
      expect(
        screen.getByRole('checkbox', { name: /^Alpha Model/ })
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Today' })).toBeInTheDocument();
    });

    it('lists each model in the runs as an option valued by its id, with its run count', () => {
      setup();

      const alphaBox = screen.getByRole('checkbox', { name: /^Alpha Model/ });
      const betaBox = screen.getByRole('checkbox', { name: /^Beta Model/ });
      expect((alphaBox as HTMLInputElement).value).toBe('model-a');
      expect(alphaBox).toHaveAccessibleName(/^Alpha Model\s*2$/);
      expect((betaBox as HTMLInputElement).value).toBe('model-b');
      expect(betaBox).toHaveAccessibleName(/^Beta Model\s*1$/);
    });

    it('counts model options over the runs the other filters leave', () => {
      setup({ filters: filters({ status: 'failed' }) });

      expect(
        screen.getByRole('checkbox', { name: /^Alpha Model/ })
      ).toHaveAccessibleName(/^Alpha Model\s*1$/);
      expect(
        screen.queryByRole('checkbox', { name: /^Beta Model/ })
      ).not.toBeInTheDocument();
    });

    it('ticks the models in filters.models', () => {
      setup({ filters: filters({ models: ['model-b'] }) });

      expect(
        screen.getByRole('checkbox', { name: /^Beta Model/ })
      ).toBeChecked();
      expect(
        screen.getByRole('checkbox', { name: /^Alpha Model/ })
      ).not.toBeChecked();
    });

    it('reports the new model selection when an option is ticked', async () => {
      const { user, onModelsChange } = setup({
        filters: filters({ models: ['model-a'] }),
      });

      await user.click(screen.getByRole('checkbox', { name: /^Beta Model/ }));

      expect(onModelsChange).toHaveBeenCalledTimes(1);
      expect(onModelsChange).toHaveBeenCalledWith(['model-a', 'model-b']);
    });

    it('says there are no models to filter when there are no runs', () => {
      setup({ runs: [] });

      expect(screen.getByText('No models to filter.')).toBeInTheDocument();
    });

    it("shows the Model facet's Clear only while a model is ticked", () => {
      const { rerenderWith } = setup();
      expect(clearIn(modelTrigger())).toBeNull();

      rerenderWith({ filters: filters({ models: ['model-a'] }) });

      expect(clearIn(modelTrigger())).toBeInTheDocument();
    });

    it('Model Clear reports an empty selection', async () => {
      const { user, onModelsChange } = setup({
        filters: filters({ models: ['model-a', 'model-b'] }),
      });

      await user.click(clearIn(modelTrigger())!);

      expect(onModelsChange).toHaveBeenCalledTimes(1);
      expect(onModelsChange).toHaveBeenCalledWith([]);
    });
  });

  describe('Created facet', () => {
    it("shows the Created facet's Clear while either date bound is set", () => {
      const { rerenderWith } = setup();
      expect(clearIn(createdTrigger())).toBeNull();

      rerenderWith({ filters: filters({ from: '2026-03-01' }) });
      expect(clearIn(createdTrigger())).toBeInTheDocument();

      rerenderWith({ filters: filters({ to: '2026-03-31' }) });
      expect(clearIn(createdTrigger())).toBeInTheDocument();
    });

    it('Created Clear reports both bounds cleared', async () => {
      const { user, onDateChange } = setup({
        filters: filters({ from: '2026-03-01', to: '2026-03-31' }),
      });

      await user.click(clearIn(createdTrigger())!);

      expect(onDateChange).toHaveBeenCalledTimes(1);
      expect(onDateChange).toHaveBeenCalledWith();
    });

    describe('presets', () => {
      it.each([
        ['Today', '2026-03-15'],
        ['7 days', '2026-03-08'],
        ['30 days', '2026-02-13'],
      ])(
        'the %s preset reports a From date that many days before today',
        async (label, expected) => {
          vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
          const { user, onDateChange } = setup();

          await user.click(screen.getByRole('button', { name: label }));

          expect(onDateChange).toHaveBeenCalledTimes(1);
          expect(onDateChange).toHaveBeenCalledWith(expected);
        }
      );

      it('computes preset dates on the UTC calendar', async () => {
        vi.stubEnv('TZ', 'America/New_York');
        vi.setSystemTime(new Date('2026-03-16T02:00:00Z'));
        const { user, onDateChange } = setup();

        await user.click(screen.getByRole('button', { name: 'Today' }));

        expect(onDateChange).toHaveBeenCalledWith('2026-03-16');
      });

      it('clicking the preset that matches filters.from clears the date range', async () => {
        vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
        const { user, onDateChange } = setup({
          filters: filters({ from: '2026-03-08' }),
        });

        await user.click(screen.getByRole('button', { name: '7 days' }));

        expect(onDateChange).toHaveBeenCalledTimes(1);
        expect(onDateChange).toHaveBeenCalledWith();
      });

      it('a custom To date means no preset is active', async () => {
        vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
        const { user, onDateChange } = setup({
          filters: filters({ from: '2026-03-08', to: '2026-03-20' }),
        });

        await user.click(screen.getByRole('button', { name: '7 days' }));

        expect(onDateChange).toHaveBeenCalledTimes(1);
        expect(onDateChange).toHaveBeenCalledWith('2026-03-08');
      });
    });

    describe('date pickers', () => {
      it('shows filters.from and filters.to in the From and To pickers', () => {
        setup({ filters: filters({ from: '2026-03-01', to: '2026-03-31' }) });

        expect(
          valueNow(screen.getAllByRole('spinbutton', { name: /month/i }))
        ).toEqual(['3', '3']);
        expect(
          valueNow(screen.getAllByRole('spinbutton', { name: /day/i }))
        ).toEqual(['1', '31']);
        expect(
          valueNow(screen.getAllByRole('spinbutton', { name: /year/i }))
        ).toEqual(['2026', '2026']);
      });

      it('picking a From date reports it along with the current To', async () => {
        vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
        const { user, onDateChange } = setup({
          filters: filters({ to: '2026-03-31' }),
        });

        await user.click(calendarButtons()[0]);
        await user.click(
          await screen.findByRole('button', { name: /March 1, 2026/ })
        );

        expect(onDateChange).toHaveBeenLastCalledWith(
          '2026-03-01',
          '2026-03-31'
        );
      });

      it('picking a To date reports it along with the current From', async () => {
        vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
        const { user, onDateChange } = setup({
          filters: filters({ from: '2026-03-01' }),
        });

        await user.click(calendarButtons()[1]);
        await user.click(
          await screen.findByRole('button', { name: /March 31, 2026/ })
        );

        expect(onDateChange).toHaveBeenLastCalledWith(
          '2026-03-01',
          '2026-03-31'
        );
      });

      it('picking a From date with no To set reports To unset', async () => {
        vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
        const { user, onDateChange } = setup();

        await user.click(calendarButtons()[0]);
        await user.click(
          await screen.findByRole('button', { name: /March 1, 2026/ })
        );

        expect(onDateChange.mock.lastCall).toEqual(['2026-03-01', undefined]);
      });

      it('picking a To date with no From set reports From unset', async () => {
        vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
        const { user, onDateChange } = setup();

        await user.click(calendarButtons()[1]);
        await user.click(
          await screen.findByRole('button', { name: /March 1, 2026/ })
        );

        expect(onDateChange).toHaveBeenLastCalledWith(undefined, '2026-03-01');
      });

      it('clearing the To date reports it unset and keeps From', async () => {
        const { user, onDateChange } = setup({
          filters: filters({ from: '2026-03-01', to: '2026-03-31' }),
        });

        const month = screen.getAllByRole('spinbutton', { name: /month/i })[1];
        await user.click(month);
        await user.click(month);
        await user.keyboard('{Backspace}');

        expect(onDateChange.mock.lastCall).toEqual(['2026-03-01', undefined]);
      });

      it('clearing the From date reports it unset and keeps To', async () => {
        const { user, onDateChange } = setup({
          filters: filters({ from: '2026-03-01', to: '2026-03-31' }),
        });

        const month = screen.getAllByRole('spinbutton', { name: /month/i })[0];
        await user.click(month);
        await user.click(month);
        await user.keyboard('{Backspace}');

        expect(onDateChange).toHaveBeenLastCalledWith(undefined, '2026-03-31');
      });

      it("the To calendar won't offer days before From", async () => {
        vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
        const { user } = setup({ filters: filters({ from: '2026-03-10' }) });

        await user.click(calendarButtons()[1]);
        await screen.findByRole('dialog');

        expect(
          screen.getByRole('button', { name: /March 9, 2026/ })
        ).toHaveAttribute('aria-disabled', 'true');
        expect(
          screen.getByRole('button', { name: /March 10, 2026/ })
        ).not.toHaveAttribute('aria-disabled', 'true');
      });

      it("the From calendar won't offer days after To", async () => {
        vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
        const { user } = setup({ filters: filters({ to: '2026-03-20' }) });

        await user.click(calendarButtons()[0]);
        await screen.findByRole('dialog');

        expect(
          screen.getByRole('button', { name: /March 21, 2026/ })
        ).toHaveAttribute('aria-disabled', 'true');
        expect(
          screen.getByRole('button', { name: /March 20, 2026/ })
        ).not.toHaveAttribute('aria-disabled', 'true');
      });
    });
  });

  describe('Has outputs', () => {
    it('shows Has outputs on when filters.hasOutputs is set', () => {
      setup({ filters: filters({ hasOutputs: true }) });

      expect(screen.getByRole('switch', { name: 'Has outputs' })).toBeChecked();
    });

    it('shows Has outputs off when filters.hasOutputs is not set', () => {
      setup({ filters: filters({ hasOutputs: false }) });

      expect(
        screen.getByRole('switch', { name: 'Has outputs' })
      ).not.toBeChecked();
    });

    it('reports Has outputs switched on', async () => {
      const { user, onHasOutputsChange } = setup({
        filters: filters({ hasOutputs: false }),
      });

      await user.click(screen.getByRole('switch', { name: 'Has outputs' }));

      expect(onHasOutputsChange).toHaveBeenCalledTimes(1);
      expect(onHasOutputsChange).toHaveBeenCalledWith(true);
    });
  });
});
