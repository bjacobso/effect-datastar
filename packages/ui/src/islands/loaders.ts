/**
 * Browser only: each island's code, by name, as a dynamic import. esbuild splits every
 * one into its own chunk so a page downloads only the islands it renders.
 */
import type { Island } from "./Island.ts";

export const loaders: Readonly<Record<string, () => Promise<Island<never>>>> = {
  select: () => import("./select.ts").then((m) => m.Select as Island<never>),
  dialog: () => import("./dialog.ts").then((m) => m.Dialog as Island<never>),
  theme: () => import("./theme.ts").then((m) => m.Theme as Island<never>),
  date: () => import("./date.ts").then((m) => m.DateInput as Island<never>),
  multiselect: () => import("./multiselect.ts").then((m) => m.MultiSelect as Island<never>),
};
