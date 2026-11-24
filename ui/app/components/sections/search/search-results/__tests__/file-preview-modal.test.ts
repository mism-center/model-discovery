import PrismAsyncLight from 'react-syntax-highlighter/dist/esm/prism-async-light';
import { describe, expect, it } from 'vitest';

import {
  previewCategory,
  PRISM_LANGUAGES,
  PRISM_LANGUAGES_BY_FILENAME,
} from '../file-preview-modal';

const { supportedLanguages } = PrismAsyncLight as unknown as {
  supportedLanguages: readonly string[];
};

describe('previewCategory', () => {
  it.each(['plot.png', 'figs/Photo.JPG', 'diagram.svg', 'scan.webp'])(
    'classifies image files as image, regardless of case: %s',
    (path) => {
      expect(previewCategory(path)).toBe('image');
    }
  );

  it.each([
    'weights.pkl',
    'archive.zip',
    'paper.pdf',
    'data.tar.gz',
    'model.onnx',
    'Sheet.XLSX',
  ])('marks binary formats as not previewable: %s', (path) => {
    expect(previewCategory(path)).toBeNull();
  });

  it.each(['results.csv', 'DATA.CSV', 'counts.tsv'])(
    'classifies CSV and TSV as table: %s',
    (path) => {
      expect(previewCategory(path)).toBe('table');
    }
  );

  it.each(['README.md', 'notes.markdown', 'analysis.Rmd', 'report.qmd'])(
    'classifies Markdown and its notebook dialects as markdown: %s',
    (path) => {
      expect(previewCategory(path)).toBe('markdown');
    }
  );

  it.each(['run.py', 'model.R', 'config.yaml', 'model.sbml', 'main.nf'])(
    'classifies source files with a known grammar as code: %s',
    (path) => {
      expect(previewCategory(path)).toBe('code');
    }
  );

  it.each([
    'Makefile',
    'src/Dockerfile',
    'go.mod',
    '.gitignore',
    'Cargo.lock',
    'Snakefile',
  ])(
    'recognises extensionless and specially named files as code: %s',
    (path) => {
      expect(previewCategory(path)).toBe('code');
    }
  );

  it('lets a known filename win over its extension', () => {
    expect(previewCategory('CMakeLists.txt')).toBe('code');
    expect(previewCategory('notes.txt')).toBe('text');
  });

  it.each(['.png', 'zip'])(
    'reads a leading dot or a bare name as no extension: %s',
    (path) => {
      expect(previewCategory(path)).toBe('text');
    }
  );

  it.each(['LICENSE', 'notes.txt', 'results.out', 'yarn.lock', '.hidden'])(
    'treats everything else as plain text: %s',
    (path) => {
      expect(previewCategory(path)).toBe('text');
    }
  );
});

describe('Prism language maps', () => {
  const values = [
    ...Object.values(PRISM_LANGUAGES),
    ...Object.values(PRISM_LANGUAGES_BY_FILENAME),
  ];

  it('names only grammars the highlighter can load, spelled as they register', () => {
    const unloadable = values.filter(
      (value) =>
        !supportedLanguages.includes(value) &&
        value !== 'go-module' &&
        value !== 'visual-basic'
    );

    expect(supportedLanguages).toContain('python');
    expect(unloadable).toEqual([]);
    expect(values.filter((value) => /[A-Z]/.test(value))).toEqual([]);
  });

  it('spells map keys the way lookups normalise paths', () => {
    for (const key of [
      ...Object.keys(PRISM_LANGUAGES),
      ...Object.keys(PRISM_LANGUAGES_BY_FILENAME),
    ]) {
      expect(key).toBe(key.toLowerCase());
    }
    for (const key of Object.keys(PRISM_LANGUAGES)) {
      expect(key).not.toContain('.');
    }
  });
});
