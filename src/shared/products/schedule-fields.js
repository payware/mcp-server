/**
 * When a price schedule applies: the fields create and update share, for merchants and ISVs
 * (server docs/price-schedules.md, ScheduleRequest).
 */

const LOCAL_OR_ISO = "^\\d{4}-\\d{2}-\\d{2}([ T]\\d{2}:\\d{2}(:\\d{2}(\\.\\d{1,9})?)?(Z|[+-]\\d{2}:\\d{2})?)?$";
const WEEKDAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];

/** The body fields these properties fill, in the order they are sent. */
export const SCHEDULE_TIME_FIELDS = [
  'dateFrom', 'dateTo', 'frequency', 'repeatEvery', 'daysOfWeek', 'monthDays', 'monthWeek', 'monthWeekday', 'windows',
  'excludedDates'
];

export const SCHEDULE_TIME_PROPS = {
  dateFrom: {
    type: "string",
    pattern: LOCAL_OR_ISO,
    description: "Start, in the product's time zone: YYYY-MM-DD, or YYYY-MM-DD HH:MM[:SS] for a time of day, or ISO 8601 with an offset or Z. Not before today. A recurring schedule takes a date here and its times in windows. On create, left out: today, or one month before dateTo plus a day when that is later"
  },
  dateTo: {
    type: "string",
    pattern: LOCAL_OR_ISO,
    description: "End, in the same forms. A date includes that whole day; a time is not included. At most one year after dateFrom. On create, left out: ONE MONTH after dateFrom, less a day - also for a recurring schedule. When the user names no end, give the end you mean and tell them when the schedule ends"
  },
  frequency: {
    type: "string",
    enum: ['ONCE', 'DAILY', 'WEEKLY', 'MONTHLY'],
    description: "ONCE: one period from dateFrom to dateTo. DAILY, WEEKLY, MONTHLY: at the times in windows, on the days the rule names, between them. On create, left out: ONCE, or DAILY when windows are given. Fields of another frequency are refused (ERR_INVALID_SCHEDULE_RECURRENCE)"
  },
  repeatEvery: {
    type: "integer",
    minimum: 1,
    maximum: 366,
    description: "Every N days, weeks or months. 1 when left out on create, and when an update changes the frequency. Weeks run Monday to Sunday, counted from the week of dateFrom"
  },
  daysOfWeek: {
    type: "array",
    items: { type: "string", enum: WEEKDAYS },
    description: "WEEKLY, required: the days"
  },
  monthDays: {
    type: "array",
    items: { type: "integer", minimum: 1, maximum: 31 },
    description: "MONTHLY by date, e.g. [1, 15]. A month without the day is skipped. Not together with monthWeek"
  },
  monthWeek: {
    type: "integer",
    enum: [-1, 1, 2, 3, 4, 5],
    description: "MONTHLY by weekday, with monthWeekday: which one in the month, 1 to 5, or -1 for the last"
  },
  monthWeekday: {
    type: "string",
    enum: WEEKDAYS,
    description: "MONTHLY by weekday, with monthWeek"
  },
  windows: {
    type: "array",
    maxItems: 24,
    items: {
      type: "object",
      properties: {
        start: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$", description: "HH:MM, included" },
        end: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$", description: "HH:MM, not included. At or before start: on the next day" }
      },
      required: ["start", "end"]
    },
    description: "The times of day a recurring schedule applies, in the product's time zone. On create, left out: the whole day. On update, left out: unchanged, and an empty list makes it apply all day"
  },
  excludedDates: {
    type: "array",
    maxItems: 366,
    items: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    description: "Days (YYYY-MM-DD) on which no window of a recurring schedule starts. One that started the evening before still runs past midnight"
  }
};

export const SCHEDULE_TIME_RULES = "Every date and time is in the product's time zone and keeps the same local time when the clocks change. A start is included and an end is not, so 14:00-15:00 and 15:00-16:00 never overlap. A discount that leaves nothing to pay is refused (ERR_SCHEDULE_PRICE_ZERO), and so is a schedule that would never apply (ERR_SCHEDULE_NEVER_APPLIES).";

export const SCHEDULE_UPDATE_RULES = "Only provide the fields you want to change: payware keeps every stored value the request leaves out, the other date included. A running schedule can be changed and ended early; a new date before today is refused (ERR_INVALID_ACTIVE_FROM_DATE, ERR_INVALID_ACTIVE_TO_DATE). A new frequency drops the days of the old one and sets repeatEvery back to 1; windows and excludedDates stay. ONCE drops the whole recurrence. windows: [] makes the price apply all day, and excludedDates: [] removes the days off.";

/** The fields given, for the request body. An empty list is sent: it clears the stored one. */
export function scheduleTimes(args) {
  return Object.fromEntries(SCHEDULE_TIME_FIELDS.filter(f => args[f] !== undefined).map(f => [f, args[f]]));
}

/** When it applies, as text lines for a tool's answer. A server that does not send the local fields gets its UTC dates. */
export function describeScheduleTimes(schedule) {
  if (!schedule.localFrom) {
    return `- From: ${schedule.dateFrom}\n- To: ${schedule.dateTo}`;
  }
  const lines = [
    `- From: ${schedule.localFrom}`,
    `- To: ${schedule.localTo}`,
    `- Time zone: ${schedule.timeZone}`
  ];
  const rule = describeRecurrence(schedule);
  if (rule) {
    lines.push(`- Repeats: ${rule}`);
  }
  if (Number(schedule.salePrice) === 0 && Number(schedule.regularPrice) > 0) {
    lines.push('- Not applied: the correction leaves nothing to pay, so the product sells at its regular price');
  } else if (schedule.running) {
    lines.push(`- Applies now, until ${schedule.nextWindow?.endsAt}`);
  } else {
    lines.push(schedule.nextWindow ? `- Next: ${schedule.nextWindow.startsAt} to ${schedule.nextWindow.endsAt}` : '- Over');
  }
  return lines.join('\n');
}

function describeRecurrence({ frequency, repeatEvery, daysOfWeek, monthDays, monthWeek, monthWeekday, windows, excludedDates }) {
  if (!frequency || frequency === 'ONCE') {
    return '';
  }
  const parts = [`${frequency}${repeatEvery > 1 ? `, every ${repeatEvery}` : ''}`];
  if (daysOfWeek?.length) parts.push(`on ${daysOfWeek.join(', ')}`);
  if (monthDays?.length) parts.push(`on day ${monthDays.join(', ')}`);
  if (monthWeekday) parts.push(`on the ${monthWeek === -1 ? 'last' : `${monthWeek}.`} ${monthWeekday}`);
  if (windows?.length) parts.push(`at ${windows.map(w => `${w.start}-${w.end}`).join(', ')}`);
  if (excludedDates?.length) parts.push(`except ${excludedDates.join(', ')}`);
  return parts.join(' ');
}
