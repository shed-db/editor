import { MSSQL, MySQL, PLSQL, PostgreSQL, sql, SQLite, type SQLDialect } from '@codemirror/lang-sql';
import { HighlightStyle, indentService, syntaxHighlighting, type IndentContext } from '@codemirror/language';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import type { DialectId } from '../../domain/dialects';

export const SQL_LANGUAGES: Record<DialectId, SQLDialect> = { postgresql: PostgreSQL, mysql: MySQL, sqlite: SQLite, mssql: MSSQL, oracle: PLSQL };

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

const highlighting = HighlightStyle.define([
    { tag: tags.keyword, color: 'var(--sql-keyword)' },
    { tag: [tags.typeName, tags.standard(tags.name)], color: 'var(--sql-type)' },
    { tag: [tags.string, tags.special(tags.string)], color: 'var(--sql-string)' },
    { tag: [tags.number, tags.bool, tags.null], color: 'var(--sql-number)' },
    { tag: tags.comment, color: 'var(--sql-comment)', fontStyle: 'italic' },
]);

const theme = EditorView.theme({
    '&': { height: '100%', fontSize: '13px', color: 'var(--foreground)', backgroundColor: 'var(--background)' },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', lineHeight: '1.6' },
    '.cm-cursor': { borderLeftColor: 'var(--foreground)' },
    '.cm-gutters': { color: 'var(--muted-foreground)', backgroundColor: 'var(--background)', borderRight: '1px solid var(--border)' },
    '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--muted) 50%, transparent)' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': {
        backgroundColor: 'color-mix(in srgb, var(--primary) 25%, transparent)',
    },
    '.cm-tooltip, .cm-panels': { color: 'var(--card-foreground)', backgroundColor: 'var(--card)', borderColor: 'var(--border)' },
    '.cm-tooltip.cm-tooltip-autocomplete > ul': { maxHeight: '20em' },
    '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '3px 8px' },
    '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': { color: 'var(--primary-foreground)', backgroundColor: 'var(--primary)' },
    '.cm-tooltip.cm-tooltip-autocomplete > ul > completion-section': { padding: '6px 8px 2px', borderBottom: 'none', fontSize: '11px', opacity: '1', color: 'var(--muted-foreground)' },
    '.cm-completionDetail': { marginLeft: '1.5em', fontStyle: 'normal', fontFamily: 'ui-sans-serif, system-ui, sans-serif', fontSize: '12px', opacity: '0.7' },
    '.cm-add-column': { paddingLeft: '10px' },
    '.cm-add-column button': {
        width: '16px',
        height: '16px',
        padding: '0',
        border: '1px solid var(--border)',
        borderRadius: '4px',
        color: 'var(--muted-foreground)',
        backgroundColor: 'var(--card)',
        fontSize: '13px',
        lineHeight: '13px',
        textAlign: 'center',
        verticalAlign: 'text-bottom',
        cursor: 'pointer',
    },
    '.cm-add-column button:hover': { color: 'var(--primary-foreground)', borderColor: 'var(--primary)', backgroundColor: 'var(--primary)' },
});

export const sqlAppearance: Extension = [theme, syntaxHighlighting(highlighting)];
