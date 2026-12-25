import type { Box } from './types';

/** The frame of a group has no place of its own: it is drawn around the tables, with room for the title above them. */
export const FRAME_PADDING = 20;
export const FRAME_TITLE_HEIGHT = 32;

export function frameAround(boxes: readonly Box[]): Box {
    const [left, top] = [Math.min(...boxes.map(({ x }) => x)), Math.min(...boxes.map(({ y }) => y))];
    const [right, bottom] = [Math.max(...boxes.map(({ x, width }) => x + width)), Math.max(...boxes.map(({ y, height }) => y + height))];
    return {
        x: left - FRAME_PADDING,
        y: top - FRAME_PADDING - FRAME_TITLE_HEIGHT,
        width: right - left + 2 * FRAME_PADDING,
        height: bottom - top + 2 * FRAME_PADDING + FRAME_TITLE_HEIGHT,
    };
}
