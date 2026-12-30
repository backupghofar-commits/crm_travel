import test from "node:test";
import assert from "node:assert/strict";
import {
  addDays,
  computeDateTimeDuration,
  computeDurationDays,
  extractTimeFromEtaEtd,
  normalizeTimeHHmm,
} from "../src/lib/calc.ts";

test("normalizeTimeHHmm validates 24-hour HH:mm strings", () => {
  assert.equal(normalizeTimeHHmm("14:30"), "14:30");
  assert.equal(normalizeTimeHHmm("00:05"), "00:05");
  assert.equal(normalizeTimeHHmm("23:59"), "23:59");
  assert.equal(normalizeTimeHHmm("25:00", "14:00"), "14:00");
  assert.equal(normalizeTimeHHmm("invalid"), "");
});

test("extractTimeFromEtaEtd parses embedded ETA/ETD time strings", () => {
  assert.equal(extractTimeFromEtaEtd("Bandara JED (ETA 14:30)"), "14:30");
  assert.equal(extractTimeFromEtaEtd("8:05 / CGK-MED"), "08:05");
  assert.equal(extractTimeFromEtaEtd("Bandara JED"), "");
});

test("computeDateTimeDuration calculates multi-day and same-day durations accurately", () => {
  const multi = computeDateTimeDuration({
    startDate: "2026-12-14",
    endDate: "2026-12-18",
    startTime: "14:00",
    endTime: "12:00",
  });
  assert.equal(multi.days, 4);
  assert.equal(multi.nights, 4);
  assert.equal(multi.totalHours, 94);
  assert.equal(multi.hasExactTime, true);
  assert.equal(multi.label, "4 Hari (94 jam)");

  const sameDay = computeDateTimeDuration({
    startDate: "2026-12-14",
    endDate: "2026-12-14",
    startTime: "08:00",
    endTime: "14:30",
  });
  assert.equal(sameDay.days, 1);
  assert.equal(sameDay.totalHours, 6.5);
  assert.equal(sameDay.label, "1 Hari (6.5 jam)");
});

test("addDays and computeDurationDays remain bidirectionally symmetric", () => {
  const start = "2026-12-14";
  const end = addDays(start, 7);
  assert.equal(end, "2026-12-21");
  assert.equal(computeDurationDays(start, end, 1), 7);
});
