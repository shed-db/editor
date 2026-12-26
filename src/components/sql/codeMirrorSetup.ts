import { sql } from '@codemirror/lang-sql';
import { indentService, syntaxHighlighting, type IndentContext } from '@codemirror/language';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type { DialectId } from '../../domain/dialects';
import { CUT_BOTTOM_LEFT_SHAPE } from '../ui/cutCorners';
import { SQL_LANGUAGES, sqlHighlighter } from './sqlHighlighting';

export const sqlLanguage = (dialectId: DialectId): Extension => sql({ dialect: SQL_LANGUAGES[dialectId] });

const DEFAULT_INDENT = 4;

/** What the user indents a line with, told from the first one that is. */
function usualIndent(context: IndentContext): number {
    const { doc } = context.state;
    for (let number = 1; number <= doc.lines; number++) {
        const { from, text } = doc.line(number);
        if (/^\s+\S/.test(text)) return context.lineIndent(from);
    }
    return DEFAULT_INDENT;
}

/** The line that Enter makes starts where the one above it does, and further in after an opening parenthesis. */
export const sqlIndent: Extension = indentService.of((context, position) => {
    if (context.simulatedBreak !== position) return undefined;
    const { from, text } = context.state.doc.lineAt(position);
    const isOpened = /\(\s*(--.*)?$/.test(text.slice(0, position - from));
    return context.lineIndent(from) + (isOpened ? usualIndent(context) : 0);
});

const theme = EditorView.theme({
    '&': { height: '100%', fontSize: '13.5px', color: 'var(--foreground)', backgroundColor: 'var(--card)' },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.65' },
    '.cm-content': { padding: '10px 0' },
    '.cm-cursor': { borderLeftColor: 'var(--foreground)', borderLeftWidth: '2px' },
    '.cm-gutters': { color: 'var(--sql-gutter)', backgroundColor: 'var(--card)', borderRight: 'none' },
    '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--accent) 45%, transparent)' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': {
        backgroundColor: 'color-mix(in srgb, var(--primary) 25%, transparent)',
    },
    '.cm-tooltip, .cm-panels': { color: 'var(--card-foreground)', backgroundColor: 'var(--card)', borderColor: 'var(--border)' },
    '.cm-tooltip.cm-tooltip-autocomplete': { border: '1.5px solid var(--foreground)' },
    '.cm-tooltip.cm-tooltip-autocomplete > ul': { maxHeight: '20em', fontFamily: 'var(--font-mono)' },
    '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '4px 12px' },
    '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': { color: 'var(--primary-foreground)', backgroundColor: 'var(--primary)' },
    '.cm-tooltip.cm-tooltip-autocomplete > ul > completion-section': {
        padding: '8px 12px 3px',
        borderBottom: 'none',
        fontFamily: 'var(--font-sans)',
        fontSize: '12px',
        fontWeight: '700',
        opacity: '1',
        color: 'var(--muted-foreground)',
    },
    '.cm-completionMatchedText': { fontWeight: '700', textDecoration: 'none' },
    '.cm-completionDetail': { marginLeft: '1.5em', fontStyle: 'normal', fontFamily: 'var(--font-sans)', fontSize: '12.5px', opacity: '0.8' },
    '.cm-add-column': { paddingLeft: '14px' },
    '.cm-add-column button': {
        height: '20px',
        padding: '0 9px',
        color: 'var(--primary-foreground)',
        backgroundColor: 'var(--primary)',
        clipPath: CUT_BOTTOM_LEFT_SHAPE,
        fontFamily: 'var(--font-sans)',
        fontSize: '12px',
        fontWeight: '700',
        lineHeight: '20px',
        verticalAlign: 'text-bottom',
        cursor: 'pointer',
    },
    '.cm-add-column button:hover': { backgroundColor: 'color-mix(in srgb, var(--primary) 85%, var(--foreground))' },
});

export const sqlAppearance: Extension = [theme, syntaxHighlighting(sqlHighlighter)];
