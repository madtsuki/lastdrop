// The data files the menus read, typed once.
import botsJson from '../../data/bots.json';
import rivalsJson from '../../data/rivals.json';
import tuningJson from '../../data/tuning.json';
import type { BotsData } from '../ai/bot.ts';
import type { Tuning } from '../sim/world.ts';

export const tuning: Tuning = tuningJson;
export const botsData = botsJson as BotsData;

export interface Rival {
  id: string;
  role: string;
  bold: number;
  patient: number;
  reads: number;
  threat: number;
}

/** The rivals a player can pick, in menu order, each with its role from the bot data. */
export const rivals: Rival[] = rivalsJson.rivals.map((card) => ({
  ...card,
  role: botsData.personalities.find((personality) => personality.id === card.id)?.role ?? '',
}));

export const tableIds = Object.keys(tuning.tables);
export const tierIds = Object.keys(botsData.skillTiers);

/** Where the idea came from. Linked from the home page. */
export const INSPIRATION_URL = 'https://youtube.com/shorts/Xw6NrxPNHqo';
