// shadcn/ui Button (default variant only; this page needs no others).
import type * as React from 'react';
import { cn } from '@/lib/utils.ts';

export function Button({ className, ...props }: React.ComponentProps<'button'>) {
  return (
    <button
      data-slot="button"
      className={cn(
        'inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow-xs transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        className,
      )}
      {...props}
    />
  );
}
