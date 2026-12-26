/** The way into the module. An app imports the editor from here, what a script says from `schema.ts`, and nothing from deeper. */

export { RenameQuestions } from './components/migration/RenameQuestions';
export { SchemaDiagram, type SchemaDiagramProps } from './components/SchemaDiagram';
export { SchemaEditor, type SchemaEditorChange, type SchemaEditorHandle, type SchemaEditorProps } from './components/SchemaEditor';
export { SqlScriptEditor, type SqlScriptEditorHandle, type SqlScriptEditorProps } from './components/SqlScriptEditor';
export { SqlText, type SqlTextProps } from './components/SqlText';
export { listDialects, type DialectId } from './domain/dialects';
export type { SavedMigration } from './hooks/useMigrationDraft';
export type { SchemaDocument } from './hooks/useSchemaDocument';
