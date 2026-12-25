import type { Dialect } from '../dialect';
import { catalog } from './catalog';
import { endStatement } from './endStatement';
import { grammar } from './grammar';
import { lexicalRules } from './lexicalRules';
import { migrationWriter } from './migrationWriter';
import { naming } from './naming';
import { needsRebuild } from './needsRebuild';
import { vocabulary } from './vocabulary';

export const mssql: Dialect = {
    id: 'mssql',
    label: 'SQL Server',
    lexicalRules,
    naming,
    endStatement,
    grammar,
    migrationWriter,
    needsRebuild,
    newIdColumn: 'id bigint IDENTITY(1,1) PRIMARY KEY',
    vocabulary,
    catalog,
};
