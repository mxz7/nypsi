export type PlinkoJobData = { payouts: number[] } & (
  | { type: "preview" }
  /** One path per ball, where each entry is true when the ball bounces right */
  | { type: "drop"; paths: boolean[][] }
);

export interface PlinkoJobResult {
  /** Length of the animation in milliseconds */
  duration: number;
}
