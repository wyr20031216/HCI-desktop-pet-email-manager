import assert from "node:assert/strict";
import test from "node:test";
import {
  dueToMillis,
  interpretDueRaw,
  localDateKey,
  zonedDateTimeToMillis,
} from "../dates.ts";

const zone = "Asia/Shanghai";

test("converts zoned civil time to the expected instant", () => {
  const actual = zonedDateTimeToMillis(2026, 12, 9, 17, 0, zone);
  assert.equal(actual, Date.parse("2026-12-09T17:00:00+08:00"));
});

test("interprets an explicit date and time without inventing values", () => {
  const parsed = interpretDueRaw(
    "2026-12-09 17:00",
    "2026-12-07T09:00:00+08:00",
    zone,
  );
  assert.equal(parsed.due.precision, "datetime");
  assert.deepEqual(parsed.due, {
    precision: "datetime",
    value: "2026-12-09T17:00",
    timeZone: zone,
  });
  assert.equal(parsed.ambiguous, false);
});

test("interprets a weekday as a date-only deadline", () => {
  const parsed = interpretDueRaw(
    "周三前",
    "2026-12-07T09:00:00+08:00",
    zone,
  );
  assert.deepEqual(parsed.due, {
    precision: "date",
    value: "2026-12-09",
    timeZone: zone,
  });
  assert.match(parsed.message, /截止时刻待确认/);
});

test("keeps unknown relative dates unresolved when sentAt is absent", () => {
  const parsed = interpretDueRaw("下周三前", null, zone);
  assert.equal(parsed.due.precision, "none");
  assert.equal(parsed.ambiguous, true);
  assert.equal(parsed.raw, "下周三前");
});

test("date-only deadlines retain local date precision", () => {
  const millis = zonedDateTimeToMillis(2026, 12, 9, 23, 59, zone);
  assert.equal(localDateKey(millis, zone), "2026-12-09");
  assert.equal(
    dueToMillis({ precision: "date", value: "2026-12-09", timeZone: zone }),
    millis,
  );
});
