// One match on screen: a seat's private turn in real time, the wait, the reveal and the result.
// It talks to a Referee and never to a simulation of the whole match, so the same code runs
// against a bot, across a passed device and online. It knows nothing about the page: what the
// page should show goes out through `onUi`.
import type { GameAudio } from '../audio/audio.ts';
import { pourFeedback, withinEarshot } from '../audio/feedback.ts';
import type { LevelInput } from '../input/input.ts';
import type { InputChange } from '../net/authority.ts';
import type { Referee, RefereeNotice, SeatUpdate } from '../net/referee.ts';
import { PourRecorder } from '../net/seat.ts';
import type { Scene } from '../render/scene.ts';
import { maskToText } from '../sim/bits.ts';
import type { SlotView, ViewEvent } from '../sim/observe.ts';
import type { Application } from 'pixi.js';
import { mlNumber, t, tCount, tId, type StringKey } from './i18n.ts';
import { downloadLog } from './logs.ts';
import { motionReduced, saveOptions, type Options } from './options.ts';
import {
  buildScene,
  headerText,
  hiddenFacts,
  ownFacts,
  type SceneWords,
  type SeatFacts,
} from './present.ts';

export type Mode = 'bot' | 'pass' | 'online';

export interface TurnUi {
  /** Millilitres in the cup right now. */
  level: number;
  secondsLeft: number;
}

export interface ResultUi {
  title: string;
  score: string;
  reason: string;
  rounds: string;
  status: string;
  canRematch: boolean;
  hasLog: boolean;
}

/** Everything the page shows around the stage. */
export interface GameUi {
  tip: string;
  /** Set while this device's seat is filling its cup. */
  turn: TurnUi | null;
  /** True while a banner can be tapped past. */
  canSkip: boolean;
  /** What just happened, in words: the table is a canvas, so this is what a screen reader hears. */
  announce: string;
  handoff: { title: string; sub: string; ready: string } | null;
  result: ResultUi | null;
}

export interface GameSetup {
  referee: Referee;
  mode: Mode;
  /** The bot's personality id when playing a bot. */
  botId: string | null;
  options: Options;
  audio: GameAudio;
  input: LevelInput;
  app: Application;
  scene: Scene;
  /** The element the stage fills. */
  wrap: HTMLElement;
  onUi(ui: GameUi): void;
  toast(text: string): void;
}

type Reveal = Extract<ViewEvent, { e: 'reveal' }>;

const TICK_MS = 1000 / 60;
const INTRO_MS = 800;
const SUSPENSE_MS = 900;
const FILL_IN_MS = 750;
const RESULT_MS = 2000;
const ALERT_MS = 1700;
const LOW_FLASK_PCT = 15;
const PUMP_INTERVAL_MS = 200;
/** How long the table keeps drawing after it last changed, so easing can finish. */
const SETTLE_MS = 2000;
const CLOCK_SECONDS = 3;
/** How long a flask stays tilted after the cup last rose. */
const TILT_HOLD_TICKS = 10;

const BLANK_WORDS: SceneWords = { header: '', timer: null, banner: '', bannerSub: '' };

function blankFacts(seat: number): SeatFacts {
  return {
    seat,
    name: '',
    wins: 0,
    flask: null,
    cup: null,
    cupApprox: false,
    pouring: false,
    locked: false,
    easeCup: false,
    roundWinner: false,
  };
}

function findEvent<Kind extends ViewEvent['e']>(
  events: readonly ViewEvent[],
  kind: Kind,
): Extract<ViewEvent, { e: Kind }> | undefined {
  return events.find((event): event is Extract<ViewEvent, { e: Kind }> => event.e === kind);
}

export class Game {
  private readonly setup: GameSetup;
  private facts: [SeatFacts, SeatFacts] = [blankFacts(0), blankFacts(1)];
  private words: SceneWords = { ...BLANK_WORDS };
  private ui: GameUi = {
    tip: '',
    turn: null,
    canSkip: false,
    announce: '',
    handoff: null,
    result: null,
  };
  private recorder: PourRecorder | null = null;
  private lastMask = 0;
  private cancelled = false;
  private lastFrame = 0;
  private frameHandle = 0;
  private drawnKey = '';
  private changedAt = 0;
  private skipPause: (() => void) | null = null;
  private handoffDone: (() => void) | null = null;
  private rematchWanted: (() => void) | null = null;

  constructor(setup: GameSetup) {
    this.setup = setup;
    setup.referee.onNotice = (notice) => this.onNotice(notice);
  }

  /** Play matches until the player quits. `onStarted` fires when the first round is ready. */
  async run(onStarted: () => void): Promise<void> {
    let first = true;
    while (!this.cancelled) {
      const updates = await this.setup.referee.next();
      if (this.cancelled) {
        return;
      }
      if (first) {
        first = false;
        onStarted();
        this.startFrames();
      }
      this.show({ result: null });
      const last = await this.playMatch(updates);
      if (this.cancelled || last === null) {
        return;
      }
      this.showResult(last);
      await new Promise<void>((resolve) => {
        this.rematchWanted = resolve;
      });
      this.rematchWanted = null;
      if (this.cancelled) {
        return;
      }
      if (this.ui.result !== null) {
        const status = this.setup.mode === 'online' ? t('online.rematchWaiting') : '';
        this.show({ result: { ...this.ui.result, canRematch: false, status } });
      }
      this.setup.referee.rematch();
    }
  }

  /** Stop everything: the player quit or the connection went. */
  stop(): void {
    this.cancelled = true;
    cancelAnimationFrame(this.frameHandle);
    this.setup.audio.hush();
    this.setup.input.end();
    this.setup.referee.close();
    this.skipPause?.();
    this.handoffDone?.();
    this.rematchWanted?.();
  }

  /** The on-screen set-down button. */
  lock(): void {
    this.setup.input.pressLock();
  }

  /** Tap past a banner that allows it. */
  skip(): void {
    if (this.ui.canSkip) {
      this.skipPause?.();
    }
  }

  /** The next player has the device and is ready. */
  handoffReady(): void {
    this.setup.audio.unlock();
    this.handoffDone?.();
  }

  /** Ask for another match. */
  rematch(): void {
    this.rematchWanted?.();
  }

  /** Offer the finished match's log as a file. */
  saveLog(): void {
    const log = this.setup.referee.log();
    if (log !== null) {
      downloadLog(log, 'lastdrop-match.ndjson');
    }
  }

  /** Report a problem: a marker goes into the match log at this point. */
  report(): void {
    this.setup.referee.report(this.setup.referee.seats[0]);
    this.setup.toast(t('report.saved'));
  }

  /** The debug overlay's text. Not player-facing, so not translated. */
  debugText(): string {
    const recorder = this.recorder;
    const pour =
      recorder === null
        ? ''
        : `\nturn tick ${recorder.tick}  cup ${recorder.cup}  flask ${recorder.flask}`;
    return `${this.setup.referee.debug()}\nmask ${maskToText(this.lastMask)}${pour}`;
  }

  private get world() {
    return this.setup.referee.world;
  }

  /** True when another player may be within earshot, so nothing may give a pour away. */
  private get discreet(): boolean {
    return withinEarshot(this.setup.mode);
  }

  private show(change: Partial<GameUi>): void {
    this.ui = { ...this.ui, ...change };
    this.setup.onUi(this.ui);
  }

  private nameOf(seat: number, viewerSeat: number): string {
    if (this.setup.mode === 'pass') {
      return t(seat === 0 ? 'scene.player1' : 'scene.player2');
    }
    if (seat === viewerSeat) {
      return t('scene.you');
    }
    return this.setup.botId === null ? t('scene.rival') : tId('bot', this.setup.botId);
  }

  /** Wait, less with reduced motion. A skippable wait ends early on a tap. */
  private pause(milliseconds: number, skippable: boolean): Promise<void> {
    const scaled = motionReduced(this.setup.options) ? milliseconds * 0.6 : milliseconds;
    this.show({ canSkip: skippable });
    return new Promise((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        this.skipPause = null;
        if (skippable) {
          this.show({ canSkip: false });
        }
        resolve();
      };
      const timer = setTimeout(done, scaled);
      this.skipPause = done;
    });
  }

  private vibrate(milliseconds: number): void {
    if (this.setup.options.vibration && typeof navigator.vibrate === 'function') {
      navigator.vibrate(milliseconds);
    }
  }

  private startFrames(): void {
    const frame = (now: number): void => {
      if (this.cancelled) {
        return;
      }
      const deltaSeconds = this.lastFrame === 0 ? 0 : Math.min(0.1, (now - this.lastFrame) / 1000);
      this.lastFrame = now;
      const width = this.setup.wrap.clientWidth;
      const height = this.setup.wrap.clientHeight;
      const renderer = this.setup.app.renderer;
      if (width > 0 && height > 0) {
        const sized =
          renderer.width / renderer.resolution === width &&
          renderer.height / renderer.resolution === height;
        if (!sized) {
          renderer.resize(width, height);
        }
        // Drawing rebuilds every shape, so a table that has stopped changing stops being drawn:
        // a result or hand-off screen left open costs nothing.
        const model = buildScene(this.world, this.facts, this.words);
        const key = `${width}x${height}x${this.setup.options.textScale}${JSON.stringify(model)}`;
        if (key !== this.drawnKey) {
          this.drawnKey = key;
          this.changedAt = now;
        }
        if (now - this.changedAt > SETTLE_MS) {
          this.frameHandle = requestAnimationFrame(frame);
          return;
        }
        this.setup.scene.draw(model, width, height, {
          deltaSeconds,
          settle: motionReduced(this.setup.options),
          textScale: this.setup.options.textScale,
        });
        this.setup.app.render();
      }
      this.frameHandle = requestAnimationFrame(frame);
    };
    this.frameHandle = requestAnimationFrame(frame);
  }

  /** Play one match from its first update. Returns the final update, or null if cancelled. */
  private async playMatch(
    firstUpdates: Record<number, SeatUpdate>,
  ): Promise<Record<number, SeatUpdate> | null> {
    let updates = firstUpdates;
    for (;;) {
      const over = await this.presentUpdate(updates);
      if (this.cancelled) {
        return null;
      }
      if (over) {
        return updates;
      }
      for (const slot of this.setup.referee.seats) {
        const view = updates[slot].view;
        if (view.me.flask === 0) {
          // an empty flask has nothing to pour, and the referee does not wait for it
          continue;
        }
        if (this.setup.mode === 'pass') {
          await this.handoff(slot);
        }
        await this.intro(slot, view);
        const changes = await this.turn(slot, view);
        if (this.cancelled) {
          return null;
        }
        this.setup.referee.submit(slot, changes);
      }
      this.show({ tip: this.setup.mode === 'online' ? t('hud.waiting') : '' });
      updates = await this.setup.referee.next();
      if (this.cancelled) {
        return null;
      }
    }
  }

  /** Show what an update brought: the reveal of the last round, an alert, the end. */
  private async presentUpdate(updates: Record<number, SeatUpdate>): Promise<boolean> {
    const viewer = this.setup.referee.seats[0];
    const update = updates[viewer];
    const reveal = findEvent(update.events, 'reveal');
    if (reveal !== undefined) {
      await this.showReveal(updates, reveal);
    }
    const matchPoint = findEvent(update.events, 'match_point');
    if (matchPoint !== undefined && !this.cancelled) {
      await this.showMatchPoint(update.view, matchPoint.who);
    }
    const win = findEvent(update.events, 'win');
    if (win !== undefined && !this.cancelled) {
      this.setup.audio.event(this.setup.mode === 'pass' ? { ...win, who: 'me' } : win);
    }
    return update.view.winner !== null;
  }

  /**
   * The reveal, in three beats: a roll with the cups still hidden, the cups filling in, then
   * the result. The first two take the same time whatever was poured.
   */
  private async showReveal(updates: Record<number, SeatUpdate>, reveal: Reveal): Promise<void> {
    const viewer = this.setup.referee.seats[0];
    const view = updates[viewer].view;
    const shared = this.setup.mode === 'pass';
    const mine = ownFacts(view, this.nameOf(viewer, viewer));
    const theirs = hiddenFacts(view, this.nameOf(1 - viewer, viewer));
    // the score moves with the result, not before it
    mine.wins -= reveal.winner === 'me' ? 1 : 0;
    theirs.wins -= reveal.winner === 'opp' ? 1 : 0;
    mine.locked = false;
    mine.cup = shared ? null : reveal.mine;
    if (shared) {
      // one shared screen: both cups are judged by eye and neither flask is shown
      mine.flask = null;
      mine.cupApprox = true;
    }
    this.facts = [mine, theirs];
    this.words = {
      header: headerText(reveal.round, this.world),
      timer: null,
      banner: t('banner.suspense'),
      bannerSub: '',
    };
    this.show({ tip: '', turn: null });
    this.setup.audio.drumroll();
    await this.pause(SUSPENSE_MS, false);
    if (this.cancelled) {
      return;
    }

    const otherReveal = findEvent(updates[1 - viewer]?.events ?? [], 'reveal');
    const mineShown = shared ? (otherReveal?.oppShown ?? reveal.mine) : reveal.mine;
    this.facts = [
      { ...mine, cup: mineShown, easeCup: shared },
      { ...theirs, cup: reveal.oppShown, easeCup: true },
    ];
    await this.pause(FILL_IN_MS, false);
    if (this.cancelled) {
      return;
    }

    let banner = t(
      reveal.winner === 'me'
        ? 'banner.roundWon'
        : reveal.winner === 'opp'
          ? 'banner.roundLost'
          : 'banner.roundTie',
    );
    let sub = t('banner.margin', { mine: mlNumber(mineShown), theirs: mlNumber(reveal.oppShown) });
    if (shared) {
      sub = t('banner.marginBoth', {
        first: mlNumber(mineShown),
        second: mlNumber(reveal.oppShown),
      });
      if (reveal.winner !== 'tie') {
        const winnerSeat = reveal.winner === 'me' ? viewer : 1 - viewer;
        banner = t('banner.roundPlayer', { name: this.nameOf(winnerSeat, viewer) });
      }
    }
    this.facts[0] = {
      ...this.facts[0],
      wins: view.me.wins,
      roundWinner: reveal.winner === 'me',
    };
    this.facts[1] = {
      ...this.facts[1],
      wins: view.opp.wins,
      roundWinner: reveal.winner === 'opp',
    };
    this.words = { ...this.words, banner, bannerSub: sub };
    this.show({ announce: `${banner}. ${sub}` });
    this.setup.audio.event(
      shared && reveal.winner === 'opp' ? { ...reveal, winner: 'me' } : reveal,
    );
    this.vibrate(reveal.winner === 'me' ? 60 : 25);
    await this.pause(RESULT_MS, true);
  }

  private async showMatchPoint(view: SlotView, who: 'me' | 'opp'): Promise<void> {
    const viewer = view.slot;
    this.setup.audio.event({ e: 'match_point', who });
    if (this.setup.mode === 'pass') {
      const seat = who === 'me' ? viewer : 1 - viewer;
      this.words = {
        ...this.words,
        banner: t('alert.matchPointPlayer', { name: this.nameOf(seat, viewer) }),
        bannerSub: '',
      };
    } else if (who === 'me') {
      this.words = { ...this.words, banner: t('alert.matchPointMe'), bannerSub: '' };
    } else {
      // an "about to win" alert names the counter-action
      this.words = {
        ...this.words,
        banner: t('alert.matchPointOpp'),
        bannerSub: t('alert.matchPointOppSub'),
      };
    }
    this.show({ announce: `${this.words.banner}. ${this.words.bannerSub}` });
    await this.pause(ALERT_MS, true);
  }

  private handoff(slot: number): Promise<void> {
    const name = this.nameOf(slot, slot);
    // the stage behind the hand-off is cleared first, so the last cup cannot be seen
    this.facts = [blankFacts(slot), blankFacts(1 - slot)];
    this.words = { ...BLANK_WORDS };
    this.show({
      tip: '',
      turn: null,
      handoff: {
        title: t('handoff.title', { name }),
        sub: t('handoff.sub', { other: this.nameOf(1 - slot, slot) }),
        ready: t('handoff.ready', { name }),
      },
    });
    return new Promise((resolve) => {
      this.handoffDone = () => {
        this.handoffDone = null;
        this.show({ handoff: null });
        resolve();
      };
    });
  }

  private async intro(slot: number, view: SlotView): Promise<void> {
    this.facts = [
      ownFacts(view, this.nameOf(slot, slot)),
      hiddenFacts(view, this.nameOf(1 - slot, slot)),
    ];
    this.words = {
      header: headerText(view.round, this.world),
      timer: 1,
      banner: t('banner.ready', { round: view.round }),
      bannerSub: t('banner.yourTurn'),
    };
    this.show({
      tip: this.tipFor(view),
      announce: `${this.words.banner}. ${this.words.bannerSub}`,
    });
    this.setup.audio.event({ e: 'round_start', round: view.round });
    await this.pause(INTRO_MS, true);
    this.words = { ...this.words, banner: '', bannerSub: '' };
  }

  /** A tip for this round: the basics one at a time in a first match, then only warnings. */
  private tipFor(view: SlotView): string {
    const lowLine = Math.trunc((view.table.flaskUnits * LOW_FLASK_PCT) / 100);
    if (view.me.flask <= lowLine) {
      return t('tip.low');
    }
    if (this.setup.options.matchesPlayed > 0) {
      return t('hud.drag');
    }
    const lessons: StringKey[] = ['tip.drag', 'tip.blind', 'tip.lock', 'tip.flask'];
    return view.round <= lessons.length ? t(lessons[view.round - 1]) : t('hud.drag');
  }

  /** The seat's private turn, in real time. Resolves with the masks it made. */
  private turn(slot: number, view: SlotView): Promise<InputChange[]> {
    const world = this.world;
    const recorder = new PourRecorder(view, world);
    this.recorder = recorder;
    const cupLevels = Math.trunc(world.table.cupUnits / world.levelUnits);
    const maxLevel = Math.min(cupLevels, Math.trunc(view.me.flask / world.levelUnits));
    this.setup.input.begin(maxLevel, cupLevels);
    const startedAt = performance.now();
    let ticksDone = 0;
    let lastRise = -TILT_HOLD_TICKS;
    let shownSeconds = -1;
    let shownLevel = -1;
    return new Promise((resolve) => {
      const finish = (): void => {
        clearInterval(interval);
        this.recorder = null;
        this.setup.input.end();
        this.setup.audio.hush();
        this.show({ turn: null });
        resolve(recorder.changes);
      };
      // Ticks follow the wall clock, not the frame rate: a hidden tab stops drawing, but the
      // pour window still runs out on time and the round is handed in.
      const pump = (): void => {
        if (this.recorder !== recorder) {
          return;
        }
        if (this.cancelled) {
          finish();
          return;
        }
        const due = Math.floor((performance.now() - startedAt) / TICK_MS);
        let flow = 0;
        let detent = false;
        while (ticksDone < due && !recorder.done) {
          const before = recorder.cup / world.levelUnits;
          this.lastMask = this.setup.input.tick();
          for (const event of recorder.press(this.lastMask)) {
            this.onTurnEvent(event);
          }
          const after = recorder.cup / world.levelUnits;
          const feedback = pourFeedback(this.discreet, before, after);
          flow = feedback.flow !== 0 ? feedback.flow : flow;
          detent = detent || feedback.detent;
          if (after > before) {
            lastRise = ticksDone;
          }
          ticksDone += 1;
        }
        const own = this.facts[0];
        own.cup = recorder.cup;
        own.flask = recorder.flask;
        own.pouring = ticksDone - lastRise < TILT_HOLD_TICKS;
        own.locked = recorder.done;
        this.words = { ...this.words, timer: recorder.ticksLeft / world.pourWindowTicks };
        if (!this.discreet) {
          this.setup.audio.pour({ flow, detent }, recorder.cup / world.table.cupUnits);
          if (detent) {
            this.vibrate(4);
          }
        }
        const secondsLeft = Math.ceil(recorder.ticksLeft / world.tickHz);
        const level = Math.round(recorder.cup / world.levelUnits);
        if (secondsLeft !== shownSeconds || level !== shownLevel) {
          if (secondsLeft !== shownSeconds && secondsLeft <= CLOCK_SECONDS && secondsLeft > 0) {
            this.setup.audio.clock(secondsLeft === 1);
          }
          shownSeconds = secondsLeft;
          shownLevel = level;
          this.show({ turn: { level, secondsLeft } });
        }
        if (recorder.done) {
          finish();
        }
      };
      const interval = setInterval(pump, PUMP_INTERVAL_MS);
      const onFrame = (): void => {
        pump();
        if (this.recorder === recorder) {
          requestAnimationFrame(onFrame);
        }
      };
      requestAnimationFrame(onFrame);
    });
  }

  private onTurnEvent(event: ViewEvent): void {
    if (event.e === 'all_in' && this.discreet) {
      // an emptied flask is a secret too
      return;
    }
    this.setup.audio.event(event);
    if (event.e === 'lock') {
      this.vibrate(20);
    }
  }

  private showResult(updates: Record<number, SeatUpdate>): void {
    const viewer = this.setup.referee.seats[0];
    const view = updates[viewer].view;
    const won = view.winner === 'me';
    let title = t(won ? 'result.won' : 'result.lost');
    if (this.setup.mode === 'pass') {
      const winnerSeat = won ? viewer : 1 - viewer;
      title = t('result.playerWon', { name: this.nameOf(winnerSeat, viewer) });
    }
    this.words = { ...this.words, banner: '', bannerSub: '' };
    this.show({
      tip: '',
      turn: null,
      result: {
        title,
        score: t('result.score', { mine: view.me.wins, theirs: view.opp.wins }),
        reason: tId('reason', view.winReason, { wins: view.table.winsToWin }),
        rounds: tCount('result.rounds', view.history.length),
        status: '',
        canRematch: true,
        hasLog: this.setup.referee.log() !== null,
      },
    });
    this.setup.options.matchesPlayed += 1;
    saveOptions(this.setup.options);
  }

  private onNotice(notice: RefereeNotice): void {
    if (notice === 'rematch_asked') {
      if (this.ui.result !== null) {
        this.show({ result: { ...this.ui.result, status: t('online.rematchAsked') } });
      }
      return;
    }
    const words: Record<Exclude<RefereeNotice, 'rematch_asked'>, StringKey> = {
      rival_left: 'online.rivalLeft',
      rival_back: 'online.rivalBack',
      reconnecting: 'online.reconnecting',
      reconnected: 'online.reconnected',
    };
    this.setup.toast(t(words[notice]));
  }
}
