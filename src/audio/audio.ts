// Sound, synthesised with WebAudio: no files. It reacts to the domain events a seat is shown and
// to that seat's own drag. Every sound has a visual twin in the renderer (docs/AUDIO.md).
//
// Two buses: `pour` (the cup moving) and `cue` (everything else). Against another person the pour
// bus stays silent, so nothing audible follows the amount (feedback.ts).
import type { ViewEvent } from '../sim/observe.ts';
import type { PourFeedback } from './feedback.ts';

interface Tone {
  frequency: number;
  endFrequency?: number;
  start: number;
  length: number;
  type: OscillatorType;
  gain: number;
}

const NOTE = {
  d3: 147,
  f3: 175,
  a3: 220,
  c4: 262,
  e4: 330,
  g4: 392,
  c5: 523,
  e5: 659,
  g5: 784,
  c6: 1047,
};

const DRUMROLL_SECONDS = 0.9;

export class GameAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private pourGain: GainNode | null = null;
  private pourFilter: BiquadFilterNode | null = null;
  private volume = 0.8;

  /** Create the audio context. Call from a user gesture; browsers refuse before one. */
  unlock(): void {
    if (this.context !== null) {
      void this.context.resume();
      return;
    }
    if (typeof AudioContext === 'undefined') {
      return;
    }
    const context = new AudioContext();
    const master = context.createGain();
    master.gain.value = this.volume;
    master.connect(context.destination);
    this.context = context;
    this.master = master;
    this.startPourBus(context, master);
  }

  /** Master volume, 0 to 1. */
  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.master !== null) {
      this.master.gain.value = this.volume;
    }
  }

  /**
   * The cup moving: a hiss while filling that brightens as the cup fills, a duller one while
   * pouring back, and a tick at each detent. Driven by feedback.ts, which is silent against
   * another person.
   */
  pour(feedback: PourFeedback, cupLevel: number): void {
    if (this.context === null || this.pourGain === null || this.pourFilter === null) {
      return;
    }
    const now = this.context.currentTime;
    const level = Math.max(0, Math.min(1, cupLevel));
    const filling = feedback.flow > 0;
    this.pourGain.gain.setTargetAtTime(Math.abs(feedback.flow) * 0.3, now, 0.04);
    this.pourFilter.frequency.setTargetAtTime(
      filling ? 600 + 2400 * level : 260 + 500 * level,
      now,
      0.05,
    );
    if (feedback.detent) {
      this.play([
        { frequency: 900 + 900 * level, start: 0, length: 0.025, type: 'sine', gain: 0.12 },
      ]);
    }
  }

  /** Silence the pour bus. */
  hush(): void {
    if (this.context !== null && this.pourGain !== null) {
      this.pourGain.gain.setTargetAtTime(0, this.context.currentTime, 0.03);
    }
  }

  /** One of the last seconds of the pour window going by. */
  clock(last: boolean): void {
    this.play([
      {
        frequency: last ? NOTE.c5 : NOTE.g4,
        start: 0,
        length: last ? 0.16 : 0.06,
        type: 'square',
        gain: 0.1,
      },
    ]);
  }

  /** The beat before a reveal: a roll that swells, the same length whatever is in the cups. */
  drumroll(): void {
    const tones: Tone[] = [];
    for (let time = 0; time < DRUMROLL_SECONDS; time += 0.045) {
      tones.push({
        frequency: 110,
        endFrequency: 80,
        start: time,
        length: 0.04,
        type: 'triangle',
        gain: 0.1 + 0.25 * (time / DRUMROLL_SECONDS),
      });
    }
    this.play(tones);
  }

  /** The sound for an event this seat was shown. */
  event(event: ViewEvent): void {
    switch (event.e) {
      case 'round_start':
        this.play([
          { frequency: NOTE.c4, start: 0, length: 0.07, type: 'triangle', gain: 0.22 },
          { frequency: NOTE.g4, start: 0.09, length: 0.12, type: 'triangle', gain: 0.22 },
        ]);
        break;
      case 'lock':
        // a flask meeting the counter: a low thud under a short click
        this.play([
          { frequency: 120, endFrequency: 60, start: 0, length: 0.12, type: 'sine', gain: 0.5 },
          { frequency: 1400, start: 0, length: 0.015, type: 'square', gain: 0.12 },
        ]);
        break;
      case 'all_in':
        this.play([
          { frequency: 170, endFrequency: 90, start: 0.1, length: 0.16, type: 'sine', gain: 0.3 },
          { frequency: 140, endFrequency: 70, start: 0.3, length: 0.22, type: 'sine', gain: 0.3 },
        ]);
        break;
      case 'reveal':
        this.revealSting(event.winner);
        break;
      case 'match_point':
        this.play([
          { frequency: NOTE.e5, start: 0, length: 0.09, type: 'square', gain: 0.14 },
          { frequency: NOTE.e5, start: 0.15, length: 0.09, type: 'square', gain: 0.14 },
          { frequency: NOTE.g5, start: 0.3, length: 0.22, type: 'square', gain: 0.14 },
        ]);
        break;
      case 'win':
        this.matchEnd(event.who === 'me');
        break;
    }
  }

  private revealSting(winner: 'me' | 'opp' | 'tie'): void {
    if (winner === 'me') {
      this.chord([NOTE.c5, NOTE.e5, NOTE.g5, NOTE.c6], 0.6);
    } else if (winner === 'opp') {
      this.play([
        { frequency: NOTE.e4, start: 0, length: 0.16, type: 'triangle', gain: 0.28 },
        {
          frequency: NOTE.a3,
          endFrequency: NOTE.f3,
          start: 0.16,
          length: 0.4,
          type: 'triangle',
          gain: 0.28,
        },
      ]);
    } else {
      this.chord([NOTE.c4, NOTE.g4], 0.3);
    }
  }

  private matchEnd(won: boolean): void {
    const notes = won ? [NOTE.c4, NOTE.e4, NOTE.g4, NOTE.c5, NOTE.e5] : [NOTE.a3, NOTE.f3, NOTE.d3];
    this.play(
      notes.map((frequency, index) => ({
        frequency,
        start: 0.5 + index * 0.14,
        length: index === notes.length - 1 ? 0.6 : 0.14,
        type: 'triangle' as const,
        gain: 0.3,
      })),
    );
  }

  private chord(frequencies: number[], length: number): void {
    this.play(
      frequencies.map((frequency, index) => ({
        frequency,
        start: index * 0.03,
        length,
        type: 'triangle' as const,
        gain: 0.2,
      })),
    );
  }

  private play(tones: Tone[]): void {
    if (this.context === null || this.master === null) {
      return;
    }
    const now = this.context.currentTime;
    for (const tone of tones) {
      const oscillator = this.context.createOscillator();
      const gain = this.context.createGain();
      oscillator.type = tone.type;
      oscillator.frequency.setValueAtTime(tone.frequency, now + tone.start);
      if (tone.endFrequency !== undefined) {
        oscillator.frequency.linearRampToValueAtTime(
          tone.endFrequency,
          now + tone.start + tone.length,
        );
      }
      gain.gain.setValueAtTime(0, now + tone.start);
      gain.gain.linearRampToValueAtTime(tone.gain, now + tone.start + 0.008);
      gain.gain.linearRampToValueAtTime(0, now + tone.start + tone.length);
      oscillator.connect(gain);
      gain.connect(this.master);
      oscillator.start(now + tone.start);
      oscillator.stop(now + tone.start + tone.length + 0.02);
    }
  }

  private startPourBus(context: AudioContext, master: GainNode): void {
    const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const data = buffer.getChannelData(0);
    // cosmetic randomness: this never touches the simulation
    for (let index = 0; index < data.length; index++) {
      data[index] = Math.random() * 2 - 1;
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 600;
    filter.Q.value = 1.2;
    const gain = context.createGain();
    gain.gain.value = 0;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.start();
    this.pourGain = gain;
    this.pourFilter = filter;
  }
}
