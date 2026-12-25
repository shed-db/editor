import type { Rename } from './renames';

/**
 * The renames of a row of migrations, the oldest first, as if each had been made at once: when `a` became `b` and `b` became `c`,
 * a database that still has `a` and one that has `b` both have to end up with `c`.
 */
export function combineRenames(history: readonly (readonly Rename[])[]): Rename[] {
    let combined: Rename[] = [];
    for (const rename of history.flatMap((renames) => renames.toSorted((a, b) => (a.kind === b.kind ? 0 : a.kind === 'table' ? -1 : 1)))) {
        const isTable = rename.kind === 'table';
        combined = combined.map((earlier) => {
            const isSameThing = earlier.kind === rename.kind && earlier.to === rename.from && (isTable || earlier.table === rename.table);
            const table = isTable && earlier.table === rename.from ? rename.to : earlier.table;
            return { ...earlier, table, to: isSameThing ? rename.to : earlier.to };
        });
        combined.push(rename);
    }
    // Back to the name it had is no rename.
    return combined.filter(({ from, to }) => from !== to);
}
