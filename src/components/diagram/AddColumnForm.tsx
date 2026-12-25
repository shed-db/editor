import { Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { TABLE_FOOTER_HEIGHT } from '../../domain/diagram/tableSize';
import type { DiagramActions } from './DiagramActions';

/** The last row of a table: a button that turns into a line to write a column on, the way it is written in SQL. */
export function AddColumnForm({ tableId, addColumn }: { tableId: string } & Pick<DiagramActions, 'addColumn'>) {
    const [definition, setDefinition] = useState<string>();
    const [isRefused, setIsRefused] = useState(false);

    const submit = (event: FormEvent) => {
        event.preventDefault();
        const isAdded = addColumn(tableId, definition ?? '');
        setIsRefused(!isAdded);
        if (isAdded) setDefinition(undefined);
    };

    if (definition === undefined) {
        return (
            <button
                type="button"
                onClick={() => setDefinition('')}
                style={{ height: TABLE_FOOTER_HEIGHT }}
                className="nodrag flex w-full items-center gap-1.5 px-3 text-[11px] text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover/table:opacity-100"
            >
                <Plus className="size-3.5" /> Add column
            </button>
        );
    }
    return (
        <form onSubmit={submit} style={{ height: TABLE_FOOTER_HEIGHT }} className="nodrag flex items-center px-2">
            <input
                autoFocus
                value={definition}
                onChange={(event) => setDefinition(event.target.value)}
                onBlur={() => definition.trim() === '' && setDefinition(undefined)}
                onKeyDown={(event) => event.key === 'Escape' && setDefinition(undefined)}
                placeholder="name type"
                aria-label="New column: a name and a type"
                aria-invalid={isRefused}
                title={isRefused ? 'Write a name and a type, for example: age int' : undefined}
                className="h-5.5 w-full rounded border border-border bg-background px-1.5 font-mono text-[11px] text-foreground outline-none focus:border-primary aria-invalid:border-destructive"
            />
        </form>
    );
}
