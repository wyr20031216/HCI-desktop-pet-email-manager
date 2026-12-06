import type {
  Candidate,
  MailInput,
  MailView,
  MailRef,
  Reminder,
  Task,
  TaskInput,
  TaskStoragePort,
} from "./contracts.ts";

export class MemoryTaskStorage implements TaskStoragePort {
  private tasks = new Map<string, Task>();
  private candidates = new Map<string, Candidate>();
  private reminders = new Map<string, Reminder>();
  private mails = new Map<string, MailRef>();

  async saveTask(input: TaskInput): Promise<Task> {
    const existing = [...this.tasks.values()].find(
      (task) => task.candidateId === input.candidateId,
    );
    if (existing) return structuredClone(existing);
    if (!this.candidates.has(input.candidateId)) {
      throw new Error("Candidate does not exist");
    }
    const task: Task = {
      ...input,
      taskId: crypto.randomUUID(),
      revision: 1,
      reminderVersion: 1,
    };
    this.tasks.set(task.taskId, task);
    return structuredClone(task);
  }

  async getTasks(): Promise<Task[]> {
    return [...this.tasks.values()].map((task) => structuredClone(task));
  }

  async updateTask(
    taskId: string,
    changes: Partial<Omit<TaskInput, "candidateId">>,
    revision: number,
  ): Promise<Task> {
    const task = this.tasks.get(taskId);
    if (!task || task.revision !== revision) throw new Error("Task revision changed");
    const updated: Task = {
      ...task,
      ...changes,
      taskId,
      candidateId: task.candidateId,
      revision: revision + 1,
    };
    updated.reminderVersion =
      task.reminderVersion + Number(updated.reminderAt !== task.reminderAt);
    this.tasks.set(taskId, updated);
    return structuredClone(updated);
  }

  async getDueTasks(now: number): Promise<Task[]> {
    return [...this.tasks.values()]
      .filter(
        (task) =>
          task.status !== "completed" &&
          task.reminderAt !== null &&
          task.reminderAt <= now &&
          !this.reminders.has(`${task.taskId}\u0000${task.reminderVersion}`),
      )
      .sort((left, right) => (left.reminderAt ?? 0) - (right.reminderAt ?? 0))
      .map((task) => structuredClone(task));
  }

  async saveReminder(reminder: Reminder): Promise<Reminder> {
    const task = this.tasks.get(reminder.taskId);
    if (
      !task ||
      task.status === "completed" ||
      task.reminderAt === null ||
      task.reminderVersion !== reminder.reminderVersion ||
      task.reminderAt > reminder.triggeredAt
    ) {
      throw new Error("Reminder is no longer due");
    }
    const key = `${reminder.taskId}\u0000${reminder.reminderVersion}`;
    const existing = this.reminders.get(key);
    if (existing) return structuredClone(existing);
    this.reminders.set(key, reminder);
    return structuredClone(reminder);
  }

  async getReminders(): Promise<Reminder[]> {
    return [...this.reminders.values()]
      .filter((reminder) => {
        const task = this.tasks.get(reminder.taskId);
        return (
          task !== undefined &&
          task.status !== "completed" &&
          task.reminderVersion === reminder.reminderVersion
        );
      })
      .map((reminder) => structuredClone(reminder));
  }

  async saveAnalysis(
    mail: MailInput,
    candidates: readonly Candidate[],
  ): Promise<MailRef> {
    const previous = this.mails.get(mail.mailKey);
    const preserveClassification = previous && previous.source !== "analysis";
    const stored: MailRef = {
      ...mail,
      projectTags: [...(mail.projectTags ?? [])],
      classification: preserveClassification
        ? previous.classification
        : mail.analysisClassification,
      source: previous?.source ?? "analysis",
      sourceRuleId: previous?.sourceRuleId,
      revision: (previous?.revision ?? 0) + 1,
    };
    this.mails.set(mail.mailKey, stored);
    for (const candidate of candidates) {
      if (candidate.mailKey !== mail.mailKey) throw new Error("Candidate belongs to another mail");
      this.candidates.set(candidate.candidateId, structuredClone(candidate));
    }
    return structuredClone(stored);
  }

  async getMailSnapshot(): Promise<{ mails: MailRef[]; candidates: Candidate[] }> {
    return {
      mails: [...this.mails.values()].map((mail) => structuredClone(mail)),
      candidates: [...this.candidates.values()].map((candidate) => structuredClone(candidate)),
    };
  }
}
