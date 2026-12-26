import { invertedEffects, isolateHistory, redo, redoDepth, undo, undoDepth } from '@codemirror/commands';
import { Prec, StateEffect, type Extension, type StateCommand, type Transaction, type TransactionSpec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { isSame } from '../../utils/isSame';

/**
 * The undo history of a text, together with what the user makes next to it, such as the layout of the diagram. All of it is in one history, so
 * it goes back in the order it was done. The text editor only remembers how a part was; the part itself is kept elsewhere.
 */

/** Something next to the text that goes back and forth with it. */
export interface HistoryPart<Value = unknown> {
    get(): Value;
    /** Puts back how it was. `text` is the text as it is after this step. */
    set(value: Value, text: string): void;
}

export interface StepsLeft {
    canUndo: boolean;
    canRedo: boolean;
}

/** Says that a part is about to change. */
const changing = StateEffect.define<HistoryPart>();
const restoring = StateEffect.define<{ part: HistoryPart; value: unknown }>();

/** A step that changes these parts. It has to be dispatched before they change. */
export const stepOf = (...parts: readonly HistoryPart[]): TransactionSpec => ({
    effects: parts.map((part) => changing.of(part)),
    annotations: isolateHistory.of('full'),
});

/** What has to be put back after a transaction of the history. Typing makes one step of many changes, and then the oldest value, which comes last, counts. */
const restoredBy = (transaction: Transaction): Map<HistoryPart, unknown> =>
    new Map(transaction.effects.flatMap((effect) => (effect.is(restoring) ? [[effect.value.part, effect.value.value] as const] : [])));

export function putBack(transaction: Transaction): void {
    for (const [part, value] of restoredBy(transaction)) part.set(value, transaction.newDoc.toString());
}

/** Goes over steps that leave everything as it is, such as a note that was added and never written. */
const upToAChange =
    (command: StateCommand): StateCommand =>
    ({ state, dispatch }) => {
        let hasChanged = false;
        const step = () =>
            command({
                state,
                dispatch: (transaction) => {
                    hasChanged = transaction.docChanged || [...restoredBy(transaction)].some(([part, value]) => !isSame(part.get(), value));
                    state = transaction.state;
                    dispatch(transaction);
                },
            });
        while (!hasChanged && step());
        return hasChanged;
    };

export const undoStep = upToAChange(undo);
export const redoStep = upToAChange(redo);

/** `withText` are the parts that change by themselves when the text does, so they go back with it. */
export function stepHistory(withText: readonly HistoryPart[], onStepsLeft: (left: StepsLeft) => void): Extension {
    return [
        rememberParts(withText),
        EditorView.updateListener.of(({ transactions, state, startState }) => {
            transactions.forEach(putBack);
            const left = stepsLeft(state);
            if (!isSame(left, stepsLeft(startState))) onStepsLeft(left);
        }),
        Prec.high(
            keymap.of([
                { key: 'Mod-z', run: undoStep, preventDefault: true },
                { key: 'Mod-y', run: redoStep, preventDefault: true },
                { key: 'Mod-Shift-z', run: redoStep, preventDefault: true },
            ])
        ),
    ];
}

export const rememberParts = (withText: readonly HistoryPart[]): Extension =>
    invertedEffects.of((transaction) => {
        const parts = new Set([
            ...(transaction.docChanged ? withText : []),
            ...transaction.effects.flatMap((effect) => (effect.is(changing) ? [effect.value] : effect.is(restoring) ? [effect.value.part] : [])),
        ]);
        return [...parts].map((part) => restoring.of({ part, value: part.get() }));
    });

const stepsLeft = (state: Transaction['state']): StepsLeft => ({ canUndo: undoDepth(state) > 0, canRedo: redoDepth(state) > 0 });
