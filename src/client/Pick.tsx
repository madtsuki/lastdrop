// A labelled select: every menu choice in the game is one of these.
import { useId } from 'react';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export interface PickItem {
  value: string;
  label: string;
}

export function Pick(props: {
  label: string;
  value: string;
  items: PickItem[];
  /** True when a visible label sits elsewhere: this one is then for screen readers only. */
  hideLabel?: boolean;
  onChange(value: string): void;
}) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className={props.hideLabel === true ? 'sr-only' : undefined}>
        {props.label}
      </Label>
      <Select
        items={props.items}
        value={props.value}
        onValueChange={(value) => {
          if (typeof value === 'string') {
            props.onChange(value);
          }
        }}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {props.items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
