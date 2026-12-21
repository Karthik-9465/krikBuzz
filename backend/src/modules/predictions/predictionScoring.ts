export const ALLOWED_BUCKETS = ["0-5", "6-10", "11+"] as const;

export type PredictionBucket = (typeof ALLOWED_BUCKETS)[number];

/**
 * Maps total runs in an over (including extras) to its exact bucket.
 * Boundaries:
 *   0-5  -> runs <= 5
 *   6-10 -> 6 <= runs <= 10
 *   11+  -> runs >= 11
 */
export function bucketForRuns(totalRuns: number): PredictionBucket {
  if (totalRuns <= 5) return "0-5";
  if (totalRuns <= 10) return "6-10";
  return "11+";
}

/**
 * Scores a fan prediction against actual over runs (including extras).
 * - Exact bucket match: 10 points
 * - Adjacent bucket:     3 points
 * - Otherwise:           0 points
 */
export function scorePrediction(
  predicted: PredictionBucket,
  totalRuns: number
): number {
  const actual = bucketForRuns(totalRuns);
  if (predicted === actual) return 10;

  const predIdx = ALLOWED_BUCKETS.indexOf(predicted);
  const actualIdx = ALLOWED_BUCKETS.indexOf(actual);
  if (Math.abs(predIdx - actualIdx) === 1) return 3;

  return 0;
}
