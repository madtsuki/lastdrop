// How a round goes, in three pictures and one warning. Shown on the front page and in the
// how-to-play dialog, so the two can never disagree.
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import palette from '../../data/palette.json';
import { Counter, Cup, Flask, HiddenCup } from './Art.tsx';
import { t, type StringKey } from './i18n.ts';

function FillArt() {
  return (
    <>
      <Cup x={78} y={30} seat="tide" level={0.55} />
      <g stroke={palette.alert} strokeWidth="5" strokeLinecap="round" fill="none">
        <path d="M196 96 V44 M180 60 L196 42 L212 60" />
        <path d="M40 44 V96 M24 80 L40 98 L56 80" opacity="0.6" />
      </g>
    </>
  );
}

function SetDownArt() {
  return (
    <>
      <g transform="translate(56 10) scale(0.7)">
        <Flask x={0} y={0} seat="tide" level={0.7} />
      </g>
      <Cup x={128} y={30} seat="tide" level={0.55} />
      <g stroke={palette.alert} strokeWidth="4" strokeLinecap="round">
        <path d="M46 134 H30 M50 122 L36 112 M110 134 H122" />
      </g>
    </>
  );
}

function RevealArt() {
  return (
    <>
      <Cup x={34} y={30} seat="tide" level={0.6} won />
      <Cup x={136} y={30} seat="ember" level={0.4} />
    </>
  );
}

function CatchArt() {
  return (
    <>
      <g transform="translate(22 10) scale(0.7)">
        <Flask x={0} y={0} seat="tide" level={0.1} />
      </g>
      <HiddenCup x={96} y={14} />
    </>
  );
}

const STEPS: Array<{ title: StringKey; body: StringKey; art: () => React.ReactNode }> = [
  { title: 'home.step1Title', body: 'home.step1Body', art: FillArt },
  { title: 'home.step2Title', body: 'home.step2Body', art: SetDownArt },
  { title: 'home.step3Title', body: 'home.step3Body', art: RevealArt },
];

function Picture(props: { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 250 160" className="w-full rounded-lg bg-background/60" aria-hidden>
      <Counter width={250} y={138} />
      {props.children}
    </svg>
  );
}

export function Steps(props: { compact?: boolean }) {
  return (
    <div className="grid gap-4">
      <ol
        className={
          props.compact === true ? 'grid gap-3 sm:grid-cols-3' : 'grid gap-4 md:grid-cols-3'
        }
      >
        {STEPS.map((step, index) => (
          <li key={step.title}>
            <Card className="lift h-full">
              <CardHeader>
                <Picture>
                  <step.art />
                </Picture>
                <CardTitle className="flex items-center gap-2 font-display text-lg">
                  <Badge className="size-7 rounded-full text-sm">{index + 1}</Badge>
                  {t(step.title)}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">{t(step.body)}</CardContent>
            </Card>
          </li>
        ))}
      </ol>
      <Card className="bg-ember/10 ring-ember/40">
        <CardContent className="flex items-center gap-4">
          <svg viewBox="0 0 210 150" className="hidden w-32 shrink-0 sm:block" aria-hidden>
            <Counter width={210} y={138} />
            <CatchArt />
          </svg>
          <div className="grid gap-1">
            <p className="font-display text-lg font-bold text-ember">{t('home.catchTitle')}</p>
            <p className="text-base">{t('home.catchBody')}</p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
