/**
 * DateInput island: an `effect/ui/kit` `DatePicker` bound to a string signal holding an
 * ISO date (`YYYY-MM-DD`, "" = no date).
 */
import { DateTime, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html as EffectHtml } from "effect/ui/html";
import { DatePicker as KitDatePicker } from "effect/ui/kit";
import { styles as formStyles } from "../form.ts";
import { sxAttrs } from "../sx.ts";
import { Icon } from "../icons.ts";
import { shared } from "../shared.ts";
import { IslandEnvelopeSchema, IslandEvent, type IslandEnvelope } from "./host.ts";
import * as Island from "./Island.ts";

export interface DateInputProps {
  /** Accessible name of the input. */
  readonly label: string;
  readonly placeholder?: string | undefined;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const parseIsoDate = (raw: unknown): DateTime.Utc | null => {
  if (typeof raw !== "string" || !ISO_DATE.test(raw)) return null;
  try {
    return DateTime.makeUnsafe(`${raw}T00:00:00Z`);
  } catch {
    return null;
  }
};

const formatIsoDate = (date: DateTime.Utc | null): string => {
  if (!date) return "";
  const parts = DateTime.toPartsUtc(date);
  const y = String(parts.year).padStart(4, "0");
  const m = String(parts.month).padStart(2, "0");
  const d = String(parts.day).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const startOfMonth = (date: DateTime.Utc): DateTime.Utc => {
  const parts = DateTime.toPartsUtc(date);
  const y = String(parts.year).padStart(4, "0");
  const m = String(parts.month).padStart(2, "0");
  return DateTime.makeUnsafe(`${y}-${m}-01T00:00:00Z`);
};

const todayUtc = (): DateTime.Utc => {
  const now = new Date();
  const y = String(now.getFullYear()).padStart(4, "0");
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return DateTime.makeUnsafe(`${y}-${m}-${d}T00:00:00Z`);
};

const Message = UiSchema.TaggedEnum({
  RequestedOpen: {},
  RequestedClose: {},
  RequestedMonth: { month: Schema.DateTimeUtc },
  Picked: { date: Schema.NullOr(Schema.DateTimeUtc) },
});

const DateComponent = EffectHtml.component({
  name: "DateInputIsland",
  props: IslandEnvelopeSchema,
  model: Schema.Struct({
    open: Schema.Boolean,
    month: Schema.DateTimeUtc,
  }),
  message: Message,
  events: IslandEvent,
}).make({
  init: ({ props }) => {
    const parsed = parseIsoDate((props as IslandEnvelope<DateInputProps>).value);
    return {
      open: false,
      month: startOfMonth(parsed ?? todayUtc()),
    };
  },
  update: {
    RequestedOpen: ($) => {
      const parsed = parseIsoDate(($.props as IslandEnvelope<DateInputProps>).value);
      return $.evolve({
        open: true,
        month: parsed ? startOfMonth(parsed) : $.model.month,
      });
    },
    RequestedClose: ($) => $.evolve({ open: false }),
    RequestedMonth: ($, { month }) => $.evolve({ month }),
    Picked: ($, { date }) =>
      $.evolve({
        open: false,
        month: date ? startOfMonth(date) : $.model.month,
      }).emit(IslandEvent.SetValue({ value: formatIsoDate(date) })),
  },
  view: (h, model) => {
    const env = h.props as IslandEnvelope<DateInputProps>;
    const props = env.props;
    const value = parseIsoDate(env.value);
    const invalid = env.attrs["aria-invalid"] === "true";

    return KitDatePicker(h, {
      props: {
        value,
        open: model.open,
        month: model.month,
        today: todayUtc(),
        sideOffset: 4,
      },
      onEmit: {
        RequestedOpen: () => Message.RequestedOpen(),
        RequestedClose: () => Message.RequestedClose(),
        RequestedMonth: ({ month }) => Message.RequestedMonth({ month }),
        Picked: ({ date }) => Message.Picked({ date }),
      },
      view: (dp) => {
        let input = dp
          .input(h.input.attrs(sxAttrs(shared.control, formStyles.comboInput)))
          .attr("aria-label", props.label);
        if (props.placeholder) input = input.attr("placeholder", props.placeholder);
        if (invalid) input = input.attr("aria-invalid", "true").attr("data-invalid", "");

        const month = dp.months[0];

        return h.div.attrs(sxAttrs(formStyles.inputWithButton)).children(
          input,
          dp
            .trigger(h.button.attrs(sxAttrs(formStyles.inlineButton, shared.focusRing)))
            .attr("aria-label", "Open calendar")
            .children(Icon(h, { name: "calendar", size: 15 })),
          dp.positioner(h.div.attrs(sxAttrs(formStyles.positioner))).children(
            dp.open
              ? dp.popup(h.div.attrs(sxAttrs(formStyles.popup, formStyles.calendar))).children(
                  dp.root(h.div).children(
                    h.div
                      .attrs(sxAttrs(formStyles.calendarHeader))
                      .children(
                        dp
                          .previous(
                            h.button.attrs(sxAttrs(formStyles.calendarNav, shared.focusRing)),
                          )
                          .children(Icon(h, { name: "chevronLeft", size: 15 })),
                        month
                          .heading(h.div.attrs(sxAttrs(formStyles.calendarHeading)))
                          .children(month.title),
                        dp
                          .next(h.button.attrs(sxAttrs(formStyles.calendarNav, shared.focusRing)))
                          .children(Icon(h, { name: "chevronRight", size: 15 })),
                      ),
                    month.grid(h.table.attrs(sxAttrs(formStyles.calendarGrid))).children(
                      h.thead.children(
                        h.tr.children(
                          ...dp.weekdays.map((wd, idx) =>
                            dp
                              .weekday({
                                element: h.th.key(String(idx)).attrs(sxAttrs(formStyles.weekday)),
                                index: idx,
                              })
                              .children(wd.short),
                          ),
                        ),
                      ),
                      h.tbody.children(
                        ...month.weeks.map((week, wIdx) =>
                          h.tr.key(String(wIdx)).children(
                            ...week.map((day) => {
                              const dayKey = formatIsoDate(day);
                              const dayNum = String(DateTime.toPartsUtc(day).day);
                              return month.cell({ element: h.td.key(dayKey), date: day }).children(
                                month
                                  .day({
                                    element: h.button
                                      .key(dayKey)
                                      .attrs(sxAttrs(formStyles.day, shared.focusRing)),
                                    date: day,
                                  })
                                  .children(dayNum),
                              );
                            }),
                          ),
                        ),
                      ),
                    ),
                  ),
                )
              : undefined,
          ),
        );
      },
    });
  },
});

export const DateInput = Island.make<DateInputProps>(
  "date",
  (h, props, host) => {
    const val = typeof host.value === "string" ? host.value : "";
    const invalid = host.attr("aria-invalid") === "true";
    let input = h.input
      .attr("type", "text")
      .attr("aria-label", props.label)
      .attr("value", val)
      .attrs(sxAttrs(shared.control, formStyles.comboInput));
    if (props.placeholder) input = input.attr("placeholder", props.placeholder);
    if (invalid) input = input.attr("aria-invalid", "true").attr("data-invalid", "");
    return h.div.attrs(sxAttrs(formStyles.inputWithButton)).children(
      input,
      h.button
        .attr("type", "button")
        .attr("aria-label", "Open calendar")
        .attrs(sxAttrs(formStyles.inlineButton, shared.focusRing))
        .children(Icon(h, { name: "calendar", size: 15 })),
    );
  },
  DateComponent,
);
