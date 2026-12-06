import type { Reminder, Task, TaskStoragePort } from "./contracts.ts";

export interface ReminderRefresh {
  dueTasks: readonly Task[];
  reminders: readonly Reminder[];
  refreshedAt: number;
}

function reminderKey(taskId: string, reminderVersion: number): string {
  return `${taskId}\u0000${reminderVersion}`;
}

export async function refreshReminders(
  now: number,
  storage: TaskStoragePort,
): Promise<ReminderRefresh> {
  const [dueTasks, existing] = await Promise.all([
    storage.getDueTasks(now),
    storage.getReminders(),
  ]);
  const seen = new Set(existing.map((item) => reminderKey(item.taskId, item.reminderVersion)));
  const reminders: Reminder[] = [];

  for (const task of dueTasks) {
    const key = reminderKey(task.taskId, task.reminderVersion);
    if (seen.has(key)) continue;
    const reminder: Reminder = {
      taskId: task.taskId,
      reminderVersion: task.reminderVersion,
      triggeredAt: now,
    };
    try {
      reminders.push(await storage.saveReminder(reminder));
      seen.add(key);
    } catch (error) {
      // A second pane can commit the same reminder between the read and write.
      const current = await storage.getReminders();
      if (!current.some((item) => reminderKey(item.taskId, item.reminderVersion) === key)) {
        throw error;
      }
    }
  }
  return { dueTasks, reminders, refreshedAt: now };
}
