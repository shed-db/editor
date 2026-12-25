import type { DialectId, SchemaDocument } from '../../src';
import { EMPTY_LAYOUT } from '../../src/schema';
import { MSSQL_SHOP, MYSQL_SHOP, ORACLE_SHOP, POSTGRESQL_SHOP, SQLITE_SHOP } from '../sampleSchemas';

/** One schema per database, kept in this browser. In the real app this is the repository on the server or in the local store. */
export interface Project {
    document: SchemaDocument;
    /** The schema as it was at the last saved migration. */
    baselineSql: string;
    migrations: SavedMigration[];
}

export interface SavedMigration {
    upSql: string;
    downSql: string;
}

const SAMPLES: Record<DialectId, string> = {
    postgresql: POSTGRESQL_SHOP,
    mysql: MYSQL_SHOP,
    sqlite: SQLITE_SHOP,
    mssql: MSSQL_SHOP,
    oracle: ORACLE_SHOP,
};

const storageKey = (dialect: DialectId) => `shed-editor/project/${dialect}`;

export function createSampleProject(dialect: DialectId): Project {
    return { document: { schemaSql: SAMPLES[dialect], layout: EMPTY_LAYOUT }, baselineSql: SAMPLES[dialect], migrations: [] };
}

export function loadProject(dialect: DialectId): Project {
    const stored = localStorage.getItem(storageKey(dialect));
    return stored ? (JSON.parse(stored) as Project) : createSampleProject(dialect);
}

export function saveProject(dialect: DialectId, project: Project): void {
    localStorage.setItem(storageKey(dialect), JSON.stringify(project));
}
