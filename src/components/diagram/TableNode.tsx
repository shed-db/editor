import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { Check, KeyRound, Link2 } from 'lucide-react';
import { memo, type MouseEvent } from 'react';
import { TABLE_HEADER_HEIGHT, TABLE_ROW_HEIGHT, TABLE_WIDTH } from '../../domain/diagram/tableSize';
import type { DiagramColumn, DiagramTable, GroupColor } from '../../domain/diagram/types';
import { classNames } from '../../utils/classNames';
import { AddColumnForm } from './AddColumnForm';
import { useDiagramActions, useToggleTable } from './DiagramActions';

/** `isActive`: the cursor is in this table, in the SQL. `groupColor`: the color of the group it is in. */
export type TableNodeType = Node<{ table: DiagramTable; isActive: boolean; groupColor?: GroupColor }, 'table'>;

/** The ids of the two ends a relation can have on a column. */
export const referencedEnd = (columnKey: string) => `referenced:${columnKey}`;
export const foreignKeyEnd = (columnKey: string) => `foreignKey:${columnKey}`;
export const columnOfEnd = (end: string) => end.slice(end.indexOf(':') + 1);

/** With one of these keys a click selects the table next to the others, and does not go to the SQL. */
const isSelecting = (event: MouseEvent) => event.ctrlKey || event.metaKey || event.shiftKey;

export const TableNode = memo(function TableNode({ data: { table, isActive, groupColor }, selected }: NodeProps<TableNodeType>) {
    const actions = useDiagramActions();
    const toggle = useToggleTable();
    return (
        <div
            style={{ width: TABLE_WIDTH }}
            data-active={isActive || undefined}
            className={classNames('group/table relative border bg-card', isActive || selected ? 'border-primary' : 'border-border', selected && 'ring-2 ring-primary')}
        >
            <button
                type="button"
                title={actions ? 'Show in the SQL' : undefined}
                disabled={!actions}
                onClick={(event) => !isSelecting(event) && actions?.reveal(table.range)}
                style={{ height: TABLE_HEADER_HEIGHT }}
                className={classNames(
                    'flex w-full items-center truncate px-3 text-left font-display text-[15px] font-extrabold enabled:cursor-grab',
                    isActive ? 'bg-primary text-primary-foreground' : 'bg-accent text-accent-foreground'
                )}
            >
                {table.title}
            </button>
            {table.columns.map((column) => (
                <ColumnRow key={column.key} column={column} onClick={actions ? (event) => !isSelecting(event) && actions.reveal(column.range) : undefined} />
            ))}
            {actions && <AddColumnForm tableId={table.id} addColumn={actions.addColumn} />}
            {/* The colors are in `editor.css`, for light and dark. */}
            {groupColor && <span style={{ backgroundColor: `var(--group-${groupColor})` }} className="pointer-events-none absolute -inset-x-px -top-px h-1" />}
            {toggle && <ChooseTable title={table.title} isChosen={selected} onToggle={() => toggle(table.id)} />}
        </div>
    );
});

/** Lies over the table while tables are being chosen, so all of it is one button. `nokey` keeps the keys away from React Flow. */
function ChooseTable({ title, isChosen, onToggle }: { title: string; isChosen: boolean; onToggle(): void }) {
    return (
        <button
            type="button"
            aria-label={title}
            aria-pressed={isChosen}
            onClick={(event) => {
                event.stopPropagation();
                onToggle();
            }}
            className="nokey absolute inset-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
        >
            <span style={{ top: (TABLE_HEADER_HEIGHT - 20) / 2 }} className="absolute right-2.5 flex size-5 items-center justify-center border-2 border-primary bg-card text-primary">
                {isChosen && <Check strokeWidth={3.5} className="size-3.5" />}
            </span>
        </button>
    );
}

const HANDLE = '!size-2.5 !rounded-none !border-2 !border-card !bg-primary opacity-0 transition-opacity group-hover/column:opacity-100';

/** Without `onClick` the diagram is only there to be looked at. The ends of the lines are still needed then, and cannot be dragged. */
function ColumnRow({ column, onClick }: { column: DiagramColumn; onClick?(event: MouseEvent): void }) {
    const isEditable = onClick !== undefined;
    return (
        <div className="group/column relative" style={{ height: TABLE_ROW_HEIGHT }}>
            <Handle type="target" position={Position.Left} id={foreignKeyEnd(column.key)} isConnectable={isEditable} title={isEditable ? 'Drag to the column this one refers to' : undefined} className={classNames(HANDLE, !isEditable && '!opacity-0')} />
            <button
                type="button"
                title={isEditable ? 'Show in the SQL' : undefined}
                disabled={!isEditable}
                onClick={onClick}
                className="flex h-full w-full items-center gap-1.5 px-3 text-left enabled:hover:bg-muted"
            >
                <span className="flex w-4 shrink-0 justify-center">
                    {column.isPrimaryKey ? (
                        <KeyRound aria-label="Primary key" className="size-3.5 text-wood" />
                    ) : column.isForeignKey ? (
                        <Link2 aria-label="Foreign key" className="size-3.5 text-primary" />
                    ) : null}
                </span>
                <span className="min-w-0 truncate text-[13px] font-semibold text-foreground">{column.name}</span>
                <span className="ml-auto min-w-0 max-w-[55%] shrink-0 truncate font-mono text-xs text-muted-foreground">
                    {column.type}
                    {column.isNullable && <span title="Can be NULL">?</span>}
                </span>
            </button>
            {/* Only a column with unique values can be referred to. */}
            <Handle
                type="source"
                position={Position.Right}
                id={referencedEnd(column.key)}
                isConnectable={isEditable && column.isUnique}
                title={isEditable ? 'Drag to the column that refers to this one' : undefined}
                className={classNames(HANDLE, !(isEditable && column.isUnique) && '!opacity-0')}
            />
        </div>
    );
}
