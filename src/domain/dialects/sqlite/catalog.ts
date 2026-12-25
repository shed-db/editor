import type { DatabaseCatalog } from '../dialect';

const OBJECT_KINDS = new Set(['view', 'trigger']);

/** SQLite keeps every statement as it was written, so reading a schema back is handing them over. */
export const catalog: DatabaseCatalog = {
    readScript: async (query) => {
        const rows = await query("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite~_%' ESCAPE '~' ORDER BY CASE type WHEN 'table' THEN 1 WHEN 'index' THEN 2 ELSE 3 END, rowid");
        return rows.map(([sql]) => `${String(sql)};\n`).join('\n');
    },
    readsObject: ({ kind }) => OBJECT_KINDS.has(kind),
    plainExpression: (words) => words,
    isImpliedIndex: () => false,
    writesAllOptions: false,
    hasTransactionalDdl: true,
    rowRules: {
        lengthOf: (column) => `length(${column})`,
        // SQLite keeps a value that is not of the type of its column as it is.
        doesNotConvert: () => undefined,
        uniqueCountsNulls: false,
        fillsRequiredColumns: false,
    },
};
