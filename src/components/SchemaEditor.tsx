import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { flushSync } from 'react-dom';
import { getDialect, type DialectId } from '../domain/dialects';
import { addColumn, addForeignKey, addTable } from '../domain/editing/diagramEdits';
import type { SchemaEdit } from '../domain/editing/schemaEdit';
import { readSchema } from '../domain/reading/schemaReader';
import type { TextRange } from '../domain/schema/types';
import type { Rename } from '../domain/comparison/renames';
import { useMigrationDraft, type Direction, type SavedMigration } from '../hooks/useMigrationDraft';
import { useSchemaDocument, type SchemaDocument } from '../hooks/useSchemaDocument';
import { DiagramPanel, type DiagramPanelHandle } from './diagram/DiagramPanel';
import { HistoryButtons } from './diagram/HistoryButtons';
import { MigrationPanel } from './migration/MigrationPanel';
import { addColumnButton } from './sql/addColumnButton';
import { createTextReader } from './sql/schemaReading';
import { SchemaStatusBar } from './sql/SchemaStatusBar';
import { SqlTextEditor, type SqlTextEditorHandle } from './sql/SqlTextEditor';
import { suggestionList } from './sql/suggestionList';
import { SplitPane } from './ui/SplitPane';
import { Tabs, type Tab } from './ui/Tabs';
import { useStepHistory } from './useStepHistory';
import { useUndoKeys } from './useUndoKeys';

export interface SchemaEditorChange {
    /** What to save. */
    document: SchemaDocument;
    migration: {
        upSql: string;
        downSql: string;
        /** The tables and columns the user says were renamed. */
        renames: readonly Rename[];
        /** False while a script has a part left to the user, the SQL ends in an open quote, or the last keystrokes are not in it yet. */
        isReady: boolean;
    };
}

export interface SchemaEditorHandle {
    /** What is in the editor at this moment. */
    getDocument(): SchemaDocument;
    /** Puts another schema in the place of the one that is there, as one step the user can undo. `renames` says what kept its rows under another name. */
    replaceSql(schemaSql: string, renames: readonly Rename[]): void;
}

export interface SchemaEditorProps {
    ref?: Ref<SchemaEditorHandle>;
    dialect: DialectId;
    /** What the schema is called, for the image that can be saved of its diagram. */
    name: string;
    /** What the editor starts with. Give the editor another `key` to open another schema. */
    initialDocument: SchemaDocument;
    /** The schema as it was last saved: what the migration starts from. Empty for a new one. */
    baselineSql: string;
    /** Given when the migration from there was saved before and is opened again. */
    savedMigration?: SavedMigration;
    onChange?(change: SchemaEditorChange): void;
}

type TabId = 'schema' | 'up' | 'down';

/** The schema editor: the SQL on the left, the diagram drawn from it on the right, and the migration it leads to. */
export function SchemaEditor({ ref, dialect: dialectId, name, initialDocument, baselineSql, savedMigration, onChange }: SchemaEditorProps) {
    const dialect = getDialect(dialectId);
    const diagram = useRef<DiagramPanelHandle>(null);
    const getViewCenter = useCallback(() => diagram.current?.getViewCenter(), []);
    const document = useSchemaDocument(dialect, initialDocument, getViewCenter);
    const [tab, setTab] = useState<TabId>('schema');
    const [cursor, setCursor] = useState(0);
    const sqlEditor = useRef<SqlTextEditorHandle>(null);
    const showMigration = useCallback((direction?: Direction) => setTab((shown) => direction ?? (shown === 'schema' ? 'up' : shown)), []);
    const history = useStepHistory(document, useMigrationDraft(dialect, baselineSql, document.schema, savedMigration), sqlEditor, showMigration);
    const { migration, changeLayout, renamesPart } = history;
    const helpers = useMemo(() => {
        const readText = createTextReader(dialect);
        return [history.extension, suggestionList(dialect, readText), addColumnButton(readText)];
    }, [dialect, history.extension]);

    const { schemaSql, layout, schema, isUnfinished, isRead } = document;
    const { renames } = migration;
    const { up, down } = migration.scripts;
    const isReady = !up.hasOpenTodo && !down.hasOpenTodo && !isUnfinished && isRead;
    const notifyChange = useRef(onChange);
    notifyChange.current = onChange;
    useEffect(() => {
        notifyChange.current?.({ document: { schemaSql, layout }, migration: { upSql: up.sql, downSql: down.sql, renames, isReady } });
    }, [schemaSql, layout, up.sql, down.sql, renames, isReady]);

    const activeTableId = useMemo(() => schema.tables.find(({ range }) => cursor >= range.start && cursor <= range.end)?.name.key, [schema, cursor]);

    /** The SQL has to be on screen before it can take the focus or scroll, so the tab changes at once. */
    const showSchemaSql = useCallback(() => {
        flushSync(() => setTab('schema'));
        return sqlEditor.current!;
    }, []);
    const reveal = useCallback((range: TextRange) => showSchemaSql().reveal(range), [showSchemaSql]);

    /** Makes a change from the diagram in the SQL. It is worked out on the text of this moment, which may not have been read yet. */
    const latestSql = useRef(schemaSql);
    latestSql.current = schemaSql;
    const change = useCallback(
        (makeEdit: (sql: string, schema: ReturnType<typeof readSchema>) => SchemaEdit | undefined): boolean => {
            const edit = makeEdit(latestSql.current, readSchema(latestSql.current, dialect));
            if (!edit) return false;
            showSchemaSql().apply(edit);
            return true;
        },
        [dialect, showSchemaSql]
    );
    const { acceptRenames } = migration;
    useImperativeHandle(
        ref,
        () => ({
            getDocument: () => ({ schemaSql: latestSql.current, layout }),
            replaceSql: (sql, known) => {
                showSchemaSql().replace(sql, renamesPart);
                acceptRenames(known);
            },
        }),
        [acceptRenames, layout, renamesPart, showSchemaSql]
    );
    const addColumnTo = useCallback((tableId: string, definition: string) => change((sql, current) => addColumn(sql, current, tableId, definition, dialect)), [change, dialect]);

    const root = useRef<HTMLDivElement>(null);
    const undo = () => sqlEditor.current!.undo() && setTab('schema');
    const redo = () => sqlEditor.current!.redo() && setTab('schema');
    useUndoKeys(root, undo, redo);

    const openQuestions = migration.questions.filter((question) => !question.answer).length;
    const attentionFor = (hasTodo: boolean) => (openQuestions > 0 ? 'Asks about a rename' : hasTodo ? 'Has a part left for you' : undefined);
    const tabs: Tab<TabId>[] = [
        { id: 'schema', label: 'Schema' },
        { id: 'up', label: 'Migration up', attention: attentionFor(up.hasOpenTodo) },
        { id: 'down', label: 'Migration down', attention: attentionFor(down.hasOpenTodo) },
    ];

    return (
        <div ref={root} className="shed-editor h-full min-h-0 bg-background text-foreground">
            <SplitPane
                first={
                    <div className="flex h-full min-h-0 flex-col">
                        <Tabs tabs={tabs} active={tab} onChange={(id) => setTab(id)} />
                        {/* Stays there behind the other tabs, so its undo history does too. */}
                        <div className={tab === 'schema' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
                            <div className="min-h-0 flex-1">
                                <SqlTextEditor
                                    ref={sqlEditor}
                                    label="Schema SQL"
                                    dialectId={dialectId}
                                    value={schemaSql}
                                    onChange={document.changeSql}
                                    onCursorMove={setCursor}
                                    problems={document.problems}
                                    helpers={helpers}
                                />
                            </div>
                            <SchemaStatusBar schema={schema} problems={document.problems} isUnfinished={isUnfinished} onShowProblem={(problem) => reveal(problem.range)} />
                        </div>
                        {tab !== 'schema' && (
                            <div className="min-h-0 flex-1">
                                <MigrationPanel key={tab} direction={tab} migration={migration} dialectId={dialectId} />
                            </div>
                        )}
                    </div>
                }
                second={
                    <DiagramPanel
                        ref={diagram}
                        schema={schema}
                        layout={layout}
                        imageName={name}
                        activeTableId={activeTableId}
                        reveal={reveal}
                        addColumn={addColumnTo}
                        changeLayout={changeLayout}
                        completeLayout={document.changeLayout}
                        history={<HistoryButtons {...history.stepsLeft} onUndo={undo} onRedo={redo} />}
                        onAddTable={() => change((sql, current) => addTable(sql, current, dialect))}
                        onAddForeignKey={(foreignKey) => change((sql, current) => addForeignKey(sql, current, foreignKey, dialect))}
                    />
                }
            />
        </div>
    );
}
