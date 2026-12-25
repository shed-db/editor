import { ChevronDown, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import type { SchemaObject, TextRange } from '../../domain/schema/types';

interface OtherObjectsProps {
    objects: readonly SchemaObject[];
    onReveal(range: TextRange): void;
}

/** What the schema has besides tables. It is not drawn, but it is there: each one leads to its place in the SQL. */
export function OtherObjects({ objects, onReveal }: OtherObjectsProps) {
    const [isOpen, setIsOpen] = useState(false);
    if (objects.length === 0) return null;
    const Chevron = isOpen ? ChevronDown : ChevronRight;
    return (
        <div className="max-w-72 rounded-md border border-border bg-card text-xs shadow-sm">
            <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)} className="flex h-7 w-full items-center gap-1 px-2 text-muted-foreground hover:text-foreground">
                <Chevron className="size-3.5" /> {objects.length} not drawn
            </button>
            {isOpen && (
                <ul className="max-h-64 overflow-auto border-t border-border py-1">
                    {objects.map((object) => (
                        <li key={`${object.key} ${object.range.start}`}>
                            <button type="button" onClick={() => onReveal(object.range)} className="flex w-full items-baseline gap-2 px-2.5 py-1 text-left hover:bg-muted">
                                <span className="shrink-0 text-[10px] text-muted-foreground">{object.kind}</span>
                                <span className="min-w-0 truncate font-mono text-[11px] text-foreground">{object.label}</span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
