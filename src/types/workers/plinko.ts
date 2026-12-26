export type PlinkoJobData = { payouts: number[] } & (
  | { type: "preview" }
  /** Each path entry is true when the ball bounces right */
  | { type: "drop"; path: boolean[] }
);

export interface PlinkoJobResult {
  /** Length of the animation in milliseconds */
  duration: number;
}
