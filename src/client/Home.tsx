// The front page: a round you can play straight away, the three ways in, the rivals, and how
// a round goes.
import { ArrowRight, Bot, ExternalLink, Globe, Users, type LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { APP_VERSION } from '../version.ts';
import { INSPIRATION_URL, rivals } from './content.ts';
import { HeroDemo } from './HeroDemo.tsx';
import { t, tId, type StringKey } from './i18n.ts';
import { RIVAL_ICONS, ThreatBadge } from './RivalPicker.tsx';
import { Steps } from './Steps.tsx';

export type ModeId = 'bot' | 'pass' | 'online';

const MODES: Array<{
  id: ModeId;
  icon: LucideIcon;
  title: StringKey;
  body: StringKey;
  tile: string;
}> = [
  {
    id: 'bot',
    icon: Bot,
    title: 'menu.playBot',
    body: 'home.botDesc',
    tile: 'bg-tide/20 text-tide',
  },
  {
    id: 'pass',
    icon: Users,
    title: 'menu.passPlay',
    body: 'home.passDesc',
    tile: 'bg-ember/20 text-ember',
  },
  {
    id: 'online',
    icon: Globe,
    title: 'menu.online',
    body: 'home.onlineDesc',
    tile: 'bg-foreground/10 text-foreground',
  },
];

export function Home(props: { onMode(mode: ModeId): void; onRival(id: string): void }) {
  return (
    <>
      <section className="grid items-center gap-10 py-8 md:grid-cols-[1.1fr_1fr] md:py-14">
        <div className="grid gap-6">
          <Badge variant="outline" className="h-7 px-3 text-sm">
            {t('home.kicker')}
          </Badge>
          <h1 className="display text-5xl sm:text-6xl">{t('home.title')}</h1>
          <p className="max-w-prose text-lg text-muted-foreground text-pretty">{t('home.sub')}</p>
          <div className="flex flex-wrap gap-3">
            <Button className="cta h-14 px-7 text-lg" onClick={() => props.onMode('bot')}>
              <Bot className="size-5" aria-hidden />
              {t('menu.playBot')}
            </Button>
            <Button
              variant="outline"
              className="h-14 px-6 text-lg"
              onClick={() => props.onMode('online')}
            >
              <Globe className="size-5" aria-hidden />
              {t('home.playFriend')}
            </Button>
          </div>
        </div>
        <div className="flex justify-center md:justify-end">
          <HeroDemo onPlay={() => props.onMode('bot')} />
        </div>
      </section>

      <section aria-labelledby="modes-title" className="grid gap-5 py-8">
        <h2 id="modes-title" className="display text-3xl sm:text-4xl">
          {t('home.modes')}
        </h2>
        <div className="grid gap-4 md:grid-cols-3">
          {MODES.map((mode) => (
            <Card key={mode.id} className="lift">
              <CardHeader>
                <span
                  className={`flex size-14 items-center justify-center rounded-2xl ${mode.tile}`}
                >
                  <mode.icon className="size-7" aria-hidden />
                </span>
                <CardTitle className="font-display text-xl">{t(mode.title)}</CardTitle>
                <CardDescription className="text-sm">{t(mode.body)}</CardDescription>
              </CardHeader>
              <CardFooter className="mt-auto">
                <Button
                  variant={mode.id === 'bot' ? 'default' : 'secondary'}
                  className="h-11 w-full text-base"
                  onClick={() => props.onMode(mode.id)}
                >
                  {t(mode.title)}
                  <ArrowRight aria-hidden />
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      </section>

      <section aria-labelledby="rivals-title" className="grid gap-5 py-8">
        <div className="grid gap-1">
          <h2 id="rivals-title" className="display text-3xl sm:text-4xl">
            {t('home.rivalsTitle')}
          </h2>
          <p className="text-muted-foreground">{t('home.rivalsSub')}</p>
        </div>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-9">
          {rivals.map((rival) => {
            const Icon = RIVAL_ICONS[rival.id];
            return (
              <li key={rival.id}>
                <Button
                  variant="outline"
                  className="lift h-auto w-full flex-col gap-2 p-3 whitespace-normal"
                  onClick={() => props.onRival(rival.id)}
                >
                  <span className="flex size-12 items-center justify-center rounded-full bg-primary/15 text-primary">
                    <Icon className="size-6" aria-hidden />
                  </span>
                  <span className="font-display text-base font-bold">{tId('bot', rival.id)}</span>
                  <ThreatBadge threat={rival.threat} />
                </Button>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="how-title" className="grid gap-5 py-8">
        <h2 id="how-title" className="display text-3xl sm:text-4xl">
          {t('home.howTitle')}
        </h2>
        <Steps />
        <p className="max-w-prose text-sm text-muted-foreground text-pretty">{t('home.aka')}</p>
      </section>

      <Separator className="mt-6" />
      <footer className="flex flex-wrap items-center justify-between gap-2 py-6 text-sm text-muted-foreground">
        <Button
          variant="link"
          className="h-auto p-0"
          nativeButton={false}
          render={<a href={INSPIRATION_URL} target="_blank" rel="noopener" />}
        >
          {t('home.inspired')}
          <ExternalLink data-icon="inline-end" aria-hidden />
        </Button>
        <span>{t('home.version', { version: APP_VERSION })}</span>
      </footer>
      <p className="pb-6 text-xs text-muted-foreground">{t('home.akaNote')}</p>
    </>
  );
}
