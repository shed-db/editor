import type { Vocabulary } from '../dialect';

export const vocabulary: Vocabulary = {
    commonTypes: [
        { sql: 'INTEGER', meaning: 'whole number' },
        { sql: 'TEXT', meaning: 'text of any length' },
        { sql: 'REAL', meaning: 'decimals' },
        { sql: 'NUMERIC', meaning: 'number, kept as exactly as it can be' },
        { sql: 'BLOB', meaning: 'binary data' },
    ],
    otherTypes: [
        { sql: 'BOOLEAN', meaning: 'kept as 0 or 1' },
        { sql: 'DATE', meaning: 'kept as it is written' },
        { sql: 'DATETIME', meaning: 'kept as it is written' },
    ],
    columnClauses: [
        { sql: 'NOT NULL', meaning: 'must have a value' },
        { sql: 'PRIMARY KEY', meaning: 'identifies the row' },
        { sql: 'PRIMARY KEY AUTOINCREMENT', meaning: 'counts, and never gives a number twice' },
        { sql: 'UNIQUE', meaning: 'no two rows have the same' },
        { sql: 'DEFAULT', meaning: 'the value when none is given' },
        { sql: 'REFERENCES', meaning: 'points at a row of a table' },
        { sql: 'CHECK ()', meaning: 'a rule for the value' },
        { sql: 'COLLATE NOCASE', meaning: 'compares without upper and lower case' },
        { sql: 'GENERATED ALWAYS AS () STORED', meaning: 'worked out from other columns' },
    ],
    tableItems: [
        { sql: 'PRIMARY KEY ()', meaning: 'identifies the row' },
        { sql: 'FOREIGN KEY ()', meaning: 'points at a row of a table' },
        { sql: 'UNIQUE ()', meaning: 'no two rows have the same' },
        { sql: 'CHECK ()', meaning: 'a rule for the row' },
        { sql: 'CONSTRAINT', meaning: 'gives a key or a check a name' },
    ],
    referenceActions: [
        { sql: 'ON DELETE CASCADE', meaning: 'deletes these rows too' },
        { sql: 'ON DELETE SET NULL', meaning: 'empties the column' },
        { sql: 'ON DELETE RESTRICT', meaning: 'refuses while there are rows' },
    ],
};
