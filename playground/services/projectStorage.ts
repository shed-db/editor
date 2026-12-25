import type { DialectId, SchemaDocument } from '../../src';
import { MYSQL_SHOP, POSTGRESQL_SHOP } from '../sampleSchemas';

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

const SAMPLES: Record<DialectId, string> = { postgresql: POSTGRESQL_SHOP, mysql: MYSQL_SHOP };

const storageKey = (dialect: DialectId) => `shed-editor-playground:${dialect}`;

export function createSampleProject(dialect: DialectId): Project {
    return { document: { schemaSql: SAMPLES[dialect], layout: {} }, baselineSql: SAMPLES[dialect], migrations: [] };
}

export function loadProject(dialect: DialectId): Project {
    const stored = localStorage.getItem(storageKey(dialect));
    return stored ? (JSON.parse(stored) as Project) : createSampleProject(dialect);
}

export function saveProject(dialect: DialectId, project: Project): void {
    localStorage.setItem(storageKey(dialect), JSON.stringify(project));
}
