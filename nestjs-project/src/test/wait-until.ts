import { setTimeout as sleep } from 'node:timers/promises';

const CHECK_INTERVAL_MS = 100;

/** Espera a condição ser verdadeira e falha quando o prazo termina. */
export async function waitUntil(
  condition: () => boolean | Promise<boolean>,
  timeoutMs = 20_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > deadline) {
      throw new Error(`Condition not met in ${timeoutMs} ms`);
    }
    await sleep(CHECK_INTERVAL_MS);
  }
}
