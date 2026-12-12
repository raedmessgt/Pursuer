export class TtlCache<V> {
  private readonly values = new Map<string, { value: V; expiresAt: number }>()

  constructor(private readonly ttlMs: number, private readonly now: () => number = () => Date.now()) {}

  get(key: string): V | undefined {
    const entry = this.values.get(key)
    if (!entry) return undefined
    if (entry.expiresAt <= this.now()) {
      this.values.delete(key)
      return undefined
    }
    return entry.value
  }

  set(key: string, value: V) {
    if (this.ttlMs <= 0) return
    this.values.set(key, { value, expiresAt: this.now() + this.ttlMs })
  }
}

export async function mapWithConcurrency<T, R>(items: T[], concurrency: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const lanes = Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await worker(items[index]!)
    }
  })
  await Promise.all(lanes)
  return results
}
