/** Design tokens (roadmap 02). Expanded into the full token set in S06. */
export const tokens = {
  radius: { sm: "4px", md: "8px", lg: "12px" },
  space: { 1: "4px", 2: "8px", 3: "12px", 4: "16px", 6: "24px", 8: "32px" },
} as const;

export type Tokens = typeof tokens;
