export interface ChargingBoard {
  name?: string;
  components: { ref: string; value?: string; partNumber?: string; pinIds: string[] }[];
  pins: { id: string; componentRef: string; number: string; net: string }[];
  nets: { name: string; pinIds: string[] }[];
}
export interface ChargingStep { n: number; title: string; detail: string; expect: string }
export interface ChargingCheck { point: string; at: string; expect: string; suspect: string; src: 'calc' | 'chip' | 'name' | 'general' }
export interface ChargingResult {
  board: string;
  charger: { ref: string; value: string; profile: string };
  adapterVolts: number;
  steps: ChargingStep[];
  checks: ChargingCheck[];
}
export const PROFILES: { id: string; name: string; match: RegExp; pins: Record<string, number> }[];
export function build(board: ChargingBoard, opts?: { adapter?: number }): ChargingResult;
export function toMarkdown(r: ChargingResult): string;
export function nameVolts(net: string): number | null;
