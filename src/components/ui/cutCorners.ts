/** The cut corners of Shed's look. The class names are written out in full, because that is how Tailwind finds them. */

export const CUT_BOTTOM_LEFT = '[clip-path:polygon(0_0,100%_0,100%_100%,10px_100%,0_calc(100%-10px))]';
export const CUT_BOTTOM_RIGHT = '[clip-path:polygon(0_0,100%_0,100%_calc(100%-14px),calc(100%-14px)_100%,0_100%)]';
export const CUT_TOP_RIGHT = '[clip-path:polygon(0_0,calc(100%-14px)_0,100%_14px,100%_100%,0_100%)]';

/** For the small button in the text, which has a style sheet of its own. */
export const CUT_BOTTOM_LEFT_SHAPE = 'polygon(0 0, 100% 0, 100% 100%, 6px 100%, 0 calc(100% - 6px))';
