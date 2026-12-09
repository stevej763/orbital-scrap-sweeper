const SUFFIXES = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi'];

export function fmt(n: number): string {
  n = Math.floor(n);
  if (n < 10000) return n.toLocaleString('en-US');
  let i = 0;
  let v = n;
  while (v >= 1000 && i < SUFFIXES.length - 1) {
    v /= 1000;
    i++;
  }
  return `${v.toFixed(v < 100 ? 2 : 1)}${SUFFIXES[i]}`;
}
