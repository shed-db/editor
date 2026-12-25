import type { ButtonHTMLAttributes } from 'react';
import { classNames } from '../../utils/classNames';

const VARIANTS = {
    primary: 'bg-primary text-primary-foreground hover:bg-primary/90',
    outline: 'border border-border bg-card text-foreground hover:bg-muted',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: keyof typeof VARIANTS;
}

export function Button({ variant = 'outline', className, ...props }: ButtonProps) {
    return (
        <button
            type="button"
            className={classNames(
                'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50',
                VARIANTS[variant],
                className
            )}
            {...props}
        />
    );
}
