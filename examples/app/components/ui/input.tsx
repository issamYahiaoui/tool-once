// shadcn/ui Input, restyled as the shared text field.
import type * as React from 'react';
import { cn } from '@/lib/utils.ts';

export function Input({ className, ...props }: React.ComponentProps<'input'>) {
  return <input data-slot="input" className={cn('input min-w-0', className)} {...props} />;
}
