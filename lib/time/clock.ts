/** One source of "now", so the simulator and tests can move time. Real time unless overridden. */
let override: Date | null = null;
export const now = (): Date => (override ? new Date(override) : new Date());
export function setNow(d: Date | null): void {
  override = d;
}
