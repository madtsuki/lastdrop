// The front page: what the game is, the three ways in, and how a round goes.
import { Bot, ExternalLink, Globe, Users, type LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { SIM_VERSION } from '../version.ts';
import { INSPIRATION_URL } from './content.ts';
import { t, type StringKey } from './i18n.ts';

export type ModeId = 'bot' | 'pass' | 'online';

const MODES: Array<{ id: ModeId; icon: LucideIcon; title: StringKey; body: StringKey }> = [
  { id: 'bot', icon: Bot, title: 'menu.playBot', body: 'home.botDesc' },
  { id: 'pass', icon: Users, title: 'menu.passPlay', body: 'home.passDesc' },
  { id: 'online', icon: Globe, title: 'menu.online', body: 'home.onlineDesc' },
];

const STEPS: Array<{ title: StringKey; body: StringKey }> = [
  { title: 'home.step1Title', body: 'home.step1Body' },
  { title: 'home.step2Title', body: 'home.step2Body' },
  { title: 'home.step3Title', body: 'home.step3Body' },
];

/** Two cups on a counter, one behind a screen: the whole game in a picture. */
function HeroArt() {
  return (
    <svg viewBox="0 0 420 260" className="w-full max-w-md" aria-hidden>
      <rect x="10" y="226" width="400" height="12" rx="4" fill="#3a2c20" />
      <rect x="46" y="70" width="64" height="156" rx="14" fill="#2f6fde" />
      <rect x="64" y="44" width="28" height="30" rx="5" fill="#1b3f85" />
      <rect x="46" y="150" width="64" height="76" rx="14" fill="#5aa2ff" opacity="0.55" />
      <circle cx="78" cy="120" r="13" fill="#f2ecdc" />
      <path d="M136 120 L148 226 L204 226 L216 120" fill="none" stroke="#dfe9f5" strokeWidth="5" />
      <path d="M143 170 L149 224 L203 224 L209 170 Z" fill="#5aa2ff" />
      <rect
        x="232"
        y="96"
        width="96"
        height="130"
        rx="10"
        fill="#24344f"
        stroke="#3d5378"
        strokeWidth="4"
      />
      <path
        d="M268 142a13 13 0 1 1 18 12c-5 3-6 6-6 12m0 14v2"
        fill="none"
        stroke="#9fb0c8"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <rect x="342" y="70" width="64" height="156" rx="14" fill="#ffb347" />
      <rect x="360" y="44" width="28" height="30" rx="5" fill="#a8641a" />
      <path d="M374 104 L390 134 L358 134 Z" fill="#f2ecdc" />
    </svg>
  );
}

export function Home(props: { onMode(mode: ModeId): void; onHowTo(): void }) {
  return (
    <>
      <section className="grid items-center gap-8 py-8 md:grid-cols-2 md:py-16">
        <div className="grid gap-5">
          <h1 className="text-4xl leading-tight font-bold tracking-tight text-balance md:text-5xl">
            {t('home.title')}
          </h1>
          <p className="text-lg text-muted-foreground text-pretty">{t('home.sub')}</p>
          <div className="flex flex-wrap gap-3">
            <Button className="h-12 px-6 text-base" onClick={() => props.onMode('bot')}>
              <Bot data-icon="inline-start" aria-hidden />
              {t('menu.playBot')}
            </Button>
            <Button variant="outline" className="h-12 px-6 text-base" onClick={props.onHowTo}>
              {t('menu.howTo')}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">{t('home.facts')}</p>
        </div>
        <div className="flex justify-center">
          <HeroArt />
        </div>
      </section>

      <section aria-labelledby="modes-title" className="grid gap-4 py-6">
        <h2 id="modes-title" className="text-2xl font-semibold">
          {t('home.modes')}
        </h2>
        <div className="grid gap-4 md:grid-cols-3">
          {MODES.map((mode) => (
            <Card key={mode.id}>
              <CardHeader>
                <mode.icon className="size-7 text-primary" aria-hidden />
                <CardTitle className="text-lg">{t(mode.title)}</CardTitle>
                <CardDescription className="text-sm">{t(mode.body)}</CardDescription>
              </CardHeader>
              <CardFooter className="mt-auto">
                <Button
                  variant={mode.id === 'bot' ? 'default' : 'secondary'}
                  className="h-10 w-full"
                  onClick={() => props.onMode(mode.id)}
                >
                  {t(mode.title)}
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      </section>

      <section aria-labelledby="how-title" className="grid gap-4 py-6">
        <h2 id="how-title" className="text-2xl font-semibold">
          {t('home.howTitle')}
        </h2>
        <ol className="grid gap-4 md:grid-cols-3">
          {STEPS.map((step, index) => (
            <li key={step.title}>
              <Card className="h-full">
                <CardHeader>
                  <Badge className="size-7 rounded-full text-sm">{index + 1}</Badge>
                  <CardTitle className="text-lg">{t(step.title)}</CardTitle>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground">{t(step.body)}</CardContent>
              </Card>
            </li>
          ))}
        </ol>
        <Card className="bg-primary/10 ring-primary/30">
          <CardHeader>
            <CardTitle className="text-lg">{t('home.catchTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="text-base">{t('home.catchBody')}</CardContent>
        </Card>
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
        <span>{t('home.version', { version: SIM_VERSION })}</span>
      </footer>
    </>
  );
}
