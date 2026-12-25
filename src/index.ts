/** The way into the module. An app that uses the editor imports from here and from nowhere deeper. */

export { SchemaEditor, type SchemaEditorChange, type SchemaEditorProps } from './components/SchemaEditor';
export { listDialects, type DialectId } from './domain/dialects';
export type { DiagramLayout } from './domain/diagram/types';
export type { SchemaDocument } from './hooks/useSchemaDocument';
