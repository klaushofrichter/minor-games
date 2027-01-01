export type Color = "red" | "black" | "green";
export type BetType = "straight" | "red" | "black" | "odd" | "even" | "low" | "high" | "dozen" | "column";
export interface Bet {
  type: BetType;
  target?: number; // straight: 0–36, dozen: 1–3, column: 1–3
  amount: number;
}
export const WHEEL_ORDER: readonly number[];
export const RED: ReadonlySet<number>;
export const colorOf: (n: number) => Color;
export const PAYOUT: Record<BetType, number>;
export function validBet(type: unknown, target: unknown): string | null;
export function wins(bet: Pick<Bet, "type" | "target">, n: number): boolean;
export const returnFor: (bet: Bet, n: number) => number;
export const betKey: (b: Pick<Bet, "type" | "target">) => string;
export const SPIN_MS: number;
