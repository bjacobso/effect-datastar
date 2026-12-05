/**
 * The islands this app uses, one module each, so the browser loads only the ones a
 * page has (see `loaders.ts`). The server imports them from here for placeholders.
 */
import type * as Island from "./Island.ts";
import { DateInput } from "./date.ts";
import { Dialog } from "./dialog.ts";
import { MultiSelect } from "./multiselect.ts";
import { Select } from "./select.ts";
import { Theme } from "./theme.ts";

export { DateInput, type DateInputProps } from "./date.ts";
export { Dialog, type DialogProps } from "./dialog.ts";
export { MultiSelect, type MultiSelectProps, MultiSelectValue } from "./multiselect.ts";
export { Select, type SelectProps } from "./select.ts";
export { Theme } from "./theme.ts";

/** Every island. `loaders.ts` must have a loader for each name (checked in a test). */
export const all: ReadonlyArray<Island.Island<never>> = [
  Select as Island.Island<never>,
  Dialog as Island.Island<never>,
  Theme as Island.Island<never>,
  DateInput as Island.Island<never>,
  MultiSelect as Island.Island<never>,
];
