import { useCallback, useEffect, useState } from 'react';
import { buildDiagram } from '../domain/diagram/diagramBuilder';
import { arrangeTables } from '../domain/diagram/autoLayout';
import { keepLayout } from '../domain/diagram/layoutKeeper';
import type { LayoutEdit } from '../domain/diagram/layoutEdits';
import type { DiagramLayout, Position } from '../domain/diagram/types';
import type { Dialect } from '../domain/dialects';
import { readSchema } from '../domain/reading/schemaReader';
import type { Problem, Schema } from '../domain/schema/types';

/** What is saved of a schema: the SQL as the user wrote it, and what they made of the diagram. */
export interface SchemaDocument {
    schemaSql: string;
    layout: DiagramLayout;
}

export interface SchemaDocumentState extends SchemaDocument {
    /** The schema as it was last read whole. While a quote is open this is the one from before it was opened. */
    schema: Schema;
    problems: Problem[];
    isUnfinished: boolean;
    /** False for the moment between typing and reading: the schema is of an earlier text. */
    isRead: boolean;
    changeSql(sql: string): void;
    changeLayout(edit: LayoutEdit): void;
    /** Forgets where the tables stand and arranges them again. */
    arrange(): void;
}

/** How long typing has to pause before the SQL is read. */
const READ_DELAY_MS = 150;

interface Reading {
    /** The text that was read. */
    sql: string;
    schema: Schema;
    problems: Problem[];
    isUnfinished: boolean;
    layout: DiagramLayout;
}

/**
 * Holds the SQL and keeps what is read from it, and the layout, in step with it. `getViewCenter` tells which point of the
 * diagram the user is looking at, for a new table to go there. It has to stay the same function.
 */
export function useSchemaDocument(dialect: Dialect, initial: SchemaDocument, getViewCenter: () => Position | undefined): SchemaDocumentState {
    const [schemaSql, setSchemaSql] = useState(initial.schemaSql);
    const [reading, setReading] = useState<Reading>(() => {
        const schema = readSchema(initial.schemaSql, dialect);
        return { sql: initial.schemaSql, schema, problems: schema.problems, isUnfinished: schema.isUnfinished, layout: keepLayout(initial.layout, undefined, schema) };
    });

    useEffect(() => {
        if (schemaSql === reading.sql) return;
        const timer = setTimeout(() => {
            const viewCenter = getViewCenter();
            setReading((previous) => readAgain(previous, schemaSql, dialect, viewCenter));
        }, READ_DELAY_MS);
        return () => clearTimeout(timer);
    }, [schemaSql, reading.sql, dialect, getViewCenter]);

    const changeLayout = useCallback((edit: LayoutEdit) => setReading((previous) => ({ ...previous, layout: edit(previous.layout) })), []);
    const arrange = useCallback(
        () => setReading((previous) => ({ ...previous, layout: { ...previous.layout, tables: arrangeTables(buildDiagram(previous.schema), previous.layout.groups) } })),
        []
    );

    const { schema, problems, isUnfinished, layout } = reading;
    return { schemaSql, layout, schema, problems, isUnfinished, isRead: schemaSql === reading.sql, changeSql: setSchemaSql, changeLayout, arrange };
}

function readAgain(previous: Reading, sql: string, dialect: Dialect, viewCenter: Position | undefined): Reading {
    const schema = readSchema(sql, dialect);
    const { problems, isUnfinished } = schema;
    // What follows an open quote cannot be read, so its tables would vanish for as long as the quote is being typed.
    if (isUnfinished) return { ...previous, sql, problems, isUnfinished };
    return { sql, schema, problems, isUnfinished, layout: keepLayout(previous.layout, previous.schema, schema, viewCenter) };
}
