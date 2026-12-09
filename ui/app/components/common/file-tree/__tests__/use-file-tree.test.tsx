import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ResourceFileItem } from '~/api';
import { buildResourceFile } from '~/test/factories';

import { useFileTree } from '../use-file-tree';

const FILES = [
  buildResourceFile({ path: 'README.md', name: 'README.md' }),
  buildResourceFile({ path: 'data/input.csv', name: 'input.csv' }),
  buildResourceFile({ path: 'data/raw/2024.csv', name: '2024.csv' }),
  buildResourceFile({ path: 'src/model.py', name: 'model.py' }),
];

const FILES_ONLY = [
  buildResourceFile({ path: 'README.md', name: 'README.md' }),
  buildResourceFile({ path: 'LICENSE', name: 'LICENSE' }),
];

const ALL_DIRECTORIES = new Set(['data', 'data/raw', 'src']);

describe('useFileTree', () => {
  it('has an empty tree before the listing arrives', () => {
    const { result } = renderHook(({ files }) => useFileTree(files), {
      initialProps: { files: undefined as ResourceFileItem[] | undefined },
    });
    expect(result.current.nodes).toEqual([]);
    expect(result.current.expanded).toEqual(new Set());
    expect(result.current.hasDirectories).toBe(false);
    expect(result.current.allExpanded).toBe(false);
  });

  it('builds the tree from the listing', () => {
    const { result } = renderHook(() => useFileTree(FILES));
    expect(result.current.nodes.map((node) => node.path)).toEqual([
      'data',
      'src',
      'README.md',
    ]);
  });

  it('starts with every folder closed by default', () => {
    const { result } = renderHook(() => useFileTree(FILES));
    expect(result.current.expanded).toEqual(new Set());
    expect(result.current.hasDirectories).toBe(true);
    expect(result.current.allExpanded).toBe(false);
  });

  it("with initialExpansion 'all' opens every folder, nested ones included", () => {
    const { result } = renderHook(() =>
      useFileTree(FILES, { initialExpansion: 'all' })
    );
    expect(result.current.expanded).toEqual(ALL_DIRECTORIES);
    expect(result.current.allExpanded).toBe(true);
  });

  it("applies initialExpansion 'all' to a listing that arrives after the first render", () => {
    const { result, rerender } = renderHook(
      ({ files }) => useFileTree(files, { initialExpansion: 'all' }),
      { initialProps: { files: undefined as ResourceFileItem[] | undefined } }
    );
    rerender({ files: FILES });
    expect(result.current.expanded).toEqual(ALL_DIRECTORIES);
    expect(result.current.allExpanded).toBe(true);
  });

  it('toggle opens a closed folder', () => {
    const { result } = renderHook(() => useFileTree(FILES));
    act(() => result.current.toggle('data'));
    expect(result.current.expanded).toEqual(new Set(['data']));
    expect(result.current.allExpanded).toBe(false);
  });

  it('toggle closes an open folder', () => {
    const { result } = renderHook(() =>
      useFileTree(FILES, { initialExpansion: 'all' })
    );
    act(() => result.current.toggle('src'));
    expect(result.current.expanded).toEqual(new Set(['data', 'data/raw']));
    expect(result.current.allExpanded).toBe(false);
  });

  it("keeps the reader's folder choices when the listing is refetched", () => {
    const { result, rerender } = renderHook(
      ({ files }) => useFileTree(files, { initialExpansion: 'all' }),
      { initialProps: { files: FILES as ResourceFileItem[] | undefined } }
    );
    act(() => result.current.toggle('src'));
    rerender({ files: [...FILES] });
    expect(result.current.expanded).toEqual(new Set(['data', 'data/raw']));
  });

  it('setAllExpanded(true) opens every folder', () => {
    const { result } = renderHook(() => useFileTree(FILES));
    act(() => result.current.setAllExpanded(true));
    expect(result.current.expanded).toEqual(ALL_DIRECTORIES);
    expect(result.current.allExpanded).toBe(true);
  });

  it('setAllExpanded(false) closes every folder', () => {
    const { result } = renderHook(() =>
      useFileTree(FILES, { initialExpansion: 'all' })
    );
    act(() => result.current.setAllExpanded(false));
    expect(result.current.expanded).toEqual(new Set());
    expect(result.current.allExpanded).toBe(false);
  });

  it('reports allExpanded once the reader has opened every folder by hand', () => {
    const { result } = renderHook(() => useFileTree(FILES));
    act(() => result.current.toggle('data'));
    act(() => result.current.toggle('data/raw'));
    act(() => result.current.toggle('src'));
    expect(result.current.allExpanded).toBe(true);
  });

  it('reports no directories and not all-expanded for a flat listing', () => {
    const { result } = renderHook(() =>
      useFileTree(FILES_ONLY, { initialExpansion: 'all' })
    );
    expect(result.current.hasDirectories).toBe(false);
    expect(result.current.allExpanded).toBe(false);
  });

  it('keeps the same nodes across re-renders while the listing is unchanged or absent', () => {
    const { result, rerender } = renderHook(({ files }) => useFileTree(files), {
      initialProps: { files: undefined as ResourceFileItem[] | undefined },
    });
    const absent = result.current.nodes;
    rerender({ files: undefined });
    expect(result.current.nodes).toBe(absent);
    rerender({ files: FILES });
    const loaded = result.current.nodes;
    rerender({ files: FILES });
    expect(result.current.nodes).toBe(loaded);
  });
});
