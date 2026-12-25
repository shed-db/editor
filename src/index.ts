/** The way into the module. An app imports the editor from here, what a script says from `schema.ts`, and nothing from deeper. */

export { SchemaEditor, type SchemaEditorChange, type SchemaEditorProps } from './components/SchemaEditor';
export { listDialects, type DialectId } from './domain/dialects';
export type { DiagramLayout } from './domain/diagram/types';
export type { SavedMigration } from './hooks/useMigrationDraft';
export type { SchemaDocument } from './hooks/useSchemaDocument';
