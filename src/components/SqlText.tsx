import { highlightCode } from '@lezer/highlight';
import { useMemo, type ReactNode } from 'react';
import type { DialectId } from '../domain/dialects';
import { SQL_LANGUAGES, sqlHighlighter } from './sql/sqlHighlighting';

export interface SqlTextProps {
    dialect: DialectId;
    sql: string;
}

/** A script to look at, in the colors the editor gives it. */
export function SqlText({ dialect, sql }: SqlTextProps) {
    const parts = useMemo(() => {
        const found: ReactNode[] = [];
        highlightCode(
            sql,
            SQL_LANGUAGES[dialect].language.parser.parse(sql),
            sqlHighlighter,
            (text, classes) => found.push(classes ? <span key={found.length} className={classes}>{text}</span> : text),
            () => found.push('\n')
        );
        return found;
    }, [dialect, sql]);
    return <pre className="shed-editor whitespace-pre-wrap font-mono text-[13px]/[1.65] text-foreground [overflow-wrap:anywhere]">{parts}</pre>;
}
