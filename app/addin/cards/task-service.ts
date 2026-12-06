import type { Action } from "../../shared/types.ts";
import type {
  Candidate,
  MailView,
  Task,
  TaskDraft,
  TaskDraftEdits,
  TaskStatus,
  TaskStoragePort,
  TaskValidation,
  ValidationIssue,
} from "./contracts.ts";
import { dueToMillis, localDateKey, zonedDateTimeToMillis } from "./dates.ts";

export class TaskValidationError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "TaskValidationError";
    this.code = code;
  }
}

export function createTaskDraft(
  candidate: Action & { candidateId?: string },
  edits: TaskDraftEdits = {},
): TaskDraft {
  const actionChanged = edits.title !== undefined || edits.owner !== undefined || edits.due !== undefined;
  return {
    candidateId: candidate.candidateId ?? candidate.actionId,
    title: edits.title ?? candidate.action.value ?? "",
    owner: edits.owner ?? candidate.owner.value ?? null,
    ownership: edits.ownership ?? "unconfirmed",
    due: edits.due ?? { precision: "none" },
    reminderAt: edits.reminderAt ?? null,
    confirmReminderAfterDue: false,
    source: edits.source ?? (actionChanged ? "user_edit" : "analysis"),
    previousStatus: edits.previousStatus,
  };
}

function previousDateKey(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  const previous = new Date(Date.UTC(year, month - 1, day - 1));
  return [
    previous.getUTCFullYear(),
    String(previous.getUTCMonth() + 1).padStart(2, "0"),
    String(previous.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function reminderConfirmationNeeded(draft: TaskDraft, now: number): boolean {
  if (draft.reminderAt === null || draft.due.precision === "none") return false;
  if (draft.due.precision === "datetime") {
    const dueAt = dueToMillis(draft.due);
    return dueAt !== null && draft.reminderAt > dueAt;
  }
  const reminderDay = localDateKey(draft.reminderAt, draft.due.timeZone);
  return reminderDay > draft.due.value;
}

function suggestionFor(draft: TaskDraft, now: number): number | null {
  if (draft.due.precision === "none") return null;
  if (draft.due.precision === "date") {
    const [year, month, day] = previousDateKey(draft.due.value).split("-").map(Number);
    const suggested = zonedDateTimeToMillis(year, month, day, 9, 0, draft.due.timeZone);
    return suggested > now ? suggested : null;
  }
  const dueAt = dueToMillis(draft.due);
  if (dueAt === null) return null;
  const suggested = dueAt - 30 * 60 * 1000;
  return suggested > now ? suggested : null;
}

export function validateTask(draft: TaskDraft, now = Date.now()): TaskValidation {
  const issues: ValidationIssue[] = [];
  const title = draft.title.trim();
  const owner = draft.owner?.trim() ?? "";

  if (!title) {
    issues.push({
      code: "title_required",
      field: "title",
      severity: "error",
      message: "请输入任务标题。",
    });
  }
  if (draft.ownership === "other") {
    issues.push({
      code: "not_owned",
      field: "ownership",
      severity: "error",
      message: "已标记“与我无关”，不会创建任务。",
    });
  } else if (draft.source !== "manual" && draft.ownership === "unconfirmed") {
    issues.push({
      code: "ownership_unconfirmed",
      field: "ownership",
      severity: "error",
      message: "请先确认这项任务是否由你负责。",
    });
  }
  if (!owner && draft.source !== "manual") {
    issues.push({
      code: "owner_missing",
      field: "owner",
      severity: "warning",
      message: "负责人未填写，保存时将显示为“我”。",
    });
  }

  if (draft.due.precision !== "none" && dueToMillis(draft.due) === null) {
    issues.push({
      code: "invalid_due",
      field: "due",
      severity: "error",
      message: "截止日期或时间格式无效。",
    });
  }

  if (draft.reminderAt !== null) {
    if (!Number.isFinite(draft.reminderAt) || draft.reminderAt <= now) {
      issues.push({
        code: "reminder_past",
        field: "reminder",
        severity: "error",
        message: "提醒时间已经过去，请修改或清除提醒。",
      });
    }
    if (draft.due.precision !== "none" && dueToMillis(draft.due) !== null) {
      const needsConfirmation = reminderConfirmationNeeded(draft, now);
      if (needsConfirmation) {
        issues.push({
          code: "reminder_after_due",
          field: "reminder",
          severity: "warning",
          message: "提醒时间晚于截止时间，可能错过处理窗口。",
        });
      }
    }
  }

  const valid = !issues.some((issue) => issue.severity === "error");
  const needsReminderWarning = issues.some((issue) => issue.code === "reminder_after_due");
  return {
    valid,
    requiresConfirmation:
      needsReminderWarning && draft.confirmReminderAfterDue !== true,
    issues,
    suggestedReminderAt: suggestionFor(draft, now),
  };
}

export async function confirmTask(
  draft: TaskDraft,
  storage: TaskStoragePort,
  now = Date.now(),
): Promise<Task> {
  const validation = validateTask(draft, now);
  const firstError = validation.issues.find((issue) => issue.severity === "error");
  if (firstError) throw new TaskValidationError(firstError.code, firstError.message);
  if (validation.requiresConfirmation) {
    throw new TaskValidationError(
      "reminder_confirmation_required",
      "提醒晚于截止时间，请再次确认后保存。",
    );
  }
  return storage.saveTask({
    candidateId: draft.candidateId,
    title: draft.title.trim(),
    owner: draft.owner?.trim() || "我",
    status: "pending",
    due: draft.due,
    reminderAt: draft.reminderAt,
    previousStatus: draft.previousStatus,
  });
}

export async function changeTaskStatus(
  taskId: string,
  next: TaskStatus,
  storage: TaskStoragePort,
): Promise<Task> {
  const tasks = await storage.getTasks();
  const task = tasks.find((item) => item.taskId === taskId);
  if (!task) throw new TaskValidationError("task_not_found", "任务不存在或已被删除。");
  if (task.status === next) return task;

  if (next === "completed") {
    if (task.status === "completed") return task;
    return storage.updateTask(
      taskId,
      { status: "completed", previousStatus: task.status },
      task.revision,
    );
  }

  if (task.status === "completed") {
    const restore = task.previousStatus ?? "pending";
    if (next !== restore && next !== "pending") {
      throw new TaskValidationError("invalid_transition", "撤销完成只能恢复完成前的状态。");
    }
    return storage.updateTask(
      taskId,
      { status: restore, previousStatus: undefined },
      task.revision,
    );
  }

  if (
    (task.status === "pending" && next === "waiting") ||
    (task.status === "waiting" && next === "pending")
  ) {
    return storage.updateTask(taskId, { status: next }, task.revision);
  }
  throw new TaskValidationError("invalid_transition", "不支持该任务状态转换。");
}

export async function ensureManualCandidate(
  candidate: Candidate,
  mail: MailView,
  storage: TaskStoragePort,
): Promise<void> {
  if (storage.getMailSnapshot) {
    const snapshot = await storage.getMailSnapshot();
    if (snapshot.candidates.some((item) => item.candidateId === candidate.candidateId)) return;
  }
  if (!storage.saveAnalysis) {
    throw new TaskValidationError(
      "candidate_writer_missing",
      "当前存储未提供候选写入接口，无法创建人工事项。",
    );
  }
  await storage.saveAnalysis(
    {
      mailKey: mail.mailKey,
      sender: mail.sender,
      subject: mail.subject,
      projectTags: mail.projectTags ?? [],
      analysisClassification: mail.analysisClassification ?? "needs_review",
    },
    [candidate],
  );
}
