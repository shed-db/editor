import { createContext, useContext } from 'react';
import type { LayoutEdit } from '../../domain/diagram/layoutEdits';
import type { TextRange } from '../../domain/schema/types';

/** What can be done from inside a table, a group or a note. React Flow draws those, so this reaches them by context. */
export interface DiagramActions {
    /** Shows a part of the diagram in the SQL. */
    reveal(range: TextRange): void;
    /** False when the definition is not a name and a type. */
    addColumn(tableId: string, definition: string): boolean;
    changeLayout(edit: LayoutEdit): void;
}

export const DiagramActionsContext = createContext<DiagramActions | null>(null);

/** Null on a diagram that is only there to be looked at. */
export const useDiagramActions = (): DiagramActions | null => useContext(DiagramActionsContext);
