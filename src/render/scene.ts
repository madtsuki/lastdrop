// The renderer. Draws a SceneModel with PixiJS; holds only presentation state (how far a flask
// has tilted, how far a screen has lifted), aged by the time passed to `draw`. Headless renders
// pass `settle: true` so a frame depends on the model alone.
import { Application, Container, Graphics, Text } from 'pixi.js';
import paletteJson from '../../data/palette.json' with { type: 'json' };
import type { SceneModel, StationModel } from './model.ts';

const STATION_WIDTH = 520;
const STATION_HEIGHT = 470;
const HEADER_HEIGHT = 124;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

const FLASK_REST = { x: 125, y: 285, rotation: 0 };
const FLASK_POUR = { x: 215, y: 172, rotation: 1.9 };
const CUP = { centerX: 371, rimY: 270, baseY: 400, rimHalf: 60, baseHalf: 45 };

function colour(hex: string): number {
  return Number.parseInt(hex.slice(1), 16);
}

const palette = {
  background: colour(paletteJson.background),
  backdrop: colour(paletteJson.backdrop),
  counter: colour(paletteJson.counter),
  counterEdge: colour(paletteJson.counterEdge),
  glass: colour(paletteJson.glass),
  text: colour(paletteJson.text),
  textDim: colour(paletteJson.textDim),
  screen: colour(paletteJson.screen),
  screenLine: colour(paletteJson.screenLine),
  alert: colour(paletteJson.alert),
  seats: paletteJson.seats.map((seat) => ({
    emblem: seat.emblem,
    main: colour(seat.main),
    dark: colour(seat.dark),
    liquid: colour(seat.liquid),
  })),
};

/** The smallest a station's labels are drawn, as a share of their designed size (22px → 13px). */
const MIN_LABEL_SCALE = 0.6;

export interface DrawOptions {
  /** Seconds since the last draw, for tilt and screen easing. */
  deltaSeconds: number;
  /** Jump every easing to its end: headless frames and reduced motion. */
  settle: boolean;
  /** Multiplier on every text size. */
  textScale: number;
}

function approach(
  current: number,
  target: number,
  deltaSeconds: number,
  perSecond: number,
): number {
  const stepSize = deltaSeconds * perSecond;
  if (Math.abs(target - current) <= stepSize) {
    return target;
  }
  return current + Math.sign(target - current) * stepSize;
}

/** The seat's emblem: a ring for one, a peak for the other, so seats differ by shape too. */
function drawEmblem(
  graphics: Graphics,
  emblem: string,
  x: number,
  y: number,
  size: number,
  fill: number | null,
  line: number,
): void {
  if (emblem === 'ring') {
    graphics.circle(x, y, size);
  } else {
    graphics.poly([x, y - size * 1.15, x + size, y + size * 0.8, x - size, y + size * 0.8]);
  }
  if (fill !== null) {
    graphics.fill({ color: fill });
  }
  graphics.stroke({ color: line, width: Math.max(2, size * 0.22) });
}

class StationView {
  readonly root = new Container();
  private readonly back = new Graphics();
  private readonly flask = new Container();
  private readonly flaskBody = new Graphics();
  private readonly front = new Graphics();
  private readonly screen = new Container();
  private readonly screenPanel = new Graphics();
  private readonly screenMark: Text;
  private readonly name: Text;
  private readonly flaskLabel: Text;
  private readonly cupLabel: Text;
  private readonly lockLabel: Text;
  private tilt = 0;
  private lift = 1;
  private cupShown = 0;

  constructor() {
    const label = (size: number, fill: number): Text =>
      new Text({ text: '', style: { fontFamily: FONT, fontSize: size, fill, fontWeight: '600' } });
    this.name = label(26, palette.text);
    this.flaskLabel = label(22, palette.text);
    this.cupLabel = label(22, palette.text);
    this.lockLabel = label(20, palette.alert);
    this.screenMark = label(64, palette.textDim);
    this.screenMark.text = '?';
    for (const text of [
      this.name,
      this.flaskLabel,
      this.cupLabel,
      this.lockLabel,
      this.screenMark,
    ]) {
      text.anchor.set(0.5, 0.5);
    }
    this.flask.addChild(this.flaskBody);
    this.screen.addChild(this.screenPanel, this.screenMark);
    this.root.addChild(
      this.back,
      this.front,
      this.flask,
      this.screen,
      this.name,
      this.flaskLabel,
      this.cupLabel,
      this.lockLabel,
    );
  }

  draw(model: StationModel, scene: SceneModel, mirrored: boolean, options: DrawOptions): void {
    const seat = palette.seats[model.seat];
    const flip = (x: number): number => (mirrored ? STATION_WIDTH - x : x);
    const tiltTarget = model.pouring ? 1 : 0;
    const liftTarget = model.cupLevel === null ? 0 : 1;
    this.tilt = options.settle
      ? tiltTarget
      : approach(this.tilt, tiltTarget, options.deltaSeconds, 7);
    this.lift = options.settle
      ? liftTarget
      : approach(this.lift, liftTarget, options.deltaSeconds, 2.5);

    const cupTarget = Math.max(0, Math.min(1, model.cupLevel ?? 0));
    // a dragged cup follows the hand exactly; a revealed cup fills in over a moment
    const easing = model.easeCup && !options.settle;
    this.cupShown = easing
      ? approach(this.cupShown, cupTarget, options.deltaSeconds, 1.4)
      : cupTarget;

    this.drawBack(model, scene, seat, flip);
    this.drawFlask(seat, flip, mirrored);
    this.drawCup(model, scene, seat, flip);
    this.drawScreen(flip);
    this.placeText(model, flip, options.textScale);
  }

  private drawBack(
    model: StationModel,
    scene: SceneModel,
    seat: (typeof palette.seats)[number],
    flip: (x: number) => number,
  ): void {
    const back = this.back;
    back.clear();
    back
      .roundRect(8, 8, STATION_WIDTH - 16, STATION_HEIGHT - 16, 18)
      .fill({ color: palette.backdrop });
    back.rect(20, 400, STATION_WIDTH - 40, 16).fill({ color: palette.counter });
    back.rect(20, 400, STATION_WIDTH - 40, 4).fill({ color: palette.counterEdge });
    // score pips: a solid emblem for each round won, an outline for each still open
    const spacing = 40;
    const startX = STATION_WIDTH / 2 - ((scene.winsToWin - 1) * spacing) / 2;
    for (let index = 0; index < scene.winsToWin; index++) {
      const won = index < model.wins;
      drawEmblem(
        back,
        seat.emblem,
        startX + index * spacing,
        84,
        11,
        won ? seat.main : null,
        won ? palette.text : palette.textDim,
      );
    }
    if (model.flaskLevel !== null) {
      // the viewer's own flask is opaque too, so its level is a gauge beside it
      const gaugeX = flip(34) - 8;
      back.roundRect(gaugeX, 170, 16, 230, 6).fill({ color: palette.background });
      const height = Math.round(226 * Math.max(0, Math.min(1, model.flaskLevel)));
      back.roundRect(gaugeX + 2, 398 - height, 12, height, 4).fill({ color: seat.liquid });
      back.roundRect(gaugeX, 170, 16, 230, 6).stroke({ color: palette.glass, width: 2 });
    }
  }

  private drawFlask(
    seat: (typeof palette.seats)[number],
    flip: (x: number) => number,
    mirrored: boolean,
  ): void {
    const body = this.flaskBody;
    body.clear();
    body.roundRect(-55, -115, 110, 230, 20).fill({ color: seat.main });
    body.roundRect(-23, -165, 46, 60, 8).fill({ color: seat.main });
    body.roundRect(-28, -172, 56, 14, 5).fill({ color: seat.dark });
    body.roundRect(-55, -115, 110, 230, 20).stroke({ color: seat.dark, width: 4 });
    body.roundRect(-34, -34, 68, 68, 12).fill({ color: palette.background, alpha: 0.35 });
    drawEmblem(body, seat.emblem, 0, 2, 19, palette.text, seat.dark);
    const eased = this.tilt * this.tilt * (3 - 2 * this.tilt);
    const x = FLASK_REST.x + (FLASK_POUR.x - FLASK_REST.x) * eased;
    const y = FLASK_REST.y + (FLASK_POUR.y - FLASK_REST.y) * eased;
    this.flask.position.set(flip(x), y);
    this.flask.rotation = (mirrored ? -1 : 1) * FLASK_POUR.rotation * eased;
  }

  private drawCup(
    model: StationModel,
    scene: SceneModel,
    seat: (typeof palette.seats)[number],
    flip: (x: number) => number,
  ): void {
    const front = this.front;
    const centerX = flip(CUP.centerX);
    front.clear();
    const level = this.cupShown;
    const height = CUP.baseY - CUP.rimY;
    if (level > 0) {
      const surfaceY = CUP.baseY - height * level * 0.96;
      const surfaceHalf = CUP.baseHalf + (CUP.rimHalf - CUP.baseHalf) * level * 0.96;
      front
        .poly([
          centerX - surfaceHalf,
          surfaceY,
          centerX + surfaceHalf,
          surfaceY,
          centerX + CUP.baseHalf,
          CUP.baseY,
          centerX - CUP.baseHalf,
          CUP.baseY,
        ])
        .fill({ color: seat.liquid });
    }
    if (model.pouring && this.tilt > 0.6) {
      const surfaceY = CUP.baseY - height * level * 0.96;
      front
        .roundRect(centerX - 5, 222, 10, Math.max(4, surfaceY - 222), 5)
        .fill({ color: seat.liquid });
    }
    for (const mark of scene.cupMarks) {
      const markY = CUP.baseY - height * mark * 0.96;
      const half = CUP.baseHalf + (CUP.rimHalf - CUP.baseHalf) * mark * 0.96;
      front
        .moveTo(centerX - half, markY)
        .lineTo(centerX - half + 16, markY)
        .stroke({ color: palette.glass, width: 2, alpha: 0.7 });
    }
    const outline = [
      centerX - CUP.rimHalf,
      CUP.rimY,
      centerX - CUP.baseHalf,
      CUP.baseY,
      centerX + CUP.baseHalf,
      CUP.baseY,
      centerX + CUP.rimHalf,
      CUP.rimY,
    ];
    front
      .moveTo(outline[0], outline[1])
      .lineTo(outline[2], outline[3])
      .lineTo(outline[4], outline[5])
      .lineTo(outline[6], outline[7])
      .stroke({
        color: model.roundWinner ? palette.alert : palette.glass,
        width: model.roundWinner ? 7 : 4,
      });
    if (model.roundWinner) {
      // a crown of rays over the winning cup: the result is a shape, not only a colour
      for (const offset of [-52, -26, 0, 26, 52]) {
        front
          .moveTo(centerX + offset, 250)
          .lineTo(centerX + offset * 1.35, 222)
          .stroke({ color: palette.alert, width: 5 });
      }
    }
    if (model.locked) {
      const lockX = centerX - 58;
      front.roundRect(lockX - 10, 226, 20, 16, 3).fill({ color: palette.alert });
      front
        .moveTo(lockX - 7, 226)
        .arc(lockX, 226, 7, Math.PI, 0)
        .stroke({ color: palette.alert, width: 3 });
    }
  }

  private drawScreen(flip: (x: number) => number): void {
    const panel = this.screenPanel;
    panel.clear();
    const hidden = 1 - this.lift;
    this.screen.visible = hidden > 0.01;
    if (!this.screen.visible) {
      return;
    }
    const left = flip(CUP.centerX) - 84;
    panel.roundRect(left, 244, 168, 164, 10).fill({ color: palette.screen });
    for (let offset = 14; offset < 168; offset += 22) {
      panel
        .moveTo(left + offset, 250)
        .lineTo(left + offset, 402)
        .stroke({ color: palette.screenLine, width: 3 });
    }
    panel.roundRect(left, 244, 168, 164, 10).stroke({ color: palette.glass, width: 3, alpha: 0.6 });
    this.screenMark.position.set(left + 84, 326);
    this.screen.alpha = hidden;
    this.screen.position.set(0, -180 * this.lift);
  }

  private placeText(model: StationModel, flip: (x: number) => number, textScale: number): void {
    this.name.text = model.name;
    this.name.position.set(STATION_WIDTH / 2, 42);
    this.flaskLabel.text = model.flaskLabel;
    this.flaskLabel.position.set(flip(125), 440);
    this.cupLabel.text = model.cupLabel;
    this.cupLabel.position.set(flip(CUP.centerX), 440);
    this.lockLabel.text = model.locked ? model.lockedLabel : '';
    this.lockLabel.position.set(flip(CUP.centerX) + 14, 234);
    for (const text of [this.name, this.flaskLabel, this.cupLabel, this.lockLabel]) {
      text.scale.set(textScale);
    }
  }
}

/** Draws the whole table into a Pixi application's stage. */
export class Scene {
  readonly root = new Container();
  private readonly frame = new Graphics();
  private readonly overlay = new Graphics();
  private readonly stations = [new StationView(), new StationView()];
  private readonly header: Text;
  private readonly banner: Text;
  private readonly bannerSub: Text;

  constructor() {
    const label = (size: number, weight: '600' | '800'): Text =>
      new Text({
        text: '',
        style: {
          fontFamily: FONT,
          fontSize: size,
          fill: palette.text,
          fontWeight: weight,
          align: 'center',
        },
      });
    this.header = label(30, '600');
    this.banner = label(44, '800');
    this.bannerSub = label(24, '600');
    for (const text of [this.header, this.banner, this.bannerSub]) {
      text.anchor.set(0.5, 0.5);
    }
    this.root.addChild(this.frame, this.stations[0].root, this.stations[1].root, this.overlay);
    this.root.addChild(this.header, this.banner, this.bannerSub);
  }

  /** Draw `model` into a `width` x `height` area. */
  draw(model: SceneModel, width: number, height: number, options: DrawOptions): void {
    const portrait = height > width;
    // the header gives way on a short screen as well as a narrow one
    const headerHeight = HEADER_HEIGHT * Math.min(1, width / 700, height / 520);
    const cellWidth = portrait ? width : width / 2;
    const cellHeight = portrait ? (height - headerHeight) / 2 : height - headerHeight;
    const scale = Math.min(cellWidth / STATION_WIDTH, cellHeight / STATION_HEIGHT);
    this.frame.clear();
    this.frame.rect(0, 0, width, height).fill({ color: palette.background });

    this.stations.forEach((station, index) => {
      // the viewer's station is first: left on a wide screen, bottom on a tall one
      const column = portrait ? 0 : index;
      const row = portrait ? 1 - index : 0;
      const cellX = column * cellWidth;
      const cellY = headerHeight + row * cellHeight;
      station.root.scale.set(scale);
      station.root.position.set(
        cellX + (cellWidth - STATION_WIDTH * scale) / 2,
        cellY + (cellHeight - STATION_HEIGHT * scale) / 2,
      );
      // labels grow back as the station shrinks, so they stay readable on a small screen
      const labelScale = options.textScale * Math.max(1, MIN_LABEL_SCALE / scale);
      station.draw(model.stations[index], model, !portrait && index === 1, {
        ...options,
        textScale: labelScale,
      });
    });

    const textScale = Math.min(1, width / 700, height / 520) * options.textScale;
    this.overlay.clear();
    this.placeHeader(model, width, headerHeight, textScale);
  }

  /**
   * The band above the stations: the round and the pour timer, or a banner with its sub-line in
   * the same space. The band never grows, so nothing below it moves when a banner comes or goes.
   */
  private placeHeader(
    model: SceneModel,
    width: number,
    headerHeight: number,
    textScale: number,
  ): void {
    const showBanner = model.banner !== '';
    const wrapWidth = (width * 0.94) / textScale;
    for (const text of [this.header, this.banner, this.bannerSub]) {
      text.scale.set(textScale);
      text.style.wordWrap = true;
      text.style.wordWrapWidth = wrapWidth;
    }
    this.header.text = showBanner ? '' : model.header;
    this.banner.text = model.banner;
    this.bannerSub.text = showBanner ? model.bannerSub : '';
    this.header.position.set(width / 2, headerHeight * 0.36);
    const bannerY = model.bannerSub === '' ? headerHeight * 0.5 : headerHeight * 0.36;
    this.banner.position.set(width / 2, bannerY);
    this.bannerSub.position.set(width / 2, headerHeight * 0.78);
    if (showBanner || model.timer === null) {
      return;
    }
    const barWidth = Math.min(width * 0.7, 720);
    const barX = (width - barWidth) / 2;
    const barY = headerHeight * 0.72;
    this.overlay.roundRect(barX, barY, barWidth, 12, 6).fill({ color: palette.backdrop });
    const filled = barWidth * Math.max(0, Math.min(1, model.timer));
    if (filled > 1) {
      this.overlay
        .roundRect(barX, barY, filled, 12, 6)
        .fill({ color: model.timer < 0.25 ? palette.alert : palette.glass });
    }
  }
}

/** A Pixi application with a Scene on its stage, sized to its canvas. */
export async function createStage(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  resolution: number,
): Promise<{ app: Application; scene: Scene }> {
  const app = new Application();
  await app.init({
    canvas,
    width,
    height,
    resolution,
    autoDensity: true,
    antialias: true,
    background: palette.background,
    autoStart: false,
    preference: 'webgl',
  });
  const scene = new Scene();
  app.stage.addChild(scene.root);
  return { app, scene };
}
