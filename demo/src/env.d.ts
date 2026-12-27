/// <reference types="vite/client" />

declare module "virtual:postgres" {
  const files: { url: string; bytes: number; packed: boolean }[];
  export default files;
}

declare module "*?server" {
  const actions: Record<string, (...args: unknown[]) => Promise<unknown>>;
  export = actions;
}
