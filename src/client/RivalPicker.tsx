// Choosing a rival: who it is, how it pours, how hard it is, and how to beat it.
import {
  Crosshair,
  Dices,
  Feather,
  Flag,
  PiggyBank,
  Shield,
  Sprout,
  Timer,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import { Choice, ChoiceGroup } from './Choice.tsx';
import { rivals, type Rival } from './content.ts';
import { t, tId } from './i18n.ts';

export const RIVAL_ICONS: Record<string, LucideIcon> = {
  rookie: Sprout,
  plunger: Dices,
  metronome: Timer,
  sprinter: Zap,
  closer: Flag,
  miser: PiggyBank,
  shark: Crosshair,
  magpie: Feather,
  warden: Shield,
};

const TRAITS = ['bold', 'patient', 'reads'] as const;

export function ThreatBadge(props: { threat: number }) {
  const variant = props.threat >= 3 ? 'destructive' : props.threat === 2 ? 'secondary' : 'outline';
  return <Badge variant={variant}>{tId('threat', String(props.threat))}</Badge>;
}

function RivalDetail(props: { rival: Rival }) {
  const { rival } = props;
  const Icon = RIVAL_ICONS[rival.id] ?? Sprout;
  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center gap-3">
          <span className="flex size-12 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <Icon className="size-6" aria-hidden />
          </span>
          <div className="grid gap-1">
            <CardTitle className="font-display text-2xl">{tId('bot', rival.id)}</CardTitle>
            <div className="flex flex-wrap gap-1.5">
              <Badge variant="outline">{tId('role', rival.role)}</Badge>
              <ThreatBadge threat={rival.threat} />
            </div>
          </div>
        </div>
        <CardDescription className="text-base">{tId('botBlurb', rival.id)}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-3">
          {TRAITS.map((trait) => (
            <Progress
              key={trait}
              value={rival[trait] * 20}
              aria-valuetext={t('trait.value', { value: rival[trait] })}
            >
              <span className="text-sm font-medium">{tId('trait', trait)}</span>
              <span className="ml-auto text-sm text-muted-foreground tabular-nums">
                {t('trait.value', { value: rival[trait] })}
              </span>
            </Progress>
          ))}
        </div>
        <div className="rounded-lg bg-muted/50 p-3">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            {t('setup.howToBeat')}
          </p>
          <p className="mt-1 text-sm">{tId('botTip', rival.id)}</p>
        </div>
      </CardContent>
    </Card>
  );
}

export function RivalPicker(props: { value: string; onChange(id: string): void }) {
  const chosen = rivals.find((rival) => rival.id === props.value) ?? rivals[0];
  return (
    <div className="grid gap-4 md:grid-cols-[1fr_20rem] md:items-start">
      <ChoiceGroup label={t('setup.rival')} className="grid-cols-2 sm:grid-cols-3">
        {rivals.map((rival) => {
          const Icon = RIVAL_ICONS[rival.id] ?? Sprout;
          return (
            <Choice
              key={rival.id}
              selected={rival.id === chosen.id}
              onSelect={() => props.onChange(rival.id)}
            >
              <span className="flex items-center gap-2">
                <Icon className="size-5 text-primary" aria-hidden />
                <span className="text-base font-semibold">{tId('bot', rival.id)}</span>
              </span>
              <span className="text-xs text-muted-foreground">{tId('role', rival.role)}</span>
              <span>
                <ThreatBadge threat={rival.threat} />
              </span>
            </Choice>
          );
        })}
      </ChoiceGroup>
      {/* Every rival's card sits in the same cell and only the chosen one shows, so the pane
          is always as tall as the longest and nothing below it moves when the choice changes. */}
      <div className="grid" aria-live="polite">
        {rivals.map((rival) => (
          <div
            key={rival.id}
            className={cn('col-start-1 row-start-1', rival.id !== chosen.id && 'invisible')}
            aria-hidden={rival.id !== chosen.id}
          >
            <RivalDetail rival={rival} />
          </div>
        ))}
      </div>
    </div>
  );
}
