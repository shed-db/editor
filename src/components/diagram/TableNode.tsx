import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { KeyRound, Link2 } from 'lucide-react';
import { memo } from 'react';
import { TABLE_HEADER_HEIGHT, TABLE_ROW_HEIGHT, TABLE_WIDTH } from '../../domain/diagram/tableSize';
import type { DiagramColumn, DiagramTable } from '../../domain/diagram/types';
import { classNames } from '../../utils/classNames';
import { AddColumnForm } from './AddColumnForm';
import { useDiagramActions } from './DiagramActions';

export type TableNodeType = Node<{ table: DiagramTable; isActive: boolean }, 'table'>;

/** The ids of the two ends a relation can have on a column. */
export const referencedEnd = (columnKey: string) => `referenced:${columnKey}`;
export const foreignKeyEnd = (columnKey: string) => `foreignKey:${columnKey}`;
export const columnOfEnd = (end: string) => end.slice(end.indexOf(':') + 1);

export const TableNode = memo(function TableNode({ data: { table, isActive } }: NodeProps<TableNodeType>) {
    const { reveal } = useDiagramActions();
    return (
        <div style={{ width: TABLE_WIDTH }} className={classNames('group/table rounded-md border bg-card shadow-sm', isActive ? 'border-primary ring-2 ring-primary/30' : 'border-border')}>
            <button
                type="button"
                title="Show in the SQL"
                onClick={() => reveal(table.range)}
                style={{ height: TABLE_HEADER_HEIGHT }}
                className="flex w-full cursor-grab items-center truncate rounded-t-md border-b border-border bg-muted px-3 text-left text-sm font-semibold text-foreground"
            >
                {table.title}
            </button>
            {table.columns.map((column) => (
                <ColumnRow key={column.key} column={column} onClick={() => reveal(column.range)} />
            ))}
            <AddColumnForm tableId={table.id} />
        </div>
    );
});

const HANDLE = '!size-2.5 !border-2 !border-card !bg-muted-foreground opacity-0 transition-opacity group-hover/column:opacity-100';

function ColumnRow({ column, onClick }: { column: DiagramColumn; onClick(): void }) {
    return (
        <div className="group/column relative" style={{ height: TABLE_ROW_HEIGHT }}>
            <Handle type="target" position={Position.Left} id={foreignKeyEnd(column.key)} title="Drag to the column this one refers to" className={HANDLE} />
            <button type="button" title="Show in the SQL" onClick={onClick} className="flex h-full w-full items-center gap-1.5 px-3 text-left hover:bg-muted/50">
                <span className="flex w-4 shrink-0 justify-center">
                    {column.isPrimaryKey ? (
                        <KeyRound aria-label="Primary key" className="size-3.5 text-(--note-warning)" />
                    ) : column.isForeignKey ? (
                        <Link2 aria-label="Foreign key" className="size-3.5 text-primary" />
                    ) : null}
                </span>
                <span className="min-w-0 truncate text-xs font-medium text-foreground">{column.name}</span>
                <span className="ml-auto min-w-0 max-w-[55%] shrink-0 truncate font-mono text-[10px] text-muted-foreground">
                    {column.type}
                    {column.isNullable && <span title="Can be NULL">?</span>}
                </span>
            </button>
            {/* Only a column with unique values can be referred to. */}
            <Handle
                type="source"
                position={Position.Right}
                id={referencedEnd(column.key)}
                isConnectable={column.isUnique}
                title="Drag to the column that refers to this one"
                className={classNames(HANDLE, !column.isUnique && '!opacity-0')}
            />
        </div>
    );
}
