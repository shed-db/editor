import type { Node, NodeProps } from '@xyflow/react';
import { X } from 'lucide-react';
import { memo } from 'react';
import { FRAME_TITLE_HEIGHT } from '../../domain/diagram/groupFrame';
import { changeGroup, removeGroup } from '../../domain/diagram/layoutEdits';
import { GROUP_COLORS, type DiagramGroup, type GroupColor } from '../../domain/diagram/types';
import { useDiagramActions } from './DiagramActions';

/** Not `group`: React Flow has a look of its own for that one. */
export type GroupNodeType = Node<{ group: DiagramGroup }, 'tableGroup'>;

const COLORS: Record<GroupColor, string> = { blue: '#3b82f6', purple: '#8b5cf6', green: '#10b981', amber: '#f59e0b', red: '#f43f5e', gray: '#64748b' };

const nextColor = (color: GroupColor) => GROUP_COLORS[(GROUP_COLORS.indexOf(color) + 1) % GROUP_COLORS.length];

/** The frame around the tables of a group. Only its title takes the mouse, so the diagram can be moved from inside the frame. */
export const GroupNode = memo(function GroupNode({ data: { group } }: NodeProps<GroupNodeType>) {
    const actions = useDiagramActions();
    const color = COLORS[group.color];
    return (
        <div style={{ borderColor: color, backgroundColor: `color-mix(in srgb, ${color} 7%, transparent)` }} className="pointer-events-none size-full rounded-lg border border-dashed">
            <div style={{ height: FRAME_TITLE_HEIGHT }} className="group/title pointer-events-auto flex cursor-grab items-center gap-2 px-3">
                {actions ? (
                    <>
                        <button
                            type="button"
                            title="Change the colour"
                            aria-label="Change the colour"
                            onClick={() => actions.changeLayout(changeGroup(group.id, { color: nextColor(group.color) }))}
                            style={{ backgroundColor: color }}
                            className="nodrag size-3 shrink-0 rounded-full"
                        />
                        <input
                            // The title can be changed elsewhere, and this only writes it when the user leaves it.
                            key={group.title}
                            aria-label="Title of the group"
                            defaultValue={group.title}
                            onBlur={(event) => actions.changeLayout(changeGroup(group.id, { title: event.target.value.trim() || group.title }))}
                            onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
                            className="nodrag min-w-0 flex-1 truncate bg-transparent text-sm font-semibold text-foreground outline-none focus:underline"
                        />
                        <button
                            type="button"
                            title="Remove the group, not its tables"
                            aria-label="Remove the group"
                            onClick={() => actions.changeLayout(removeGroup(group.id))}
                            className="nodrag shrink-0 text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover/title:opacity-100"
                        >
                            <X className="size-3.5" />
                        </button>
                    </>
                ) : (
                    <>
                        <span style={{ backgroundColor: color }} className="size-3 shrink-0 rounded-full" />
                        <span className="min-w-0 truncate text-sm font-semibold text-foreground">{group.title}</span>
                    </>
                )}
            </div>
        </div>
    );
});
