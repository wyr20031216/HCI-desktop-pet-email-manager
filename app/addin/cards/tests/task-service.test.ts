import assert from "node:assert/strict";
import test from "node:test";
import type { TaskDraft } from "../contracts.ts";
import { MemoryTaskStorage } from "../memory-storage.ts";
import {
  changeTaskStatus,
  confirmTask,
  createTaskDraft,
  validateTask,
} from "../task-service.ts";

const zone = "Asia/Shanghai";
const now = Date.parse("2026-12-09T10:00:00+08:00");

function draft(overrides: Partial<TaskDraft> = {}): TaskDraft {
  return {
    candidateId: "candidate-1",
    title: "提交初稿",
    owner: "组长",
    ownership: "self",
    due: {
      precision: "datetime",
      value: "2026-12-09T17:00",
      timeZone: zone,
    },
    reminderAt: Date.parse("2026-12-09T16:30:00+08:00"),
    confirmReminderAfterDue: false,
    source: "analysis",
    ...overrides,
  };
}

async function storageWithCandidate(): Promise<MemoryTaskStorage> {
  const storage = new MemoryTaskStorage();
  await storage.saveAnalysis(
    {
      mailKey: "mail-1",
      sender: "teacher@example.test",
      subject: "课程项目",
      projectTags: [],
      analysisClassification: "action_required",
    },
    [
      {
        candidateId: "candidate-1",
        mailKey: "mail-1",
        actionId: "a1",
        action: { value: "提交初稿", evidence: null, check: "unverified" },
        owner: { value: "组长", evidence: null, check: "unverified" },
        dueRaw: { value: null, evidence: null, check: "missing" },
      },
    ],
  );
  return storage;
}

test("creates a draft from a verified analysis action", () => {
  const value = createTaskDraft({
    actionId: "a1",
    action: { value: "提交初稿", evidence: null, check: "located" },
    owner: { value: "组长", evidence: null, check: "located" },
    dueRaw: { value: null, evidence: null, check: "missing" },
  });
  assert.equal(value.candidateId, "a1");
  assert.equal(value.title, "提交初稿");
  assert.equal(value.ownership, "unconfirmed");
  assert.equal(value.due.precision, "none");
});

test("warns and requires confirmation when reminder is after deadline", () => {
  const value = validateTask(
    draft({ reminderAt: Date.parse("2026-12-09T18:00:00+08:00") }),
    now,
  );
  assert.equal(value.valid, true);
  assert.equal(value.requiresConfirmation, true);
  assert.equal(value.suggestedReminderAt, Date.parse("2026-12-09T16:30:00+08:00"));
  assert.ok(value.issues.some((issue) => issue.code === "reminder_after_due"));
});

test("accepts a reminder before the deadline", () => {
  const value = validateTask(draft(), now);
  assert.equal(value.valid, true);
  assert.equal(value.requiresConfirmation, false);
});

test("rejects an empty title and unconfirmed ownership", () => {
  const value = validateTask(
    draft({ title: " ", ownership: "unconfirmed" }),
    now,
  );
  assert.equal(value.valid, false);
  assert.ok(value.issues.some((issue) => issue.code === "title_required"));
  assert.ok(value.issues.some((issue) => issue.code === "ownership_unconfirmed"));
});

test("does not fabricate a time for a date-only deadline", () => {
  const value = validateTask(
    draft({
      due: { precision: "date", value: "2026-12-09", timeZone: zone },
      reminderAt: Date.parse("2026-12-09T15:00:00+08:00"),
    }),
    now,
  );
  assert.equal(value.valid, true);
  assert.equal(value.requiresConfirmation, false);
  assert.doesNotMatch(JSON.stringify(value), /23:59/);
});

test("double confirmation can save the same candidate only once", async () => {
  const storage = await storageWithCandidate();
  const value = draft();
  const [first, second] = await Promise.all([
    confirmTask(value, storage),
    confirmTask(value, storage),
  ]);
  assert.equal(first.taskId, second.taskId);
  assert.equal((await storage.getTasks()).length, 1);
});

test("completed tasks restore their previous business state", async () => {
  const storage = await storageWithCandidate();
  const task = await confirmTask(draft(), storage);
  const completed = await changeTaskStatus(task.taskId, "completed", storage);
  assert.equal(completed.status, "completed");
  assert.equal(completed.previousStatus, "pending");
  const restored = await changeTaskStatus(task.taskId, "pending", storage);
  assert.equal(restored.status, "pending");
});
