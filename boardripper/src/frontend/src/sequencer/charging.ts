/** Charging sequence for the open board. The logic lives in
 *  boardviewer/scripts/charging_core.js; this only feeds it BoardData. */
import type { BoardData } from '../parsers/types';
import { build, PROFILES, type ChargingBoard, type ChargingResult } from './charging-core.generated.js';
import { isNoConnect } from './board-model';

export type { ChargingResult, ChargingCheck } from './charging-core.generated.js';

export const CHARGER_PROFILES: string[] = PROFILES.map(p => p.name);

function isCharger(meta: { value?: string; serial?: string } | undefined): boolean {
  return PROFILES.some(p => p.match.test(meta?.value ?? '') || p.match.test(meta?.serial ?? ''));
}

/** Refdes of a charger IC with a verified pin map, or null. */
export function findCharger(board: BoardData): string | null {
  return board.parts.find(p => isCharger(p.meta))?.name ?? null;
}

function toChargingBoard(board: BoardData, fileName: string): ChargingBoard {
  const pins: ChargingBoard['pins'] = [];
  const nets = new Map<string, string[]>();
  const components = board.parts.map(part => ({
    ref: part.name, value: part.meta?.value ?? '', partNumber: part.meta?.serial ?? '',
    pinIds: part.pins.map((p, i) => {
      const id = String(pins.length);
      const net = isNoConnect(p.net) ? '' : p.net;
      pins.push({ id, componentRef: part.name, number: p.number || p.name || String(i + 1), net });
      if (net) { const l = nets.get(net); if (l) l.push(id); else nets.set(net, [id]); }
      return id;
    }),
  }));
  return { name: fileName, components, pins, nets: [...nets].map(([name, pinIds]) => ({ name, pinIds })) };
}

export function chargingSequence(board: BoardData, fileName: string, adapterVolts: number): { result: ChargingResult } | { error: string } {
  try {
    return { result: build(toChargingBoard(board, fileName), { adapter: adapterVolts }) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export const VALUE_SOURCE: Record<string, string> = {
  calc: 'Calculated from resistor values on the board',
  chip: 'Charger datasheet value',
  name: 'Read from the rail name or the adapter rating',
  general: 'General guidance, not a value for this board',
};
