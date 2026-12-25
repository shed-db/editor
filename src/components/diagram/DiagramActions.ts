import { createContext, useContext } from 'react';
import type { TextRange } from '../../domain/schema/types';

/** What can be done from inside a table on the diagram. React Flow draws the tables, so this reaches them by context. */
export interface DiagramActions {
    /** Shows a part of the diagram in the SQL. */
    reveal(range: TextRange): void;
    /** False when the definition is not a name and a type. */
    addColumn(tableId: string, definition: string): boolean;
}

export const DiagramActionsContext = createContext<DiagramActions | null>(null);

export function useDiagramActions(): DiagramActions {
    const actions = useContext(DiagramActionsContext);
    if (!actions) throw new Error('A table can only be drawn inside the diagram panel.');
    return actions;
}
