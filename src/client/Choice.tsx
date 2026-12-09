// A card you pick one of: the shape every "choose one" in the menus takes. It behaves as a radio
// group: one tab stop, and the arrow keys move the choice.
import type { KeyboardEvent, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

const NEXT_KEYS = new Set(['ArrowRight', 'ArrowDown']);
const PREVIOUS_KEYS = new Set(['ArrowLeft', 'ArrowUp']);

function onArrow(event: KeyboardEvent<HTMLDivElement>): void {
  const step = NEXT_KEYS.has(event.key) ? 1 : PREVIOUS_KEYS.has(event.key) ? -1 : 0;
  if (step === 0) {
    return;
  }
  const radios = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
  const current = radios.indexOf(document.activeElement as HTMLElement);
  if (current < 0) {
    return;
  }
  event.preventDefault();
  const next = radios[(current + step + radios.length) % radios.length];
  next.focus();
  next.click();
}

export function ChoiceGroup(props: { label: string; className?: string; children: ReactNode }) {
  return (
    <div
      role="radiogroup"
      aria-label={props.label}
      className={cn('grid gap-2', props.className)}
      onKeyDown={onArrow}
    >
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
      tabIndex={props.selected ? 0 : -1}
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
