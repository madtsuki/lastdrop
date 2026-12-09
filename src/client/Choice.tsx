// A card you pick one of: the shape every "choose one" in the menus takes.
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

export function ChoiceGroup(props: { label: string; className?: string; children: ReactNode }) {
  return (
    <div role="radiogroup" aria-label={props.label} className={cn('grid gap-2', props.className)}>
      {props.children}
    </div>
  );
}

export function Choice(props: {
  selected: boolean;
  onSelect(): void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Button
      variant="outline"
      role="radio"
      aria-checked={props.selected}
      onClick={props.onSelect}
      className={cn(
        'h-auto flex-col items-stretch justify-start gap-1.5 p-3 text-left font-normal whitespace-normal',
        props.selected &&
          'border-primary bg-primary/10 ring-2 ring-primary/40 dark:border-primary dark:bg-primary/10',
        props.className,
      )}
    >
      {props.children}
    </Button>
  );
}
