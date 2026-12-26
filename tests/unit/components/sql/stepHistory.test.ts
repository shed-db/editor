import { history, isolateHistory } from '@codemirror/commands';
import { EditorState, type Transaction, type TransactionSpec } from '@codemirror/state';
import { beforeEach, describe, expect, it } from 'vitest';
import { putBack, redoStep, rememberParts, stepOf, undoStep, type HistoryPart } from '../../../../src/components/sql/stepHistory';

/** An editor without a screen, with a layout that goes along with the text and an answer that does not. */
let state: EditorState;
let kept: { layout: string; answer: string };
const part = (name: keyof typeof kept): HistoryPart<string> => ({ get: () => kept[name], set: (value) => void (kept[name] = value) });
const [layout, answer] = [part('layout'), part('answer')];

const dispatch = (transaction: Transaction) => {
    state = transaction.state;
    putBack(transaction);
};
const send = (spec: TransactionSpec) => dispatch(state.update(spec));
const write = (text: string) => send({ changes: { from: state.doc.length, insert: text }, annotations: isolateHistory.of('full') });
const change = (name: keyof typeof kept, value: string) => {
    send(stepOf(name === 'layout' ? layout : answer));
    kept[name] = value;
};
const undo = () => undoStep({ state, dispatch });
const redo = () => redoStep({ state, dispatch });
const now = () => [state.doc.toString(), kept.layout, kept.answer];

describe('one history for the text and what is next to it', () => {
    beforeEach(() => {
        kept = { layout: 'L0', answer: 'none' };
        state = EditorState.create({ doc: '', extensions: [history(), rememberParts([layout])] });
    });

    it('goes back and forth in the order things were done', () => {
        write('a');
        change('layout', 'L1');
        write('b');
        change('layout', 'L2');
        const steps = [['ab', 'L1', 'none'], ['a', 'L1', 'none'], ['a', 'L0', 'none'], ['', 'L0', 'none']];
        for (const step of steps) {
            expect(undo()).toBe(true);
            expect(now()).toEqual(step);
        }
        expect(undo()).toBe(false);
        for (const step of [...steps.slice(0, -1).toReversed(), ['ab', 'L2', 'none']]) {
            redo();
            expect(now()).toEqual(step);
        }
        expect(redo()).toBe(false);
    });

    it('puts back the layout that a change of the text took away', () => {
        kept.layout = 'users is in a group';
        write('DROP');
        kept.layout = 'users is gone';
        undo();
        expect(now()).toEqual(['', 'users is in a group', 'none']);
        redo();
        expect(now()).toEqual(['DROP', 'users is gone', 'none']);
    });

    it('puts back the oldest layout when typing made one step of many changes', () => {
        const type = (text: string) => send({ changes: { from: state.doc.length, insert: text }, userEvent: 'input.type' });
        type('a');
        kept.layout = 'L1';
        type('b');
        kept.layout = 'L2';
        undo();
        expect(now()).toEqual(['', 'L0', 'none']);
        redo();
        expect(now()).toEqual(['ab', 'L2', 'none']);
    });

    it('leaves alone what a step was not about', () => {
        change('answer', 'renamed');
        change('layout', 'L1');
        kept.answer = 'said without a step';
        undo();
        expect(now()).toEqual(['', 'L0', 'said without a step']);
    });

    it('goes over a step that changed nothing in the end', () => {
        change('layout', 'L1');
        change('layout', 'with an empty note');
        kept.layout = 'L1';
        undo();
        expect(now()).toEqual(['', 'L0', 'none']);
    });

    it('takes text and an answer that come together back together', () => {
        send({ changes: { from: 0, insert: 'all new' }, ...stepOf(answer) });
        kept = { layout: 'L1', answer: 'renamed' };
        undo();
        expect(now()).toEqual(['', 'L0', 'none']);
    });
});
