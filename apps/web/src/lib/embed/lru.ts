/**
 * A small least-recently-used cache of promises, bounded by total weight. Concurrent requests for a
 * key share one load; a failed load is forgotten so the next request tries again.
 */
export class LoadCache<T> {
  private readonly entries = new Map<string, { value: Promise<T>; weight: number }>();
  private total = 0;
  constructor(private readonly maxWeight: number) {}

  has(key: string): boolean {
    return this.entries.has(key);
  }

  get(key: string, weight: number, load: () => Promise<T>): Promise<T> {
    const hit = this.entries.get(key);
    if (hit) {
      this.entries.delete(key);
      this.entries.set(key, hit);
      return hit.value;
    }
    const entry = { value: load(), weight };
    this.entries.set(key, entry);
    this.total += weight;
    entry.value.catch(() => {
      if (this.entries.get(key) === entry) this.drop(key);
    });
    for (const old of this.entries.keys()) {
      if (this.total <= this.maxWeight || old === key) break;
      this.drop(old);
    }
    return entry.value;
  }

  private drop(key: string): void {
    this.total -= this.entries.get(key)?.weight ?? 0;
    this.entries.delete(key);
  }

  get size(): number {
    return this.entries.size;
  }
}

/** Lets one caller through per key and window (one process). */
export class Throttle {
  private readonly last = new Map<string, number>();
  constructor(private readonly windowMs: number) {}

  take(key: string, now: number): boolean {
    const at = this.last.get(key);
    if (at !== undefined && now - at < this.windowMs) return false;
    if (this.last.size >= 5_000) this.last.clear();
    this.last.set(key, now);
    return true;
  }
}
