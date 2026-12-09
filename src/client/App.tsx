// The page around the table: menus, setup, the online lobby and options. Every word comes from
// the string table; every control is a shadcn component.
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { ArrowLeft, CircleHelp, Droplet, Settings } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { GameAudio } from '../audio/audio.ts';
import { OnlineReferee, OnlineRoom, defaultSocketUrl, type OnlineFailure } from '../net/online.ts';
import { buildWorld, tuningHash } from '../sim/world.ts';
import { botsData, tierIds, tuning } from './content.ts';
import type { Session } from './GameScreen.tsx';
import { Home } from './Home.tsx';
import {
  LOCALES,
  LOCALE_STORAGE_KEY,
  PSEUDO_LOCALE,
  currentLocale,
  isStringKey,
  setLocale,
  t,
  tId,
} from './i18n.ts';
import { LocalReferee } from './local.ts';
import { TEXT_SCALES, devicePid, loadOptions, saveOptions, type Options } from './options.ts';
import { HowToDialog, OptionsDialog } from './Dialogs.tsx';
import { RivalPicker } from './RivalPicker.tsx';
import { TablePicker } from './TablePicker.tsx';

type Screen = 'menu' | 'bot' | 'pass' | 'online';

// the table brings the renderer with it, so it loads when a match starts, not with the menu
const GameScreen = lazy(() =>
  import('./GameScreen.tsx').then((module) => ({ default: module.GameScreen })),
);

const TEXT_SCALE_KEYS = ['options.textNormal', 'options.textLarge', 'options.textLarger'] as const;
const CODE_LENGTH = 4;

function errorText(failure: OnlineFailure): string {
  const key = `error.${failure}`;
  return isStringKey(key) ? t(key) : t('error.generic');
}

export function App() {
  const [screen, setScreen] = useState<Screen>('menu');
  const [session, setSession] = useState<Session | null>(null);
  const [options, setOptions] = useState<Options>(loadOptions);
  const [howTo, setHowTo] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [table, setTable] = useState('counter');
  const [rival, setRival] = useState('rookie');
  const [skill, setSkill] = useState('silver');
  const [code, setCode] = useState('');
  const [status, setStatus] = useState('');
  const [connecting, setConnecting] = useState(false);
  const sessionCount = useRef(0);
  const [, setLocaleTick] = useState(0);
  const audio = useMemo(() => new GameAudio(), []);
  // the Game reads options live from one object, so it sees changes made mid-match
  const liveOptions = useRef(options);

  const change = (patch: Partial<Options>): void => {
    Object.assign(liveOptions.current, patch);
    saveOptions(liveOptions.current);
    setOptions({ ...liveOptions.current });
  };

  useEffect(() => {
    audio.setVolume(options.sound);
    // a percentage, so the browser's own text size setting still counts
    document.documentElement.style.fontSize = `${options.textScale * 100}%`;
  }, [audio, options.sound, options.textScale]);

  useEffect(() => {
    document.documentElement.lang = currentLocale();
    const room = new URLSearchParams(window.location.search).get('room');
    if (room !== null) {
      setCode(room.toUpperCase().slice(0, CODE_LENGTH));
      setScreen('online');
    }
  }, []);

  const chooseLanguage = (tag: string): void => {
    try {
      if (tag === '') {
        localStorage.removeItem(LOCALE_STORAGE_KEY);
      } else {
        localStorage.setItem(LOCALE_STORAGE_KEY, tag);
      }
    } catch {
      // the choice still holds for this visit
    }
    change({ language: tag });
    void setLocale(tag).then(() => {
      document.documentElement.lang = currentLocale();
      setLocaleTick((tick) => tick + 1);
    });
  };

  const quit = (): void => {
    setSession(null);
    setScreen('menu');
    setStatus('');
  };

  const startLocal = (bot: string | null): void => {
    audio.unlock();
    const referee = new LocalReferee({
      world: buildWorld(tuning, table),
      botsData,
      bot,
      pid: devicePid(),
    });
    setSession({
      referee,
      mode: bot === null ? 'pass' : 'bot',
      botId: bot === null ? null : rival,
      id: (sessionCount.current += 1),
      waiting: '',
      roomCode: null,
    });
  };

  const startOnline = async (request: { table: string } | { code: string }): Promise<void> => {
    if (connecting) {
      return;
    }
    audio.unlock();
    setConnecting(true);
    setStatus(t('online.connecting'));
    const room = new OnlineRoom(defaultSocketUrl(window.location), devicePid(), tuningHash(tuning));
    try {
      const info = await room.enter(request);
      room.onFailure = (failure) => {
        toast(errorText(failure));
        quit();
      };
      setStatus('');
      setSession({
        referee: new OnlineReferee(room, buildWorld(tuning, info.table), info.slot),
        mode: 'online',
        botId: null,
        id: (sessionCount.current += 1),
        waiting: t('online.waiting', { code: info.code }),
        roomCode: info.code,
      });
    } catch (failure) {
      room.close();
      setStatus(
        errorText(failure instanceof Error ? (failure.message as OnlineFailure) : 'connection'),
      );
    } finally {
      setConnecting(false);
    }
  };

  const title = (text: string) => (
    <div className="flex items-center gap-2 pt-6">
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('setup.back')}
        onClick={() => setScreen('menu')}
      >
        <ArrowLeft aria-hidden />
      </Button>
      <h1 className="display text-3xl sm:text-4xl">{text}</h1>
    </div>
  );
  const sectionTitle = (text: string) => <h2 className="font-display text-xl font-bold">{text}</h2>;

  return (
    <>
      <Toaster theme="dark" position="top-center" />
      {session !== null ? (
        <Suspense fallback={null}>
          <GameScreen
            key={session.id}
            session={session}
            options={liveOptions.current}
            audio={audio}
            toast={toast}
            onQuit={quit}
          />
        </Suspense>
      ) : (
        <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col px-4">
          <header className="flex items-center justify-between py-4">
            <Button
              variant="ghost"
              className="h-10 gap-2 px-2 font-display text-2xl font-extrabold tracking-tight"
              onClick={() => setScreen('menu')}
            >
              <Droplet className="size-6 text-primary" aria-hidden />
              {t('app.title')}
            </Button>
            <nav className="flex gap-1">
              <Button variant="ghost" aria-label={t('menu.howTo')} onClick={() => setHowTo(true)}>
                <CircleHelp aria-hidden />
                <span className="hidden sm:inline">{t('menu.howTo')}</span>
              </Button>
              <Button
                variant="ghost"
                aria-label={t('menu.options')}
                onClick={() => setOptionsOpen(true)}
              >
                <Settings aria-hidden />
                <span className="hidden sm:inline">{t('menu.options')}</span>
              </Button>
            </nav>
          </header>

          <main className="flex-1">
            {screen === 'menu' && (
              <Home
                onMode={setScreen}
                onRival={(id) => {
                  setRival(id);
                  setScreen('bot');
                }}
              />
            )}

            {screen === 'bot' && (
              <div className="grid gap-6">
                {title(t('setup.botTitle'))}
                <RivalPicker value={rival} onChange={setRival} />
                <section className="grid gap-2">
                  {sectionTitle(t('setup.skill'))}
                  <Tabs value={skill} onValueChange={(value) => setSkill(String(value))}>
                    <TabsList>
                      {tierIds.map((tier) => (
                        <TabsTrigger key={tier} value={tier} className="px-4">
                          {tId('tier', tier)}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                  {/* all three lines share one cell, so a longer one never moves the page */}
                  <div className="grid text-sm text-muted-foreground" aria-live="polite">
                    {tierIds.map((tier) => (
                      <p
                        key={tier}
                        className={
                          tier === skill
                            ? 'col-start-1 row-start-1'
                            : 'invisible col-start-1 row-start-1'
                        }
                        aria-hidden={tier !== skill}
                      >
                        {tId('tierBlurb', tier)}
                      </p>
                    ))}
                  </div>
                </section>
                <section className="grid gap-2">
                  {sectionTitle(t('setup.table'))}
                  <TablePicker value={table} onChange={setTable} />
                </section>
                <div className="sticky bottom-0 z-10 -mx-4 border-t bg-background/85 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
                  <Button
                    className="cta h-14 w-full text-lg md:w-80"
                    onClick={() => startLocal(`${rival}/${skill}`)}
                  >
                    {t('setup.startBot', { name: tId('bot', rival) })}
                  </Button>
                </div>
              </div>
            )}

            {screen === 'pass' && (
              <div className="grid gap-6">
                {title(t('setup.passTitle'))}
                <p className="max-w-prose text-muted-foreground">{t('setup.passNote')}</p>
                <section className="grid gap-2">
                  {sectionTitle(t('setup.table'))}
                  <TablePicker value={table} onChange={setTable} />
                </section>
                <div className="sticky bottom-0 z-10 -mx-4 border-t bg-background/85 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
                  <Button
                    className="cta h-14 w-full text-lg md:w-80"
                    onClick={() => startLocal(null)}
                  >
                    {t('setup.start')}
                  </Button>
                </div>
              </div>
            )}

            {screen === 'online' && (
              <div className="grid gap-6 pb-10">
                {title(t('online.title'))}
                <div className="grid gap-4 md:grid-cols-2 md:items-start">
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">{t('online.create')}</CardTitle>
                    </CardHeader>
                    <CardContent className="grid gap-4">
                      <TablePicker value={table} onChange={setTable} />
                      <Button
                        className="h-12 text-base"
                        disabled={connecting}
                        onClick={() => void startOnline({ table })}
                      >
                        {t('online.create')}
                      </Button>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">{t('online.join')}</CardTitle>
                    </CardHeader>
                    <CardContent className="grid gap-3">
                      <Label htmlFor="room-code">{t('online.codeLabel')}</Label>
                      <Input
                        id="room-code"
                        value={code}
                        maxLength={CODE_LENGTH}
                        autoComplete="off"
                        autoCapitalize="characters"
                        spellCheck={false}
                        className="h-14 text-center font-mono text-2xl tracking-[0.5em] uppercase"
                        onChange={(event) => setCode(event.target.value.toUpperCase())}
                      />
                      <Button
                        variant="secondary"
                        className="h-12 text-base"
                        disabled={connecting || code.length !== CODE_LENGTH}
                        onClick={() => void startOnline({ code })}
                      >
                        {t('online.join')}
                      </Button>
                    </CardContent>
                  </Card>
                </div>
                <p
                  className="min-h-5 text-sm text-muted-foreground"
                  role="status"
                  aria-live="polite"
                >
                  {status}
                </p>
              </div>
            )}
          </main>
        </div>
      )}

      <HowToDialog open={howTo} onOpenChange={setHowTo} />
      <OptionsDialog
        open={optionsOpen}
        onOpenChange={setOptionsOpen}
        options={options}
        onChange={change}
        onLanguage={chooseLanguage}
        onSoundTest={() => {
          audio.unlock();
          audio.event({ e: 'lock', cup: 0 });
        }}
      />
    </>
  );
}
