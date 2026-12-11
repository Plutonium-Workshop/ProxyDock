import type { Engine } from "./types";

/**
 * Every file in ./defs is an engine. Drop in a new file that default-exports
 * an Engine and it appears on the home screen; no registry edit needed.
 */
const modules = import.meta.glob<{ default: Engine }>("./defs/*.ts", {
  eager: true,
});

export const engines: Engine[] = Object.values(modules)
  .map((module) => module.default)
  .sort((a, b) => a.order - b.order);
