import { useImperativeHandle, useMemo, useRef, type Ref } from 'react';
import { getDialect, type DialectId } from '../domain/dialects';
import { addInsert } from '../domain/editing/insertTemplate';
import type { Table } from '../domain/schema/types';
import { createTextReader } from './sql/schemaReading';
import { SqlTextEditor, type SqlTextEditorHandle } from './sql/SqlTextEditor';
import { suggestionList } from './sql/suggestionList';

export interface SqlScriptEditorHandle {
    /** Adds an INSERT for the table at the end of the script, for the user to fill in. */
    addInsert(table: Table): void;
}

export interface SqlScriptEditorProps {
    ref?: Ref<SqlScriptEditorHandle>;
    /** What the script is, for who cannot see it. */
    label: string;
    dialect: DialectId;
    /** The tables the script can use, to suggest them and their columns. */
    tables: readonly Table[];
    value: string;
    onChange(value: string): void;
}

/** A script that is not a schema, such as the rows to start a database with: the text only, without a diagram or a migration. */
export function SqlScriptEditor({ ref, label, dialect, tables, value, onChange }: SqlScriptEditorProps) {
    const editor = useRef<SqlTextEditorHandle>(null);
    const latestTables = useRef(tables);
    latestTables.current = tables;
    const helpers = useMemo(() => suggestionList(getDialect(dialect), createTextReader(getDialect(dialect)), () => ({ tables: [...latestTables.current], objects: [] })), [dialect]);
    useImperativeHandle(ref, () => ({ addInsert: (table) => editor.current!.apply(addInsert(value, table, getDialect(dialect))) }), [value, dialect]);
    return (
        <div className="shed-editor h-full min-h-0 bg-background text-foreground">
            <SqlTextEditor ref={editor} label={label} dialectId={dialect} value={value} onChange={onChange} helpers={helpers} />
        </div>
    );
}
