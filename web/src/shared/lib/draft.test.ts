// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { clearDrafts, hasUnsaved, useDraft } from './draft';

afterEach(() => localStorage.clear());

describe('useDraft: несохранённый ввод не теряется', () => {
  it('правка лежит на устройстве и восстанавливается после перезагрузки', () => {
    const first = renderHook(() => useDraft('u:d:text', 'сервер'));
    act(() => first.result.current.set('менің мәтінім'));
    expect(first.result.current.dirty).toBe(true);
    expect(hasUnsaved()).toBe(true);
    first.unmount();
    expect(hasUnsaved()).toBe(false);

    const again = renderHook(() => useDraft('u:d:text', 'сервер'));
    expect(again.result.current.value).toBe('менің мәтінім');
    expect(again.result.current.restored).toBe(true);
  });

  it('после сохранения черновик удаляется', () => {
    const { result, rerender } = renderHook(({ server }) => useDraft('u:d:text', server), { initialProps: { server: 'a' } });
    act(() => result.current.set('b'));
    rerender({ server: 'b' });
    expect(result.current.dirty).toBe(false);
    expect(localStorage.length).toBe(0);
  });

  it('новые данные с сервера: без правок — подхватываются, с правками — ввод остаётся', () => {
    const { result, rerender } = renderHook(({ server }) => useDraft('u:d:brief', server), { initialProps: { server: { a: '1' } } });
    rerender({ server: { a: '2' } });
    expect(result.current.value).toEqual({ a: '2' });
    act(() => result.current.set({ a: 'мен' }));
    rerender({ server: { a: '3' } });
    expect(result.current.value).toEqual({ a: 'мен' });
  });

  it('если на сервере с тех пор поменялось — старый черновик не подставляется; выход стирает черновики', () => {
    const first = renderHook(() => useDraft('u:d:text', 'v1'));
    act(() => first.result.current.set('ескі'));
    first.unmount();
    expect(renderHook(() => useDraft('u:d:text', 'v2')).result.current.value).toBe('v2');

    const other = renderHook(() => useDraft('u:d:x', 'a'));
    act(() => other.result.current.set('b'));
    clearDrafts();
    expect(localStorage.length).toBe(0);
  });
});
