// The table: the Pixi stage with the page's controls around it. The whole stage is the drag
// surface, so the only buttons are set down, quit and report.
import { useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { GameAudio } from '../audio/audio.ts';
import { LevelInput } from '../input/input.ts';
import type { Referee } from '../net/referee.ts';
import { createStage } from '../render/scene.ts';
import { Game, type GameUi, type Mode } from './game.ts';
import { t, tCount } from './i18n.ts';
import type { Options } from './options.ts';

export interface Session {
  referee: Referee;
  mode: Mode;
  botId: string | null;
  /** Shown until the first round is ready: an online room waiting for its second player. */
  waiting: string;
  /** The room to invite a rival to, when online. */
  roomCode: string | null;
}

const EMPTY_UI: GameUi = { tip: '', turn: null, canSkip: false, handoff: null, result: null };

export function GameScreen(props: {
  session: Session;
  options: Options;
  audio: GameAudio;
  toast(text: string): void;
  onQuit(): void;
}) {
  const { session, options, audio, toast, onQuit } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [ui, setUi] = useState<GameUi>(EMPTY_UI);
  const [started, setStarted] = useState(false);
  const [debug, setDebug] = useState<string | null>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (wrap === null || canvas === null) {
      return;
    }
    let disposed = false;
    let cleanup = (): void => {};
    void (async () => {
      const resolution = Math.min(window.devicePixelRatio, 2);
      const stage = await createStage(canvas, wrap.clientWidth, wrap.clientHeight, resolution);
      if (disposed) {
        stage.app.destroy(false);
        return;
      }
      const input = new LevelInput();
      input.attach(window, wrap);
      const game = new Game({
        referee: session.referee,
        mode: session.mode,
        botId: session.botId,
        options,
        audio,
        input,
        app: stage.app,
        scene: stage.scene,
        wrap,
        onUi: setUi,
        toast,
      });
      gameRef.current = game;
      cleanup = () => {
        game.stop();
        input.dispose();
        stage.app.destroy(false);
        gameRef.current = null;
      };
      void game.run(() => setStarted(true));
    })();
    return () => {
      disposed = true;
      cleanup();
    };
    // one session is one mount: options are read live from the same object
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.code === 'F1') {
        event.preventDefault();
        setDebug((shown) => (shown === null ? (gameRef.current?.debugText() ?? '') : null));
      } else if (event.code === 'F8') {
        event.preventDefault();
        gameRef.current?.report();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (debug === null) {
      return;
    }
    const timer = setInterval(() => setDebug(gameRef.current?.debugText() ?? ''), 250);
    return () => clearInterval(timer);
  }, [debug === null]);

  const game = gameRef.current;
  const turn = ui.turn;
  return (
    <section className="relative flex h-full flex-col select-none">
      <div
        ref={wrapRef}
        className="relative min-h-0 flex-1 touch-none"
        style={{ cursor: turn !== null ? 'ns-resize' : 'default' }}
        onPointerDown={() => game?.skip()}
      >
        <canvas ref={canvasRef} className="absolute inset-0 size-full" />
        {ui.canSkip && (
          <p className="pointer-events-none absolute inset-x-0 bottom-2 text-center text-xs text-muted-foreground">
            {t('hud.continue')}
          </p>
        )}
      </div>

      <div className="grid gap-2 border-t bg-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <p
          className="min-h-5 text-center text-sm text-muted-foreground"
          role="status"
          aria-live="polite"
        >
          {ui.tip}
        </p>
        <div className="mx-auto flex w-full max-w-md items-center gap-3">
          <div className="flex flex-1 flex-col items-start gap-1 tabular-nums">
            <p className="text-xl font-semibold">
              {turn !== null ? t('hud.level', { amount: turn.level }) : '\u00a0'}
            </p>
            {turn !== null && (
              <Badge variant={turn.secondsLeft <= 3 ? 'destructive' : 'secondary'}>
                {tCount('hud.timeLeft', turn.secondsLeft)}
              </Badge>
            )}
          </div>
          <Button
            size="lg"
            className="h-12 px-8 text-base"
            disabled={turn === null}
            onClick={() => game?.lock()}
          >
            {t('hud.lock')}
          </Button>
        </div>
        <p className="hidden text-center text-xs text-muted-foreground md:block">{t('hud.keys')}</p>
        <div className="flex justify-center gap-2">
          <Button variant="ghost" size="sm" onClick={onQuit}>
            {t('hud.quit')}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => game?.report()}>
            {t('hud.report')}
          </Button>
        </div>
      </div>

      {!started && (
        <Overlay title={session.waiting}>
          {session.roomCode !== null && (
            <>
              <p className="font-mono text-5xl font-bold tracking-[0.3em]">{session.roomCode}</p>
              <Button
                variant="secondary"
                className="h-11"
                onClick={() => {
                  const link = `${window.location.origin}${window.location.pathname}?room=${session.roomCode}`;
                  void navigator.clipboard.writeText(link).then(() => toast(t('online.copied')));
                }}
              >
                {t('online.copy')}
              </Button>
            </>
          )}
          <Button variant="ghost" onClick={onQuit}>
            {t('setup.back')}
          </Button>
        </Overlay>
      )}

      {ui.handoff !== null && (
        <Overlay title={ui.handoff.title} description={ui.handoff.sub}>
          <Button className="h-12 px-6 text-base" onClick={() => game?.handoffReady()}>
            {ui.handoff.ready}
          </Button>
        </Overlay>
      )}

      {ui.result !== null && (
        <Overlay title={ui.result.title} description={ui.result.reason}>
          <p className="text-6xl font-bold tabular-nums">{ui.result.score}</p>
          <Badge variant="outline">{ui.result.rounds}</Badge>
          <p className="min-h-5 text-sm text-muted-foreground" role="status" aria-live="polite">
            {ui.result.status}
          </p>
          <div className="grid w-full gap-2">
            <Button
              className="h-12 text-base"
              disabled={!ui.result.canRematch}
              onClick={() => game?.rematch()}
            >
              {t('result.rematch')}
            </Button>
            {ui.result.hasLog && (
              <Button variant="outline" className="h-10" onClick={() => game?.saveLog()}>
                {t('result.saveLog')}
              </Button>
            )}
            <Button variant="ghost" className="h-10" onClick={onQuit}>
              {t('result.menu')}
            </Button>
          </div>
        </Overlay>
      )}

      {debug !== null && (
        <pre className="pointer-events-none absolute top-2 left-2 rounded bg-black/70 p-2 text-xs whitespace-pre-wrap text-green-300">
          {debug}
        </pre>
      )}
    </section>
  );
}

function Overlay(props: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/90 p-4 backdrop-blur-sm">
      <Card className="w-full max-w-sm text-center">
        <CardHeader>
          <CardTitle className="text-2xl text-balance">{props.title}</CardTitle>
          {props.description !== undefined && (
            <CardDescription className="text-base">{props.description}</CardDescription>
          )}
        </CardHeader>
        <CardContent className="flex flex-col items-center gap-4">{props.children}</CardContent>
      </Card>
    </div>
  );
}
