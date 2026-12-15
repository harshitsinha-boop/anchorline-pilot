/** One source of "now", so the simulator, tests and the demo can move time. Real time unless overridden. */
const g = globalThis as unknown as { __anchorlineNow?: number };
export const now = (): Date => (g.__anchorlineNow === undefined ? new Date() : new Date(g.__anchorlineNow));
export function setNow(d: Date | null): void { g.__anchorlineNow = d ? +d : undefined; }
