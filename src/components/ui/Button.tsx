import type { ButtonHTMLAttributes } from 'react';
import { classNames } from '../../utils/classNames';
import { CUT_BOTTOM_LEFT } from './cutCorners';

const VARIANTS = {
    // The cut corner would cut off an outline around the button, so it is drawn inside.
    primary: `bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:-outline-offset-4 focus-visible:outline-primary-foreground ${CUT_BOTTOM_LEFT}`,
    outline: 'border border-border bg-card text-foreground hover:bg-muted focus-visible:outline-primary',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: keyof typeof VARIANTS;
}

export function Button({ variant = 'outline', className, ...props }: ButtonProps) {
    return (
        <button
            type="button"
            className={classNames(
                'inline-flex h-10 items-center gap-2 whitespace-nowrap px-3.5 text-sm font-bold transition-colors focus-visible:outline-2 disabled:opacity-50',
                VARIANTS[variant],
                className
            )}
            {...props}
        />
    );
}
