export async function notifyObservers(observers: readonly (() => Promise<void>)[]): Promise<void> {
  await Promise.allSettled(observers.map((observer) => observer()));
}
