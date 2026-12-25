import { useImperativeHandle, useRef, type Ref } from 'react';
import { getDialect, type DialectId } from '../domain/dialects';
import { addInsert } from '../domain/editing/insertTemplate';
import type { Table } from '../domain/schema/types';
import { SqlTextEditor, type SqlTextEditorHandle } from './sql/SqlTextEditor';

export interface SqlScriptEditorHandle {
    /** Adds an INSERT for the table at the end of the script, for the user to fill in. */
    addInsert(table: Table): void;
}

export interface SqlScriptEditorProps {
    ref?: Ref<SqlScriptEditorHandle>;
    /** What the script is, for who cannot see it. */
    label: string;
    dialect: DialectId;
    value: string;
    onChange(value: string): void;
}

/** A script that is not a schema, such as the rows to start a database with: the text only, without a diagram or a migration. */
export function SqlScriptEditor({ ref, label, dialect, value, onChange }: SqlScriptEditorProps) {
    const editor = useRef<SqlTextEditorHandle>(null);
    useImperativeHandle(ref, () => ({ addInsert: (table) => editor.current!.apply(addInsert(value, table, getDialect(dialect))) }), [value, dialect]);
    return (
        <div className="shed-editor h-full min-h-0 bg-background text-foreground">
            <SqlTextEditor ref={editor} label={label} dialectId={dialect} value={value} onChange={onChange} />
        </div>
    );
}
