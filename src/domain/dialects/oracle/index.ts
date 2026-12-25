import type { Dialect } from '../dialect';
import { endStatement } from './endStatement';
import { grammar } from './grammar';
import { lexicalRules } from './lexicalRules';
import { migrationWriter } from './migrationWriter';
import { naming } from './naming';

export const oracle: Dialect = {
    id: 'oracle',
    label: 'Oracle',
    lexicalRules,
    naming,
    endStatement,
    grammar,
    migrationWriter,
    needsRebuild: () => false,
    newIdColumn: 'id NUMBER(19) GENERATED ALWAYS AS IDENTITY PRIMARY KEY',
};
