/**
 * Browser entry point for `apps/electric-board` client leaves.
 *
 * Bundled on the fly with `esbuild` and served at `/client-leaves.js` alongside
 * `/_electric/electric.js`. Keeps the board's main logic 100% server-hosted
 * while mounting zero-latency `effect/ui/kit` leaves on the client.
 */
import { registerClientLeaves } from "@effect-datastar/electric/browser.ts";
import { PriorityPicker, PriorityPickerLeaf } from "./PriorityPicker.ts";

registerClientLeaves({
  [PriorityPickerLeaf.name]: PriorityPicker,
});
