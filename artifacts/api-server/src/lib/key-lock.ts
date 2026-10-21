/** Runs jobs that share a key one after the other (different keys run in parallel). Used so two webhooks for one alarm cannot both create it. */
export function keyLock() {
  const tails = new Map<string, Promise<unknown>>();
  return function run<T>(key: string, job: () => Promise<T>): Promise<T> {
    const prev = tails.get(key) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(job);
    const tail = next.catch(() => undefined);
    tails.set(key, tail);
    void tail.then(() => { if (tails.get(key) === tail) tails.delete(key); });
    return next;
  };
}
