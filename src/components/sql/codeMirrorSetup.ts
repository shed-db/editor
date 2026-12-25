import { MSSQL, MySQL, PLSQL, PostgreSQL, sql, SQLite, type SQLDialect } from '@codemirror/lang-sql';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import type { DialectId } from '../../domain/dialects';

const LANGUAGES: Record<DialectId, SQLDialect> = { postgresql: PostgreSQL, mysql: MySQL, sqlite: SQLite, mssql: MSSQL, oracle: PLSQL };

export const sqlLanguage = (dialectId: DialectId): Extension => sql({ dialect: LANGUAGES[dialectId] });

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
    '.cm-tooltip-autocomplete ul li[aria-selected]': { color: 'var(--primary-foreground)', backgroundColor: 'var(--primary)' },
});

export const sqlAppearance: Extension = [theme, syntaxHighlighting(highlighting)];
