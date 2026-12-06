import type { TaskDue } from "./contracts.ts";

export interface DueInterpretation {
  due: TaskDue;
  raw: string | null;
  ambiguous: boolean;
  message: string;
}

interface CivilDateTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const WEEKDAYS: Record<string, number> = {
  日: 0,
  天: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
};

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function dateKey(year: number, month: number, day: number): string {
  return `${year}-${pad(month)}-${pad(day)}`;
}

function zonedParts(date: Date, timeZone: string): CivilDateTime & { weekday: number } {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(
    formatter
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  const weekdayText = parts.weekday ?? "Sun";
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    weekday: weekdayMap[weekdayText] ?? 0,
  };
}

function utcFromCivil(value: CivilDateTime): number {
  return Date.UTC(value.year, value.month - 1, value.day, value.hour, value.minute);
}

export function zonedDateTimeToMillis(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): number {
  const desired = utcFromCivil({ year, month, day, hour, minute });
  let guess = desired;
  for (let index = 0; index < 4; index++) {
    const actual = zonedParts(new Date(guess), timeZone);
    const correction = desired - utcFromCivil(actual);
    if (correction === 0) break;
    guess += correction;
  }
  return guess;
}

function addCivilDays(
  parts: Pick<CivilDateTime, "year" | "month" | "day">,
  days: number,
): Pick<CivilDateTime, "year" | "month" | "day"> {
  const value = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return {
    year: value.getUTCFullYear(),
    month: value.getUTCMonth() + 1,
    day: value.getUTCDate(),
  };
}

function parseClock(raw: string): { hour: number; minute: number } | null {
  const match = /(?:^|\s)(上午|下午|晚上|中午)?\s*(\d{1,2})(?::|点|时)(\d{1,2})?/.exec(raw);
  if (!match) return null;
  let hour = Number(match[2]);
  const minute = Number(match[3] ?? 0);
  if (match[1] === "下午" || match[1] === "晚上") {
    if (hour < 12) hour += 12;
  } else if (match[1] === "中午" && hour < 11) {
    hour += 12;
  }
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}

export function interpretDueRaw(
  raw: string | null,
  sentAt: string | null,
  timeZone: string,
): DueInterpretation {
  const text = raw?.trim() ?? "";
  if (!text) {
    return {
      raw: null,
      due: { precision: "none" },
      ambiguous: false,
      message: "未注明期限。",
    };
  }
  const safeZone = timeZone || "Asia/Shanghai";
  const sentDate = sentAt ? new Date(sentAt) : null;
  if (!sentDate || Number.isNaN(sentDate.getTime())) {
    return {
      raw: text,
      due: { precision: "none" },
      ambiguous: true,
      message: "缺少有效发件时间，请人工选择期限。",
    };
  }
  const sent = zonedParts(sentDate, safeZone);
  const clock = parseClock(text);

  let target: Pick<CivilDateTime, "year" | "month" | "day"> | null = null;
  let ambiguous = false;

  const fullDate = /(\d{4})\s*[年./-]\s*(\d{1,2})\s*[月./-]\s*(\d{1,2})\s*日?/.exec(text);
  const monthDay = /(?:^|\D)(\d{1,2})\s*月\s*(\d{1,2})\s*日?/.exec(text);
  const isoDate = /(?:^|\D)(\d{4})-(\d{2})-(\d{2})(?:\D|$)/.exec(text);

  if (fullDate || isoDate) {
    const match = fullDate ?? isoDate!;
    target = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  } else if (monthDay) {
    target = { year: sent.year, month: Number(monthDay[1]), day: Number(monthDay[2]) };
  } else if (/今天|今日/.test(text)) {
    target = addCivilDays(sent, 0);
  } else if (/明天|明日/.test(text)) {
    target = addCivilDays(sent, 1);
  } else if (/后天/.test(text)) {
    target = addCivilDays(sent, 2);
  } else {
    const weekdayMatch = /(下周|本周|这周)?\s*(?:周|星期)([一二三四五六日天])/.exec(text);
    if (weekdayMatch) {
      const targetWeekday = WEEKDAYS[weekdayMatch[2]];
      if (weekdayMatch[1] === "下周") {
        const toNextMonday = ((8 - sent.weekday) % 7) || 7;
        const nextMonday = addCivilDays(sent, toNextMonday);
        target = addCivilDays(nextMonday, (targetWeekday + 6) % 7);
      } else if (weekdayMatch[1] === "本周" || weekdayMatch[1] === "这周") {
        target = addCivilDays(sent, targetWeekday - sent.weekday);
        ambiguous = targetWeekday < sent.weekday;
      } else {
        target = addCivilDays(sent, (targetWeekday - sent.weekday + 7) % 7);
        ambiguous = targetWeekday === sent.weekday;
      }
    }
  }

  if (!target) {
    return {
      raw: text,
      due: { precision: "none" },
      ambiguous: true,
      message: "无法可靠解释该期限，请保留原话并人工选择。",
    };
  }

  const value =
    clock === null
      ? dateKey(target.year, target.month, target.day)
      : `${dateKey(target.year, target.month, target.day)}T${pad(clock.hour)}:${pad(clock.minute)}`;
  const precision = clock === null ? "date" : "datetime";
  const due: TaskDue =
    clock === null
      ? { precision: "date", value, timeZone: safeZone }
      : { precision: "datetime", value, timeZone: safeZone };
  return {
    raw: text,
    due,
    ambiguous,
    message:
      clock === null
        ? "只识别到日期，具体截止时刻待确认。"
        : "已按发件时间和账号时区解释，请确认。",
  };
}

export function dueToMillis(due: TaskDue): number | null {
  if (due.precision === "none") return null;
  if (due.precision === "date") {
    const [year, month, day] = due.value.split("-").map(Number);
    return zonedDateTimeToMillis(year, month, day, 23, 59, due.timeZone);
  }
  if (/[zZ]|[+-]\d{2}:\d{2}$/.test(due.value)) {
    const parsed = Date.parse(due.value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(due.value);
  if (!match) return null;
  return zonedDateTimeToMillis(
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    due.timeZone,
  );
}

export function localDateKey(millis: number, timeZone: string): string {
  const parts = zonedParts(new Date(millis), timeZone);
  return dateKey(parts.year, parts.month, parts.day);
}

export function formatDue(due: TaskDue, locale = "zh-CN"): string {
  if (due.precision === "none") return "未注明";
  const [date, time] = due.value.split("T");
  if (due.precision === "date") {
    return new Intl.DateTimeFormat(locale, {
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${date}T00:00:00Z`));
  }
  const millis = dueToMillis(due);
  if (millis === null) return due.value;
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: due.timeZone,
  }).format(new Date(millis));
}

export function formatReminder(millis: number | null, timeZone: string, locale = "zh-CN"): string {
  if (millis === null) return "未设置";
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(new Date(millis));
}
