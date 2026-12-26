import type { Connection, Edge } from '@xyflow/react';
import { Group, LayoutGrid, Plus, StickyNote } from 'lucide-react';
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { buildDiagram } from '../../domain/diagram/diagramBuilder';
import { sizeOf } from '../../domain/diagram/autoLayout';
import { frameAround } from '../../domain/diagram/groupFrame';
import { boxesOf } from '../../domain/diagram/groupPlacement';
import { addGroup, addNote, arrange, changeNote, moveTables, setTablesOfGroup } from '../../domain/diagram/layoutEdits';
import type { Diagram, DiagramGroup, DiagramLayout, Position } from '../../domain/diagram/types';
import type { NewForeignKey } from '../../domain/editing/diagramEdits';
import type { Schema } from '../../domain/schema/types';
import { Button } from '../ui/Button';
import { DiagramActionsContext, type DiagramActions } from './DiagramActions';
import { DiagramCanvas } from './DiagramCanvas';
import { positionsWithGroup, type DiagramNode } from './diagramNodes';
import { GroupChoiceBar } from './GroupChoiceBar';
import { OtherObjects } from './OtherObjects';
import { columnOfEnd } from './TableNode';
import { useDiagramView } from './useDiagramView';

export interface DiagramPanelHandle {
    /** The point of the diagram in the middle of the screen. */
    getViewCenter(): Position | undefined;
}

interface DiagramPanelProps extends Omit<DiagramActions, 'chooseTablesOf'> {
    ref?: Ref<DiagramPanelHandle>;
    schema: Schema;
    layout: DiagramLayout;
    imageName: string;
    /** The table the cursor is in, in the SQL. */
    activeTableId?: string;
    /** The buttons of the history, which is not only about the diagram. */
    history: ReactNode;
    onAddTable(): void;
    onAddForeignKey(foreignKey: NewForeignKey): void;
}

/** The tables of a group are being chosen: of a new one, when there is no `group`. */
interface GroupChoice {
    group?: DiagramGroup;
    from: readonly string[];
}

/**
 * The diagram next to the SQL. It shows what the SQL says, so what is done to a table on it is a change to the SQL. Where the tables
 * stand, the groups and the notes are its own.
 */
export function DiagramPanel({ ref, schema, layout, imageName, activeTableId, reveal, addColumn, changeLayout, completeLayout, history, onAddTable, onAddForeignKey }: DiagramPanelProps) {
    const diagram = useMemo(() => buildDiagram(schema), [schema]);
    const view = useDiagramView();
    useImperativeHandle(ref, () => ({ getViewCenter: view.getCenter }), [view.getCenter]);

    /** The diagram as it was when a table was asked for, until that table is there. */
    const diagramBeforeAdd = useRef<Diagram>(undefined);
    const askForTable = () => {
        diagramBeforeAdd.current = diagram;
        onAddTable();
    };
    useEffect(() => {
        const before = diagramBeforeAdd.current;
        if (!before || before === diagram) return;
        diagramBeforeAdd.current = undefined;
        const added = diagram.tables.find(({ id }) => !before.tables.some((table) => table.id === id));
        if (added) view.show({ ...layout.tables[added.id], ...sizeOf(added) });
    }, [diagram, layout, view.show]);

    const [choice, setChoice] = useState<GroupChoice>();
    const chooseTablesOf = useCallback((group: DiagramGroup) => setChoice({ group, from: group.tableIds }), []);
    const endChoice = useCallback(() => setChoice(undefined), []);
    const makeGroup = (tableIds: readonly string[]) => {
        const edit = choice?.group ? setTablesOfGroup(choice.group.id, tableIds, diagram) : addGroup(tableIds, diagram);
        changeLayout(edit);
        endChoice();
        // Its tables may have moved to stand together.
        view.show(frameAround(boxesOf(diagram.tables.filter(({ id }) => tableIds.includes(id)), edit(layout).tables)));
    };

    const actions = useMemo(() => ({ reveal, addColumn, changeLayout, completeLayout, chooseTablesOf }), [reveal, addColumn, changeLayout, completeLayout, chooseTablesOf]);
    const connect = (connection: Connection) => onAddForeignKey(toForeignKey(connection));
    const canConnect = useCallback(
        (connection: Connection | Edge) => {
            const { from, to } = toForeignKey(connection);
            return !diagram.relations.some((relation) => isSameEnd(relation.from, from) && isSameEnd(relation.to, to)) && !isSameEnd(from, to);
        },
        [diagram]
    );

    const drop = (dragged: DiagramNode, all: readonly DiagramNode[]) => {
        if (dragged.type === 'note') return changeLayout(changeNote(dragged.data.note.id, { position: dragged.position }));
        const positions = dragged.type === 'tableGroup' ? positionsWithGroup(dragged, diagram, layout) : Object.fromEntries(all.map((node) => [node.id, node.position]));
        changeLayout(moveTables(positions, diagram));
    };

    return (
        <DiagramActionsContext value={actions}>
            <DiagramCanvas
                diagram={diagram}
                layout={layout}
                activeTableId={activeTableId}
                view={view}
                imageName={imageName}
                isEditable
                onNodeDragStop={(_, dragged, all) => drop(dragged, all)}
                onEdgeClick={(_, edge) => edge.data && reveal(edge.data.relation.range)}
                onConnect={connect}
                isValidConnection={canConnect}
                corner={<OtherObjects objects={schema.objects} onReveal={reveal} />}
                besideZoom={history}
                choosingFrom={choice?.from}
                renderButtons={(selectedTables) =>
                    choice ? (
                        <GroupChoiceBar isNew={!choice.group} count={selectedTables.length} onDone={() => makeGroup(selectedTables)} onCancel={endChoice} />
                    ) : (
                        <>
                            <Button
                                disabled={diagram.tables.length === 0}
                                title={selectedTables.length > 1 ? 'Make a group of the selected tables' : 'Choose tables that belong together'}
                                onClick={() => (selectedTables.length > 1 ? makeGroup(selectedTables) : setChoice({ from: selectedTables }))}
                            >
                                <Group className="size-4" /> {selectedTables.length > 1 ? `Group ${selectedTables.length} tables` : 'Group'}
                            </Button>
                            <Button onClick={() => changeLayout(addNote(view.getCenter() ?? { x: 0, y: 0 }))}>
                                <StickyNote className="size-4" /> Note
                            </Button>
                            <Button onClick={() => changeLayout(arrange(diagram))}>
                                <LayoutGrid className="size-4" /> Arrange
                            </Button>
                            <Button variant="primary" onClick={askForTable}>
                                <Plus className="size-4" /> Add table
                            </Button>
                        </>
                    )
                }
            />
        </DiagramActionsContext>
    );
}

const toForeignKey = ({ source, sourceHandle, target, targetHandle }: Connection | Edge): NewForeignKey => ({
    from: { tableId: target, columnKey: columnOfEnd(targetHandle!) },
    to: { tableId: source, columnKey: columnOfEnd(sourceHandle!) },
});

const isSameEnd = (a: NewForeignKey['from'], b: NewForeignKey['from']) => a.tableId === b.tableId && a.columnKey === b.columnKey;
