// A round you can play on the front page: drag to fill, set down, see the rival's cup. It is
// the pitch and the tutorial at once. Nothing here touches the simulation.
import { ChevronsUp } from 'lucide-react';
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Counter, Cup, Flask, HiddenCup } from './Art.tsx';
import { mlNumber, t } from './i18n.ts';

const CUP_ML = 300;
const FLASK_ML = 1000;
const GRAIN_ML = 10;
const DRAG_PX = 180;

/** Sim units from millilitres, for the shared number formatter. */
const units = (millilitres: number): number => millilitres * 100;

function rivalPour(): number {
  // a toy round: the rival pours somewhere sensible. Cosmetic randomness, never the sim's.
  return 60 + GRAIN_ML * Math.floor(Math.random() * 19);
}

export function HeroDemo(props: { onPlay(): void }) {
  const [level, setLevel] = useState(0);
  const [rival, setRival] = useState<number | null>(null);
  const [touched, setTouched] = useState(false);
  const drag = useRef<{ id: number; y: number; level: number } | null>(null);
  const revealed = rival !== null;

  const move = (next: number): void => {
    if (!revealed) {
      setTouched(true);
      setLevel(Math.max(0, Math.min(CUP_ML, Math.round(next))));
    }
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (revealed || !event.isPrimary || event.button !== 0) {
      return;
    }
    drag.current = { id: event.pointerId, y: event.clientY, level };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const start = drag.current;
    if (start !== null && start.id === event.pointerId) {
      move(start.level + ((start.y - event.clientY) / DRAG_PX) * CUP_ML);
    }
  };
  const endDrag = (): void => {
    drag.current = null;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const steps: Record<string, number> = {
      ArrowUp: 5,
      ArrowRight: 5,
      ArrowDown: -5,
      ArrowLeft: -5,
      PageUp: 25,
      PageDown: -25,
    };
    const step = steps[event.key];
    if (step !== undefined) {
      event.preventDefault();
      move(level + step);
    }
  };

  const won = revealed && level > rival;
  const lost = revealed && level < rival;
  let headline = '';
  let cost = '';
  if (revealed) {
    const words = { mine: mlNumber(units(level)), theirs: mlNumber(units(rival)) };
    if (won) {
      headline = t('demo.win', words);
      cost = t('demo.winCost', { ...words, flask: mlNumber(units(FLASK_ML)) });
    } else if (lost && level === 0) {
      headline = t('demo.skip', words);
      cost = t('demo.skipCost');
    } else if (lost) {
      headline = t('demo.lose', words);
      cost = t('demo.loseCost', words);
    } else {
      headline = t('demo.tie');
      cost = t('demo.tieCost');
    }
  }

  return (
    <Card className="w-full max-w-md bg-card/80 backdrop-blur">
      <CardHeader>
        <CardTitle className="font-display text-xl">{t('demo.title')}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        <div
          role="slider"
          tabIndex={0}
          aria-label={t('demo.slider')}
          aria-valuemin={0}
          aria-valuemax={CUP_ML}
          aria-valuenow={level}
          aria-disabled={revealed}
          className="relative touch-none rounded-xl bg-background/60 select-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          style={{ cursor: revealed ? 'default' : 'ns-resize' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={onKeyDown}
        >
          <svg viewBox="0 0 420 250" className="w-full" aria-hidden>
            <Counter width={420} y={226} />
            <Flask x={20} y={44} seat="tide" level={(FLASK_ML - level) / FLASK_ML} />
            <Cup x={104} y={120} seat="tide" level={level / CUP_ML} won={won} />
            {revealed ? (
              <Cup x={232} y={120} seat="ember" level={rival / CUP_ML} won={lost} slow />
            ) : (
              <HiddenCup x={226} y={102} />
            )}
            <Flask
              x={336}
              y={44}
              seat="ember"
              level={revealed ? (FLASK_ML - rival) / FLASK_ML : 1}
            />
          </svg>
          {!touched && (
            <p className="nudge pointer-events-none absolute inset-x-0 top-3 flex items-center justify-center gap-1 text-sm font-semibold text-tide">
              <ChevronsUp className="size-5" aria-hidden />
              {t('demo.hint')}
            </p>
          )}
        </div>

        {revealed ? (
          <div
            className="pop grid min-h-60 content-between gap-3 sm:min-h-40"
            role="status"
            aria-live="polite"
          >
            <div>
              <p className="text-base font-semibold">{headline}</p>
              <p className="text-sm text-muted-foreground">{cost}</p>
            </div>
            <div className="flex gap-2">
              <Button className="cta h-11 flex-1 text-base" onClick={props.onPlay}>
                {t('demo.real')}
              </Button>
              <Button
                variant="outline"
                className="h-11"
                onClick={() => {
                  setRival(null);
                  setLevel(0);
                }}
              >
                {t('demo.again')}
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid min-h-60 content-between gap-3 sm:min-h-40">
            <p className="text-sm text-muted-foreground">{t('demo.blind')}</p>
            <div className="flex items-center gap-3">
              <div className="flex-1 tabular-nums">
                <p className="font-display text-3xl font-bold">
                  {t('demo.readout', { amount: mlNumber(units(level)) })}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t('demo.left', { amount: mlNumber(units(FLASK_ML - level)) })}
                </p>
              </div>
              <Button className="cta h-12 px-6 text-base" onClick={() => setRival(rivalPour())}>
                {t('hud.lock')}
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
