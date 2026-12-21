/** Analysis limits (05 §3.12). */
export interface Limits {
  /** Files seen in discovery. */
  maxFiles: number;
  /** Files parsed. */
  maxSourceFiles: number;
  /** Per-file parse size limit, in bytes. */
  maxParseBytes: number;
  maxImportsPerFile: number;
  /** Whole analysis; 0 means no timeout. */
  timeoutMs: number;
}

export const LOCAL_LIMITS: Limits = {
  maxFiles: 500_000,
  maxSourceFiles: 200_000,
  maxParseBytes: 2 * 1024 * 1024,
  maxImportsPerFile: 5_000,
  timeoutMs: 0,
};

export const HOSTED_LIMITS: Limits = {
  maxFiles: 50_000,
  maxSourceFiles: 20_000,
  maxParseBytes: 1024 * 1024,
  maxImportsPerFile: 2_000,
  timeoutMs: 180_000,
};
