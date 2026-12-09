// How to play, and options. Both are dialogs over whatever page is showing.
import { Languages, Sparkles, Type, Vibrate, Volume2, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { LOCALES, PSEUDO_LOCALE, t, tId } from './i18n.ts';
import { TEXT_SCALES, type Options } from './options.ts';
import { Pick, type PickItem } from './Pick.tsx';
import { Steps } from './Steps.tsx';

const TEXT_SCALE_KEYS = ['options.textNormal', 'options.textLarge', 'options.textLarger'] as const;

export function HowToDialog(props: { open: boolean; onOpenChange(open: boolean): void }) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">{t('howto.title')}</DialogTitle>
          <DialogDescription className="text-base">{t('howto.goal')}</DialogDescription>
        </DialogHeader>
        <Steps compact />
        <p className="text-sm text-muted-foreground">{t('howto.dry')}</p>
        <DialogFooter>
          <Button className="h-11 px-6 text-base" onClick={() => props.onOpenChange(false)}>
            {t('howto.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One option: an icon, what it is, what it does, and its control. */
function Row(props: {
  icon: LucideIcon;
  label: string;
  help?: string;
  htmlFor?: string;
  stacked?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={props.stacked === true ? 'grid gap-3' : 'flex items-center gap-3'}>
      <div className="flex flex-1 items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
          <props.icon className="size-5" aria-hidden />
        </span>
        <div className="grid gap-0.5">
          <Label htmlFor={props.htmlFor} className="text-base">
            {props.label}
          </Label>
          {props.help !== undefined && (
            <p className="text-sm text-muted-foreground">{props.help}</p>
          )}
        </div>
      </div>
      {props.children}
    </div>
  );
}

export function OptionsDialog(props: {
  open: boolean;
  onOpenChange(open: boolean): void;
  options: Options;
  onChange(patch: Partial<Options>): void;
  onLanguage(tag: string): void;
  /** Play a sound, so a new volume can be heard. */
  onSoundTest(): void;
}) {
  const { options, onChange } = props;
  const percent = Math.round(options.sound * 100);
  const languages: PickItem[] = [
    { value: 'auto', label: t('options.languageAuto') },
    ...LOCALES.map((tag) => ({ value: tag, label: tId('lang', tag) })),
    ...(import.meta.env.DEV ? [{ value: PSEUDO_LOCALE, label: PSEUDO_LOCALE }] : []),
  ];
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">{t('options.title')}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-5">
          <Row icon={Volume2} label={t('options.sound')} help={t('options.soundHelp')} stacked>
            <div className="flex items-center gap-3">
              <Slider
                aria-label={t('options.sound')}
                min={0}
                max={100}
                step={5}
                value={percent}
                onValueChange={(value) =>
                  onChange({ sound: (Array.isArray(value) ? value[0] : value) / 100 })
                }
                onValueCommitted={props.onSoundTest}
              />
              <span className="w-12 text-right text-sm tabular-nums">
                {t('options.soundValue', { percent })}
              </span>
            </div>
          </Row>
          <Separator />
          <Row icon={Type} label={t('options.textSize')} help={t('options.textHelp')} stacked>
            <Tabs
              value={String(options.textScale)}
              onValueChange={(value) => onChange({ textScale: Number(value) })}
            >
              <TabsList className="w-full">
                {TEXT_SCALES.map((scale, index) => (
                  <TabsTrigger key={scale} value={String(scale)} style={{ fontSize: `${scale}em` }}>
                    {t(TEXT_SCALE_KEYS[index])}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </Row>
          <Separator />
          <Row
            icon={Sparkles}
            label={t('options.reduceMotion')}
            help={t('options.motionHelp')}
            htmlFor="opt-motion"
          >
            <Switch
              id="opt-motion"
              checked={options.reduceMotion === 'on'}
              onCheckedChange={(on) => onChange({ reduceMotion: on ? 'on' : 'off' })}
            />
          </Row>
          <Row
            icon={Vibrate}
            label={t('options.vibration')}
            help={t('options.vibrationHelp')}
            htmlFor="opt-vibration"
          >
            <Switch
              id="opt-vibration"
              checked={options.vibration}
              onCheckedChange={(on) => onChange({ vibration: on })}
            />
          </Row>
          <Separator />
          <Row icon={Languages} label={t('options.language')} stacked>
            <Pick
              label={t('options.language')}
              hideLabel
              value={options.language === '' ? 'auto' : options.language}
              items={languages}
              onChange={(tag) => props.onLanguage(tag === 'auto' ? '' : tag)}
            />
          </Row>
        </div>
        <DialogFooter>
          <Button className="h-11 px-6 text-base" onClick={() => props.onOpenChange(false)}>
            {t('options.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function QuitDialog(props: { open: boolean; onStay(): void; onLeave(): void }) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => !open && props.onStay()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">{t('quit.title')}</DialogTitle>
          <DialogDescription>{t('quit.body')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" className="h-10" onClick={props.onLeave}>
            {t('quit.leave')}
          </Button>
          <Button className="h-10" onClick={props.onStay}>
            {t('quit.stay')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
