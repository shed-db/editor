import { acceptCompletion, autocompletion, pickedCompletion, startCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { keywordCompletionSource } from '@codemirror/lang-sql';
import { Prec, type EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import type { Dialect } from '../../domain/dialects';
import { suggest, suggestOtherTypes, type KnownNames, type Suggestion, type SuggestionKind, type Suggestions } from '../../domain/suggestions/suggestions';
import { SQL_LANGUAGES } from './codeMirrorSetup';
import type { ReadText } from './schemaReading';

const SECTIONS: Partial<Record<SuggestionKind, Completion['section']>> = {
    commonType: { name: 'Most used', rank: 0 },
    ownType: { name: 'In this schema', rank: 1 },
    otherType: { name: 'More types', rank: 2 },
};

/**
 * The list that opens while the user types: types, tables, columns, and what can be said about them. It also opens on a type
 * that is selected, to choose another. `getKnownNames` gives the tables there are, when they are not in the text itself.
 */
export function suggestionList(dialect: Dialect, readText: ReadText, getKnownNames?: () => KnownNames): Extension {
    const suggestSqlWords = keywordCompletionSource(SQL_LANGUAGES[dialect.id], true);

    const find = ({ doc, selection: { main } }: EditorState): Suggestions | undefined =>
        main.empty
            ? suggest(doc.toString(), main.head, getKnownNames?.() ?? readText(doc), dialect)
            : suggestOtherTypes(doc.toString(), { start: main.from, end: main.to }, readText(doc), dialect);

    const source = (context: CompletionContext): CompletionResult | null | Promise<CompletionResult | null> => {
        const suggestions = find(context.state);
        if (!suggestions) return suggestSqlWords(context);
        const { items, onlyWhenAsked } = suggestions;
        if (items.length === 0 || (onlyWhenAsked && !context.explicit)) return null;
        // The rules have picked and ordered them already.
        return { from: Math.min(...items.map(({ range }) => range.start)), options: items.map(toCompletion), filter: false };
    };

    /** The mouse and the Shift key are let go when the user is done selecting. */
    const openOnSelectedType = (view: EditorView) => {
        if (!view.state.selection.main.empty && find(view.state)) startCompletion(view);
    };

    return [
        autocompletion({ override: [source], icons: false }),
        Prec.highest(keymap.of([{ key: 'Tab', run: acceptCompletion }])),
        EditorView.domEventHandlers({
            mouseup: (_, view) => void setTimeout(() => openOnSelectedType(view)),
            keyup: ({ key }, view) => void (key === 'Shift' && openOnSelectedType(view)),
        }),
    ];
}

function toCompletion({ kind, label, detail, range, insert, select, leadsOn }: Suggestion): Completion {
    return {
        label,
        detail,
        section: SECTIONS[kind],
        apply: (view, completion) => {
            // What is written behind it stays a word of its own.
            const space = /^\w/.test(view.state.sliceDoc(range.end, range.end + 1)) ? ' ' : '';
            view.dispatch({
                changes: { from: range.start, to: range.end, insert: insert + space },
                selection: { anchor: range.start + select.start, head: range.start + select.end },
                annotations: pickedCompletion.of(completion),
                scrollIntoView: true,
                userEvent: 'input.complete',
            });
            if (leadsOn) startCompletion(view);
        },
    };
}
