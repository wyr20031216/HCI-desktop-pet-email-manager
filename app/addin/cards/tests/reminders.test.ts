import assert from "node:assert/strict";
import test from "node:test";
import type { TaskDraft } from "../contracts.ts";
import { MemoryTaskStorage } from "../memory-storage.ts";
import { refreshReminders } from "../reminders.ts";
import { changeTaskStatus, confirmTask } from "../task-service.ts";

async function fixture(reminderAt: number) {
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
  const draft: TaskDraft = {
    candidateId: "candidate-1",
    title: "提交初稿",
    owner: "组长",
    ownership: "self",
    due: {
      precision: "datetime",
      value: "2026-12-09T17:00",
      timeZone: "Asia/Shanghai",
    },
    reminderAt,
    confirmReminderAfterDue: false,
    source: "analysis",
  };
  const task = await confirmTask(draft, storage);
  return { storage, task };
}

test("refreshes each task reminder only once", async () => {
  const reminderAt = Date.parse("2026-12-09T16:30:00+08:00");
  const { storage } = await fixture(reminderAt);
  const now = reminderAt + 1000;
  const first = await refreshReminders(now, storage);
  const second = await refreshReminders(now + 1000, storage);
  assert.equal(first.reminders.length, 1);
  assert.equal(second.reminders.length, 0);
  assert.equal((await storage.getReminders()).length, 1);
});

test("completed tasks do not produce reminders", async () => {
  const reminderAt = Date.parse("2026-12-09T16:30:00+08:00");
  const { storage, task } = await fixture(reminderAt);
  await changeTaskStatus(task.taskId, "completed", storage);
  const refresh = await refreshReminders(reminderAt + 1000, storage);
  assert.equal(refresh.dueTasks.length, 0);
  assert.equal(refresh.reminders.length, 0);
});
