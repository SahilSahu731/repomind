import { describe, expect, it, vi } from "vitest";
import { withDeadline } from "./deadline";

describe("withDeadline", () => {
  it("returns the work's result when it is fast enough", async () => {
    await expect(withDeadline(Promise.resolve("fast"), 50, "fallback")).resolves.toBe("fast");
  });

  it("returns the fallback when the work is too slow", async () => {
    vi.useFakeTimers();
    const slow = new Promise<string>((resolve) => setTimeout(() => resolve("slow"), 10_000));
    const result = withDeadline(slow, 4000, "fallback");
    await vi.advanceTimersByTimeAsync(4000);
    await expect(result).resolves.toBe("fallback");
    vi.useRealTimers();
  });
});
