import type { Node, NodeProps } from '@xyflow/react';
import { ListChecks, X } from 'lucide-react';
import { memo, useEffect, useRef } from 'react';
import { FRAME_TITLE_HEIGHT } from '../../domain/diagram/groupFrame';
import { changeGroup, removeGroup } from '../../domain/diagram/layoutEdits';
import { GROUP_COLORS, type DiagramGroup, type GroupColor } from '../../domain/diagram/types';
import { classNames } from '../../utils/classNames';
import { useDiagramActions } from './DiagramActions';

/** Not `group`: React Flow has a look of its own for that one. `isTarget`: a table is held over it, and joins it when it is dropped. */
export type GroupNodeType = Node<{ group: DiagramGroup; isTarget: boolean }, 'tableGroup'>;

const NAME_WITHOUT_ONE = 'New group';

const nextColor = (color: GroupColor) => GROUP_COLORS[(GROUP_COLORS.indexOf(color) + 1) % GROUP_COLORS.length];

/** The frame around the tables of a group. Only its title takes the mouse, so the diagram can be moved from inside the frame. */
export const GroupNode = memo(function GroupNode({ data: { group, isTarget }, width = 0 }: NodeProps<GroupNodeType>) {
    const actions = useDiagramActions();
    const title = useRef<HTMLInputElement>(null);
    // React Flow hides a node until it has measured it, and what is hidden cannot take the focus.
    const isShown = width > 0;
    useEffect(() => {
        if (isShown && group.title === '') title.current?.focus();
    }, [isShown, group.title]);
    // The colors are in `editor.css`, for light and dark.
    const color = `var(--group-${group.color})`;
    return (
        <div
            style={{ borderColor: color, backgroundColor: `color-mix(in srgb, ${color} ${isTarget ? 35 : 12}%, transparent)` }}
            className={classNames('pointer-events-none size-full', isTarget ? 'border-[3px]' : 'border-[1.5px]')}
        >
            <div style={{ height: FRAME_TITLE_HEIGHT }} className="pointer-events-auto flex cursor-grab items-center gap-2 px-3">
                {actions ? (
                    <>
                        <button
                            type="button"
                            title="Change the color"
                            aria-label="Change the color"
                            onClick={() => actions.changeLayout(changeGroup(group.id, { color: nextColor(group.color) }))}
                            style={{ backgroundColor: color }}
                            className="nodrag size-3.5 shrink-0"
                        />
                        <input
                            ref={title}
                            // The title can be changed elsewhere, and this only writes it when the user leaves it.
                            key={group.title}
                            aria-label="Title of the group"
                            defaultValue={group.title}
                            placeholder="Name the group"
                            onBlur={(event) => {
                                const isNew = group.title === '';
                                const edit = changeGroup(group.id, { title: event.target.value.trim() || group.title || NAME_WITHOUT_ONE });
                                (isNew ? actions.completeLayout : actions.changeLayout)(edit);
                            }}
                            onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
                            className="nodrag min-w-0 flex-1 truncate bg-transparent font-display text-[15px] font-extrabold text-foreground outline-none placeholder:text-muted-foreground focus:underline"
                        />
                        <button
                            type="button"
                            title="Put tables in the group, or take them out"
                            onClick={() => actions.chooseTablesOf(group)}
                            className="nodrag flex shrink-0 items-center gap-1 text-xs font-bold text-muted-foreground hover:text-foreground"
                        >
                            <ListChecks className="size-4" /> Tables
                        </button>
                        <button
                            type="button"
                            title="Remove the group, not its tables"
                            aria-label="Remove the group"
                            onClick={() => actions.changeLayout(removeGroup(group.id))}
                            className="nodrag shrink-0 text-muted-foreground hover:text-foreground"
                        >
                            <X className="size-4" />
                        </button>
                    </>
                ) : (
                    <>
                        <span style={{ backgroundColor: color }} className="size-3.5 shrink-0" />
                        <span className="min-w-0 truncate font-display text-[15px] font-extrabold text-foreground">{group.title}</span>
                    </>
                )}
            </div>
        </div>
    );
});
