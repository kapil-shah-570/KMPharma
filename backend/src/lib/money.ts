/**
 * All money is stored and computed as integer minor units (paisa) to avoid float drift.
 * Conversion to major units happens only at the API boundary (toJSON plugin / zod input).
 */
export const toMinor = (major: number) => Math.round(major * 100)
export const toMajor = (minor: number | null | undefined) => (minor === null || minor === undefined ? minor : minor / 100)
/** Percentage of an amount, rounded half-up to the nearest minor unit. */
export const pctOf = (minor: number, pct: number) => Math.round((minor * pct) / 100)
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
