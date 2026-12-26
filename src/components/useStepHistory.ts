import { useCallback, useMemo, useRef, useState, type RefObject } from 'react';
import type { RenameAnswer } from '../domain/comparison/renames';
import type { LayoutEdit } from '../domain/diagram/layoutEdits';
import type { DiagramLayout } from '../domain/diagram/types';
import type { Direction, EditedScript, MigrationDraftState, RenamesSaid } from '../hooks/useMigrationDraft';
import type { SchemaDocumentState } from '../hooks/useSchemaDocument';
import { isSame } from '../utils/isSame';
import type { SqlTextEditorHandle } from './sql/SqlTextEditor';
import { stepHistory, type HistoryPart, type StepsLeft } from './sql/stepHistory';

/**
 * One history for all the user does in the schema editor: the SQL, the diagram, and what they say about the migration. The text editor of the
 * schema keeps it. What is typed in a script of the migration has the history of its own text editor. `showMigration` brings a script on
 * screen when something about it goes back.
 */
export function useStepHistory(document: SchemaDocumentState, migration: MigrationDraftState, editor: RefObject<SqlTextEditorHandle | null>, showMigration: (direction?: Direction) => void) {
    const latest = useRef({ document, migration });
    latest.current = { document, migration };
    const [stepsLeft, setStepsLeft] = useState<StepsLeft>({ canUndo: false, canRedo: false });

    const parts = useMemo(() => {
        const scriptPart = (direction: Direction): HistoryPart<EditedScript | undefined> => ({
            get: () => latest.current.migration.edited[direction],
            set: (edited) => {
                latest.current.migration.setEdited(direction, edited);
                showMigration(direction);
            },
        });
        return {
            layout: { get: () => latest.current.document.layout, set: (layout, sql) => latest.current.document.restore(layout, sql) } satisfies HistoryPart<DiagramLayout>,
            renames: {
                get: () => latest.current.migration.said,
                set: (said) => {
                    latest.current.migration.setSaid(said);
                    showMigration();
                },
            } satisfies HistoryPart<RenamesSaid>,
            scripts: { up: scriptPart('up'), down: scriptPart('down') },
        };
    }, [showMigration]);
    const extension = useMemo(() => stepHistory([parts.layout], setStepsLeft), [parts]);

    const changeLayout = useCallback(
        (edit: LayoutEdit) => {
            const { layout, changeLayout: change } = latest.current.document;
            if (isSame(edit(layout), layout)) return;
            editor.current!.noteStep(parts.layout);
            change(edit);
        },
        [editor, parts]
    );
    const answer = (questionId: string, given: RenameAnswer) => {
        editor.current!.noteStep(parts.renames);
        migration.answer(questionId, given);
    };
    const changeScript = (direction: Direction, change: (direction: Direction) => void) => {
        editor.current!.noteStep(parts.scripts[direction]);
        change(direction);
    };

    return {
        extension,
        stepsLeft,
        changeLayout,
        /** Goes along with SQL that comes with its own renames, so both are one step. */
        renamesPart: parts.renames,
        migration: {
            ...migration,
            answer,
            useDraft: (direction: Direction) => changeScript(direction, migration.useDraft),
            keepEdited: (direction: Direction) => changeScript(direction, migration.keepEdited),
        },
    };
}
