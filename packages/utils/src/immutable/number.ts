/** `a + b + c + ...` */
export function add(...a: number[]): number;
export function add(...a: string[]): string;
export function add(...a: any[]): string | number {
  // no initial value: starting from 0 would prefix strings with "0"
  return a.length ? a.reduce((x, y) => x + y) : 0;
}

/** `a - b - c - ...` */
export const substract = (a: number, ...b: number[]): number => {
  for (const n of b) {
    a -= n;
  }
  return a;
};

/** `a * b * c * ...` */
export const multiply = (a: number, ...b: number[]): number => {
  for (const n of b) {
    a *= n;
  }
  return a;
};

/** `a / b / c / ...` */
export const divide = (a: number, ...b: number[]): number => {
  for (const n of b) {
    a /= n;
  }
  return a;
};

/** `a ** b ** c ** ...` */
export const power = (a: number, ...b: number[]): number => {
  for (const n of b) {
    a = a ** n;
  }
  return a;
};

/** clamp a number value between two other values */
export const clamp = (n: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, n));
