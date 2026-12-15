import type { CellType, DayKey } from './types';

export const PILLAR_BLOCKS: Array<{
  pillarIndex: number;
  blockX: number;
  blockY: number;
  innerX: number;
  innerY: number;
  outerCenterX: number;
  outerCenterY: number;
  defaultColorTag: string;
}> = [
  { pillarIndex: 0, blockX: 0, blockY: 0, innerX: 3, innerY: 3, outerCenterX: 1, outerCenterY: 1, defaultColorTag: '' },
  { pillarIndex: 1, blockX: 1, blockY: 0, innerX: 4, innerY: 3, outerCenterX: 4, outerCenterY: 1, defaultColorTag: '' },
  { pillarIndex: 2, blockX: 2, blockY: 0, innerX: 5, innerY: 3, outerCenterX: 7, outerCenterY: 1, defaultColorTag: '' },
  { pillarIndex: 3, blockX: 0, blockY: 1, innerX: 3, innerY: 4, outerCenterX: 1, outerCenterY: 4, defaultColorTag: '' },
  { pillarIndex: 4, blockX: 2, blockY: 1, innerX: 5, innerY: 4, outerCenterX: 7, outerCenterY: 4, defaultColorTag: '' },
  { pillarIndex: 5, blockX: 0, blockY: 2, innerX: 3, innerY: 5, outerCenterX: 1, outerCenterY: 7, defaultColorTag: '' },
  { pillarIndex: 6, blockX: 1, blockY: 2, innerX: 4, innerY: 5, outerCenterX: 4, outerCenterY: 7, defaultColorTag: '' },
  { pillarIndex: 7, blockX: 2, blockY: 2, innerX: 5, innerY: 5, outerCenterX: 7, outerCenterY: 7, defaultColorTag: '' },
];

export function classifyCell(gx: number, gy: number): {
  type: CellType;
  blockX: number;
  blockY: number;
  pillarIndex: number;
} {
  const blockX = Math.floor(gx / 3);
  const blockY = Math.floor(gy / 3);
  const localX = gx % 3;
  const localY = gy % 3;

  if (gx === 4 && gy === 4) {
    return { type: 'core', blockX: 1, blockY: 1, pillarIndex: -1 };
  }

  if (blockX === 1 && blockY === 1) {
    const match = PILLAR_BLOCKS.find((p) => p.innerX === gx && p.innerY === gy)!;
    return { type: 'pillar_center', blockX: 1, blockY: 1, pillarIndex: match.pillarIndex };
  }

  const blockMatch = PILLAR_BLOCKS.find((p) => p.blockX === blockX && p.blockY === blockY)!;
  if (localX === 1 && localY === 1) {
    return { type: 'pillar_outer', blockX, blockY, pillarIndex: blockMatch.pillarIndex };
  }

  return { type: 'action', blockX, blockY, pillarIndex: blockMatch.pillarIndex };
}

export function getPairedPillarCoords(gx: number, gy: number): { x: number; y: number } | null {
  for (const p of PILLAR_BLOCKS) {
    if (p.innerX === gx && p.innerY === gy) {
      return { x: p.outerCenterX, y: p.outerCenterY };
    }
    if (p.outerCenterX === gx && p.outerCenterY === gy) {
      return { x: p.innerX, y: p.innerY };
    }
  }
  return null;
}

export function getPillarIndexForCell(gx: number, gy: number): number {
  return classifyCell(gx, gy).pillarIndex;
}

export function formatDateISO(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDayKeyForDate(date: Date = new Date()): DayKey {
  const map: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return map[date.getDay()];
}

export function shiftDateISO(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return formatDateISO(dt);
}

export function daysBetweenISO(olderISO: string, newerISO: string): number {
  const [y1, m1, d1] = olderISO.split('-').map(Number);
  const [y2, m2, d2] = newerISO.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / (1000 * 60 * 60 * 24));
}

export const ALL_DAYS: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
