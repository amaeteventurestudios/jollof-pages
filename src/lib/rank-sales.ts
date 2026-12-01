/**
 * Turns an Amazon Best Sellers Rank into roughly how many copies a day a book sells. Amazon does
 * not publish this, so it is an estimate: a smooth curve through published sample points (the
 * Kindlepreneur sales calculator examples the owner shared, December 2026: rank 155 ≈ 723 a day,
 * 268 ≈ 386, 368 ≈ 237, 552 ≈ 164, 1,810 ≈ 94, 10,567 ≈ 15, 66,433 ≈ 4), with the far ends filled
 * in so the curve keeps falling. Both stores use the same curve for now; it will be tuned against
 * real KDP sales reports. Always show the result as an estimate.
 */
const POINTS: [rank: number, perDay: number][] = [
  [1, 5000],
  [10, 2200],
  [50, 1100],
  [155, 723],
  [268, 386],
  [368, 237],
  [552, 164],
  [1810, 94],
  [10567, 15],
  [66433, 4],
  [200000, 1],
  [500000, 0.3],
  [2000000, 0.05],
];

/** Estimated copies a day for a rank: straight lines between the points on a log-log scale. */
export function salesPerDay(rank: number): number {
  if (!(rank > 0)) return 0;
  if (rank <= POINTS[0][0]) return POINTS[0][1];
  for (let i = 1; i < POINTS.length; i++) {
    const [r1, s1] = POINTS[i - 1];
    const [r2, s2] = POINTS[i];
    if (rank <= r2) {
      const t = (Math.log(rank) - Math.log(r1)) / (Math.log(r2) - Math.log(r1));
      return Math.exp(Math.log(s1) + t * (Math.log(s2) - Math.log(s1)));
    }
  }
  return POINTS[POINTS.length - 1][1];
}

/** "about 12 a day", "about 1 a day", "less than 1 a day". */
export function perDayText(n: number): string {
  if (n < 1) return "less than 1 a day";
  const r =
    n < 20
      ? Math.round(n)
      : n < 200
        ? Math.round(n / 5) * 5
        : Math.round(n / 50) * 50;
  return `about ${r.toLocaleString("en-US")} a day`;
}
