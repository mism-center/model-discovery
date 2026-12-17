/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: 'vitest',
  plugins: ['@stryker-mutator/vitest-runner', './stryker-ignore-styling.mjs'],
  ignorers: ['styling'],
  // The Vitest runner doesn't re-evaluate a module between mutants, so mutants
  // in module-level code would be reported as surviving without having run.
  ignoreStatic: true,
  coverageAnalysis: 'perTest',
  reporters: ['clear-text', 'progress'],
  concurrency: 2,
};
