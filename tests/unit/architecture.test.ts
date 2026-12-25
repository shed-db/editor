import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** The rules of the README about what may import what, so that a slip shows up as a failing test. */

const SOURCE = path.resolve(import.meta.dirname, '../../src');
const LAYERS = ['utils', 'domain', 'hooks', 'components'];

const files = readdirSync(SOURCE, { recursive: true, encoding: 'utf8' })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => ({ file, layer: file.split('/')[0], imports: importsOf(file) }));

function importsOf(file: string): string[] {
    const text = readFileSync(path.join(SOURCE, file), 'utf8');
    return [...text.matchAll(/(?:from|import)\s+'([^']+)'/g)].map(([, target]) =>
        target.startsWith('.') ? path.posix.normalize(path.posix.join(path.posix.dirname(file), target)) : target
    );
}

describe('architecture', () => {
    it('lets a layer import itself and the layers below it, never the ones above', () => {
        const wrong = files.flatMap(({ file, layer, imports }) =>
            imports
                .filter((target) => LAYERS.includes(layer) && LAYERS.indexOf(target.split('/')[0]) > LAYERS.indexOf(layer))
                .map((target) => `${file} imports ${target}`)
        );
        expect(wrong).toEqual([]);
    });

    it('keeps the domain free of React and of every other package', () => {
        const wrong = files.filter(({ layer }) => layer === 'domain' || layer === 'utils').flatMap(({ file, imports }) => imports.filter((target) => !/^(domain|utils)\//.test(target)).map((target) => `${file} imports ${target}`));
        expect(wrong).toEqual([]);
    });

    it('keeps what is true of one database in the folder of that database', () => {
        const wrong = files
            .filter(({ file }) => !file.startsWith('domain/dialects/'))
            .flatMap(({ file, imports }) => imports.filter((target) => /dialects\/(postgresql|mysql|sqlite|mssql|oracle)/.test(target)).map((target) => `${file} imports ${target}`));
        expect(wrong).toEqual([]);
    });
});
