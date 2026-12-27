/** The parts of next/headers, next/server, next/cache and next/navigation that the booking code uses. */

const jar = new Map<string, string>();

export async function cookies() {
  return {
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
  };
}

/** Every request comes from a new address, so nobody runs into the rate limit while playing. */
export async function headers() {
  return new Headers({ "x-real-ip": crypto.randomUUID() });
}

/** Runs after the response has been sent. */
export function after(task: () => Promise<unknown>) {
  setTimeout(task);
}

export const revalidatePath = () => {};
export const cacheLife = () => {};
export const cacheTag = () => {};

export function redirect(url: string): never {
  throw new Error(`redirect to ${url}`);
}
