// shadcn/ui Button, restyled as the shared pill button (default variant only).
import type * as React from 'react';
import { cn } from '@/lib/utils.ts';

export function Button({ className, ...props }: React.ComponentProps<'button'>) {
  return <button data-slot="button" className={cn('btn', className)} {...props} />;
}
