import type { Dialect } from '../../src/domain/dialects';

/** Something the editor offers while the user types, in a script that could be real. */
export interface Offer {
    name: string;
    script: string;
}

/** What stands where the user goes on writing. */
const REST: Record<string, string> = {
    DEFAULT: 'DEFAULT 1',
    REFERENCES: 'REFERENCES p (a)',
    COMMENT: "COMMENT 'x'",
    AUTO_INCREMENT: 'AUTO_INCREMENT UNIQUE',
    CONSTRAINT: 'CONSTRAINT x UNIQUE (a)',
    INDEX: 'INDEX x (a)',
    'FOREIGN KEY ()': 'FOREIGN KEY (a) REFERENCES p (a)',
};

const finish = (sql: string, column: string) => REST[sql] ?? sql.replace('CHECK ()', `CHECK (${column} > 0)`).replace('AS ()', 'AS (a + 1)').replace('()', '(a)');

const scriptWith = (item: string) => `CREATE TABLE p (a INTEGER PRIMARY KEY);\nCREATE TABLE t (a INTEGER NOT NULL, ${item});`;

export function listOffers({ vocabulary }: Dialect): Offer[] {
    const { commonTypes, otherTypes, columnClauses, tableItems, referenceActions } = vocabulary;
    return [
        ...[...commonTypes, ...otherTypes].map(({ sql }) => ({ name: `the type ${sql}`, script: scriptWith(`b ${sql}`) })),
        ...columnClauses.map(({ sql }) => ({ name: `${sql} on a column`, script: scriptWith(`b INTEGER ${finish(sql, 'b')}`) })),
        ...tableItems.map(({ sql }) => ({ name: `${sql} in a table`, script: scriptWith(finish(sql, 'a')) })),
        ...referenceActions.map(({ sql }) => ({ name: sql, script: scriptWith(`b INTEGER, FOREIGN KEY (b) REFERENCES p (a) ${sql}`) })),
    ];
}
