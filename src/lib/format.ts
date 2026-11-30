/** 23 → "23", 0.5 → "0.5", 222.5 → "222.5" */
export const formatPoints = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ''));
