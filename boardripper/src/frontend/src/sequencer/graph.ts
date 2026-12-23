/**
 * Connectivity graph over a board: nets joined by two-terminal parts.
 *
 * Every hop is a fact from the board file ("R12 has pin 1 on A and pin 2 on
 * B"). What the part does between them is not: the kind comes from the refdes
 * prefix. Ground is never crossed, and capacitors are not crossed by default
 * because they do not carry DC.
 */
import type { BoardData } from '../parsers/types';
import { pinDisplayId } from '../parsers/types';
import { componentKind, isGroundNet, isNoConnect, type ComponentKind } from './board-model';

export interface Bridge {
  partIndex: number;
  refdes: string;
  kind: ComponentKind;
  pin: string;
  farPin: string;
  farNet: string;
}

const CONDUCTS_DC: ReadonlySet<ComponentKind> = new Set(['resistor', 'inductor', 'ferrite', 'fuse', 'unknown']);

/** Two-terminal parts with one end on `net` and the other on another net. */
export function bridges(board: BoardData, net: string, opts: { dcOnly?: boolean } = {}): Bridge[] {
  if (isNoConnect(net)) return [];
  const out: Bridge[] = [];
  for (const { partIndex, pinIndex } of board.nets.get(net)?.pinIndices ?? []) {
    const part = board.parts[partIndex];
    if (part.pins.length !== 2) continue;
    const far = part.pins[1 - pinIndex];
    if (!far || far.net === net || isNoConnect(far.net)) continue;
    const kind = componentKind(part.name);
    if (opts.dcOnly && !CONDUCTS_DC.has(kind)) continue;
    out.push({
      partIndex, refdes: part.name, kind, farNet: far.net,
      pin: pinDisplayId(part.pins[pinIndex], pinIndex), farPin: pinDisplayId(far, 1 - pinIndex),
    });
  }
  return out;
}

/** Bridges that leave the net without going to ground: the in-line parts. */
export function seriesBridges(board: BoardData, net: string): Bridge[] {
  return bridges(board, net, { dcOnly: true }).filter(b => !isGroundNet(b.farNet));
}

export interface PathHop extends Bridge { fromNet: string }

/**
 * Shortest chain of in-line parts from one net to another, or null.
 * `limited` means the search stopped at `maxNets`, so "no path" is not proven.
 */
export function findPath(
  board: BoardData, from: string, to: string, opts: { maxNets?: number } = {},
): { hops: PathHop[] | null; limited: boolean } {
  if (isNoConnect(from) || isNoConnect(to) || !board.nets.has(from) || !board.nets.has(to)) return { hops: null, limited: false };
  if (from === to) return { hops: [], limited: false };
  const maxNets = opts.maxNets ?? 5000;
  const prev = new Map<string, PathHop | null>([[from, null]]);
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    if (prev.size > maxNets) return { hops: null, limited: true };
    const net = queue[i];
    for (const b of bridges(board, net, { dcOnly: true })) {
      if (prev.has(b.farNet)) continue;
      if (isGroundNet(b.farNet) && b.farNet !== to) continue;
      prev.set(b.farNet, { ...b, fromNet: net });
      if (b.farNet === to) {
        const hops: PathHop[] = [];
        for (let cur = prev.get(to); cur; cur = prev.get(cur.fromNet)) hops.unshift(cur);
        return { hops, limited: false };
      }
      queue.push(b.farNet);
    }
  }
  return { hops: null, limited: false };
}
