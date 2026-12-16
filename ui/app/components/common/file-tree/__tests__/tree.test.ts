import { describe, expect, it } from 'vitest';

import { buildResourceFile } from '~/test/factories';

import {
  buildFileTree,
  directoryPaths,
  type FileTreeDirectory,
  type FileTreeNode,
} from '../tree';

const file = (path: string, sizeBytes = 1024) =>
  buildResourceFile({
    path,
    name: path.split('/').at(-1) ?? path,
    size_bytes: sizeBytes,
  });

const childrenOf = (node: FileTreeNode) => (node as FileTreeDirectory).children;

const folder = (path: string) =>
  buildResourceFile({
    path,
    name: path.split('/').at(-1) ?? path,
    is_dir: true,
    size_bytes: 4096,
  });

describe('buildFileTree', () => {
  it('returns no nodes for an empty listing', () => {
    expect(buildFileTree([])).toEqual([]);
  });

  it('turns a root-level file into a leaf holding the listing item', () => {
    const item = file('README.md');
    const nodes = buildFileTree([item]);
    expect(nodes).toEqual([
      { kind: 'file', name: 'README.md', path: 'README.md', file: item },
    ]);
    expect((nodes[0] as { file: unknown }).file).toBe(item);
  });

  it("infers nested directories from a file's path", () => {
    const item = file('src/model/core.py', 300);
    expect(buildFileTree([item])).toEqual([
      {
        kind: 'dir',
        name: 'src',
        path: 'src',
        fileCount: 1,
        sizeBytes: 300,
        children: [
          {
            kind: 'dir',
            name: 'model',
            path: 'src/model',
            fileCount: 1,
            sizeBytes: 300,
            children: [
              {
                kind: 'file',
                name: 'core.py',
                path: 'src/model/core.py',
                file: item,
              },
            ],
          },
        ],
      },
    ]);
  });

  it('groups files that share a directory under one node', () => {
    const nodes = buildFileTree([file('data/a.csv'), file('data/b.csv')]);
    expect(nodes).toHaveLength(1);
    const [data] = nodes;
    expect(data.path).toBe('data');
    expect(childrenOf(data).map((c) => c.path)).toEqual([
      'data/a.csv',
      'data/b.csv',
    ]);
  });

  it('lists directories before files at every level', () => {
    const nodes = buildFileTree([
      file('a.txt'),
      file('z/b.txt'),
      file('z/m/c.txt'),
    ]);
    expect(nodes.map((n) => n.path)).toEqual(['z', 'a.txt']);
    const z = nodes[0];
    expect(childrenOf(z).map((c) => c.path)).toEqual(['z/m', 'z/b.txt']);
  });

  it('sorts names in natural numeric order', () => {
    const nodes = buildFileTree([
      file('run10.txt'),
      file('run2.txt'),
      file('run1.txt'),
      file('out10/x.txt'),
      file('out2/x.txt'),
    ]);
    expect(nodes.map((n) => n.name)).toEqual([
      'out2',
      'out10',
      'run1.txt',
      'run2.txt',
      'run10.txt',
    ]);
  });

  it('sorts names alphabetically regardless of case', () => {
    const nodes = buildFileTree([file('Beta.txt'), file('alpha.txt')]);
    expect(nodes.map((n) => n.name)).toEqual(['alpha.txt', 'Beta.txt']);
  });

  it("totals file count and size over a directory's whole subtree", () => {
    const nodes = buildFileTree([
      file('d/a.txt', 100),
      file('d/sub/b.txt', 250),
      file('d/sub/c.txt', 50),
    ]);
    const d = nodes[0];
    expect(d).toMatchObject({ path: 'd', fileCount: 3, sizeBytes: 400 });
    const sub = childrenOf(d).find((c) => c.path === 'd/sub');
    expect(sub).toMatchObject({ fileCount: 2, sizeBytes: 300 });
  });

  it('turns an is_dir entry into an empty directory, not a file', () => {
    expect(buildFileTree([folder('empty')])).toEqual([
      {
        kind: 'dir',
        name: 'empty',
        path: 'empty',
        children: [],
        fileCount: 0,
        sizeBytes: 0,
      },
    ]);
  });

  it('merges an is_dir entry with the directory its files already created', () => {
    const nodes = buildFileTree([file('data/a.csv', 100), folder('data')]);
    expect(nodes).toHaveLength(1);
    const data = nodes[0];
    expect(data).toMatchObject({
      path: 'data',
      fileCount: 1,
      sizeBytes: 100,
    });
    expect(childrenOf(data).map((c) => c.path)).toEqual(['data/a.csv']);
  });

  it('skips entries whose path has no segments', () => {
    expect(buildFileTree([file(''), file('/')])).toEqual([]);
  });

  it("ignores stray slashes when inferring folders but keeps the file's own path", () => {
    const item = file('/data//x.csv');
    expect(buildFileTree([item])).toEqual([
      {
        kind: 'dir',
        name: 'data',
        path: 'data',
        fileCount: 1,
        sizeBytes: 1024,
        children: [
          { kind: 'file', name: 'x.csv', path: '/data//x.csv', file: item },
        ],
      },
    ]);
  });
});

describe('directoryPaths', () => {
  it('lists every directory, nested and empty ones included, and no files', () => {
    const nodes = buildFileTree([
      file('b/x.txt'),
      file('a/c/y.txt'),
      file('a/z.txt'),
      file('top.txt'),
      folder('empty'),
    ]);
    const result = directoryPaths(nodes);
    expect(new Set(result)).toEqual(new Set(['a', 'a/c', 'b', 'empty']));
    expect(result).toHaveLength(4);
  });
});
