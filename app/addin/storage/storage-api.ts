import type { Action, Classification } from "../../shared/types.ts";

export type ClassificationSource = "analysis" | "manual" | "rule";

export interface MailInput {
  mailKey: string;
  sender: string;
  subject: string;
  projectTags: readonly string[];
  analysisClassification: Classification;
}

export interface MailRef extends MailInput {
  classification: Classification;
  source: ClassificationSource;
  sourceRuleId?: string;
  revision: number;
}

export interface Candidate extends Action {
  candidateId: string;
  mailKey: string;
}

export type TaskStatus = "pending" | "waiting" | "completed";
export type TaskDue =
  | { precision: "none" }
  | { precision: "date" | "datetime"; value: string; timeZone: string };

export interface TaskInput {
  candidateId: string;
  title: string;
  owner: string | null;
  status: TaskStatus;
  due: TaskDue;
  reminderAt: number | null;
  previousStatus?: Exclude<TaskStatus, "completed">;
}

export interface Task extends TaskInput {
  taskId: string;
  revision: number;
  reminderVersion: number;
}

export interface Reminder {
  taskId: string;
  reminderVersion: number;
  triggeredAt: number;
}

export interface Tag {
  tagId: string;
  name: string;
  createdAt: number;
}

export interface Rule {
  ruleId: string;
  scope: "sender" | "project";
  match: string;
  classification: Classification;
  enabledOrder: number;
  status: "enabled" | "paused" | "revoked";
}

export interface Review {
  mailKey: string;
  manualOverride: Classification | null;
  reference?: { classification: Classification; mailRevision: number };
}

export interface RuleVersions {
  ruleRevision: number;
  mailRevisions: Readonly<Record<string, number>>;
}

export interface RuleChangeSet {
  rules?: readonly Rule[];
  reviews?: readonly Review[];
  mails?: readonly Pick<MailRef, "mailKey" | "classification" | "source" | "sourceRuleId">[];
}

export interface RuleChange {
  revision: number;
  before: { rules: (Rule | null)[]; reviews: (Review | null)[]; mails: MailRef[] };
  after: RuleChangeSet;
}

export interface AccountStorage {
  saveAnalysis(mail: MailInput, candidates: readonly Candidate[]): Promise<MailRef>;
  getMailSnapshot(): Promise<{ mails: MailRef[]; candidates: Candidate[] }>;
  saveTask(task: TaskInput): Promise<Task>;
  getTasks(): Promise<Task[]>;
  updateTask(taskId: string, changes: Partial<Omit<TaskInput, "candidateId">>, revision: number): Promise<Task>;
  getDueTasks(now: number): Promise<Task[]>;
  saveReminder(reminder: Reminder): Promise<Reminder>;
  getReminders(): Promise<Reminder[]>;
  getRuleSnapshot(): Promise<{
    versions: RuleVersions;
    mails: MailRef[];
    rules: Rule[];
    reviews: Review[];
    changes: RuleChange[];
  }>;
  commitRuleChanges(changes: RuleChangeSet, expected: RuleVersions): Promise<number>;
  addTag(name: string): Promise<Tag>;
  getTags(): Promise<Tag[]>;
}
