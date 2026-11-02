import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FILTER_CODES, ROLES } from '@shared/document';
import kk from './kk.json';

// Все ключи словаря в виде "a.b.c"
function keys(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, child]) => keys(child, prefix ? `${prefix}.${key}` : key));
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !name.endsWith('.test.ts') ? [path] : [];
  });
}

const all = new Set(keys(kk));

describe('словарь kk', () => {
  it('пустых текстов нет', () => {
    const flat = keys(kk).map((key) => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], kk));
    expect(flat.every((text) => typeof text === 'string' && text.trim().length > 0)).toBe(true);
  });

  it('каждый статичный ключ t("…") из кода есть в словаре', () => {
    const missing: string[] = [];
    for (const file of sources(join(__dirname, '..'))) {
      for (const m of readFileSync(file, 'utf8').matchAll(/\bt\(\s*'([a-zA-Z0-9_.]+)'/g)) {
        if (!all.has(m[1]!)) missing.push(`${m[1]} (${file})`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('есть подписи ролей, фильтров и ошибок функций', () => {
    for (const r of ROLES) expect(all.has(`roles.${r}`)).toBe(true);
    for (const f of FILTER_CODES) expect(all.has(`filters.${f}.name`)).toBe(true);
    const fn = readFileSync(join(__dirname, '../../../functions/src/index.ts'), 'utf8');
    const codes = [...fn.matchAll(/HttpsError\('[a-z-]+', '([a-zA-Z]+)'/g)].map((m) => m[1]!);
    const shared = readFileSync(join(__dirname, '../../../shared/document.ts'), 'utf8');
    const transitions = [...(shared.match(/export type TransitionError =([^;]+);/)?.[1] ?? '').matchAll(/'([a-zA-Z]+)'/g)].map((m) => m[1]!);
    const missing = [...codes, ...transitions].filter((c) => !all.has(`errors.${c}`));
    expect(missing).toEqual([]);
  });
});
