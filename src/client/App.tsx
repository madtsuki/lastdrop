// The page around the table: menus, setup, the online lobby and options. Every word comes from
// the string table; every control is a shadcn component.
import { useEffect, useMemo, useRef, useState } from 'react';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { GameAudio } from '../audio/audio.ts';
import { OnlineReferee, OnlineRoom, defaultSocketUrl, type OnlineFailure } from '../net/online.ts';
import { buildWorld, tuningHash } from '../sim/world.ts';
import { botsData, tierIds, tuning } from './content.ts';
import { GameScreen, type Session } from './GameScreen.tsx';
import { Home } from './Home.tsx';
import {
  LOCALES,
  LOCALE_STORAGE_KEY,
  PSEUDO_LOCALE,
  isStringKey,
  setLocale,
  t,
  tId,
} from './i18n.ts';
import { LocalReferee } from './local.ts';
import { TEXT_SCALES, devicePid, loadOptions, saveOptions, type Options } from './options.ts';
import { Pick, type PickItem } from './Pick.tsx';
import { RivalPicker } from './RivalPicker.tsx';
import { TablePicker } from './TablePicker.tsx';

type Screen = 'menu' | 'bot' | 'pass' | 'online';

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
    document.documentElement.style.fontSize = `${16 * options.textScale}px`;
  }, [audio, options.sound, options.textScale]);

  useEffect(() => {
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
      document.documentElement.lang = tag === '' ? navigator.language : tag;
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
      waiting: '',
      roomCode: null,
    });
  };

  const startOnline = async (request: { table: string } | { code: string }): Promise<void> => {
    audio.unlock();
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
        waiting: t('online.waiting', { code: info.code }),
        roomCode: info.code,
      });
    } catch (failure) {
      room.close();
      setStatus(errorText(typeof failure === 'string' ? (failure as OnlineFailure) : 'connection'));
    }
  };

  const languages: PickItem[] = [
    { value: 'auto', label: t('options.languageAuto') },
    ...LOCALES.map((tag) => ({ value: tag, label: tId('lang', tag) })),
    ...(import.meta.env.DEV ? [{ value: PSEUDO_LOCALE, label: PSEUDO_LOCALE }] : []),
  ];
  const textScales: PickItem[] = TEXT_SCALES.map((scale, index) => ({
    value: String(scale),
    label: t(TEXT_SCALE_KEYS[index]),
  }));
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
      <h1 className="text-2xl font-bold tracking-tight">{text}</h1>
    </div>
  );
  const sectionTitle = (text: string) => <h2 className="text-lg font-semibold">{text}</h2>;

  return (
    <>
      <Toaster theme="dark" position="top-center" />
      {session !== null ? (
        <GameScreen
          session={session}
          options={liveOptions.current}
          audio={audio}
          toast={toast}
          onQuit={quit}
        />
      ) : (
        <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col px-4">
          <header className="flex items-center justify-between py-4">
            <Button
              variant="ghost"
              className="h-10 gap-2 px-2 text-xl font-bold tracking-tight"
              onClick={() => setScreen('menu')}
            >
              <Droplet className="size-6 text-primary" aria-hidden />
              {t('app.title')}
            </Button>
            <nav className="flex gap-1">
              <Button variant="ghost" onClick={() => setHowTo(true)}>
                <CircleHelp data-icon="inline-start" aria-hidden />
                {t('menu.howTo')}
              </Button>
              <Button variant="ghost" onClick={() => setOptionsOpen(true)}>
                <Settings data-icon="inline-start" aria-hidden />
                {t('menu.options')}
              </Button>
            </nav>
          </header>

          <main className="flex-1 pb-10">
            {screen === 'menu' && <Home onMode={setScreen} onHowTo={() => setHowTo(true)} />}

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
                    {tierIds.map((tier) => (
                      <TabsContent
                        key={tier}
                        value={tier}
                        className="text-sm text-muted-foreground"
                      >
                        {tId('tierBlurb', tier)}
                      </TabsContent>
                    ))}
                  </Tabs>
                </section>
                <section className="grid gap-2">
                  {sectionTitle(t('setup.table'))}
                  <TablePicker value={table} onChange={setTable} />
                </section>
                <Button
                  className="h-12 text-base md:w-72"
                  onClick={() => startLocal(`${rival}/${skill}`)}
                >
                  {t('setup.startBot', { name: tId('bot', rival) })}
                </Button>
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
                <Button className="h-12 text-base md:w-72" onClick={() => startLocal(null)}>
                  {t('setup.start')}
                </Button>
              </div>
            )}

            {screen === 'online' && (
              <div className="grid gap-6">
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
                        disabled={code.length !== CODE_LENGTH}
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

      <Dialog open={howTo} onOpenChange={setHowTo}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('howto.title')}</DialogTitle>
          </DialogHeader>
          <ul className="list-disc space-y-2 pl-5 text-sm">
            <li>{t('howto.goal')}</li>
            <li>{t('howto.round')}</li>
            <li>{t('howto.flask')}</li>
            <li>{t('howto.dry')}</li>
          </ul>
          <DialogFooter>
            <Button onClick={() => setHowTo(false)}>{t('howto.close')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={optionsOpen} onOpenChange={setOptionsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('options.title')}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            <Pick
              label={t('options.language')}
              value={options.language === '' ? 'auto' : options.language}
              items={languages}
              onChange={(tag) => chooseLanguage(tag === 'auto' ? '' : tag)}
            />
            <div className="grid gap-2">
              <Label>{t('options.sound')}</Label>
              <Slider
                aria-label={t('options.sound')}
                min={0}
                max={100}
                step={5}
                value={Math.round(options.sound * 100)}
                onValueChange={(value) =>
                  change({ sound: (Array.isArray(value) ? value[0] : value) / 100 })
                }
              />
            </div>
            <Pick
              label={t('options.textSize')}
              value={String(options.textScale)}
              items={textScales}
              onChange={(scale) => change({ textScale: Number(scale) })}
            />
            <div className="flex items-center justify-between">
              <Label htmlFor="opt-motion">{t('options.reduceMotion')}</Label>
              <Switch
                id="opt-motion"
                checked={options.reduceMotion === 'on'}
                onCheckedChange={(on) => change({ reduceMotion: on ? 'on' : 'off' })}
              />
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="opt-vibration">{t('options.vibration')}</Label>
              <Switch
                id="opt-vibration"
                checked={options.vibration}
                onCheckedChange={(on) => change({ vibration: on })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={() => setOptionsOpen(false)}>{t('options.close')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
