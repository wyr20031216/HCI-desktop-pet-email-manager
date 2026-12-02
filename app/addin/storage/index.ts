import type {
  AccountStorage, Candidate, MailRef, Reminder, Review, Rule, RuleChange, Tag, Task,
} from "./storage-api.ts";

const DB_VERSION = 1;
const STORES = ["MailRef", "Candidate", "Task", "Reminder", "Tag", "Review", "Rule", "Change"] as const;
type Store = typeof STORES[number];

export class StorageConflict extends Error {}

function request<T>(operation: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    operation.onsuccess = () => resolve(operation.result);
    operation.onerror = () => reject(operation.error);
  });
}

function migrate(database: IDBDatabase, oldVersion: number) {
  if (oldVersion < 1) {
    database.createObjectStore("MailRef", { keyPath: "mailKey" });
    database.createObjectStore("Candidate", { keyPath: "candidateId" });
    const tasks = database.createObjectStore("Task", { keyPath: "taskId" });
    tasks.createIndex("candidateId", "candidateId", { unique: true });
    tasks.createIndex("reminderAt", "reminderAt");
    database.createObjectStore("Reminder", { keyPath: ["taskId", "reminderVersion"] });
    database.createObjectStore("Tag", { keyPath: "tagId" })
      .createIndex("name", "name", { unique: true });
    database.createObjectStore("Review", { keyPath: "mailKey" });
    database.createObjectStore("Rule", { keyPath: "ruleId" });
    database.createObjectStore("Change", { keyPath: "revision" });
  }
}

export function createStorage(factory: IDBFactory = globalThis.indexedDB, namespace = "mailpet") {
  async function transaction<T>(
    accountId: string,
    stores: readonly Store[],
    mode: IDBTransactionMode,
    run: (store: (name: Store) => IDBObjectStore) => Promise<T>,
  ): Promise<T> {
    if (!accountId.trim()) throw new TypeError("accountId is required");
    const opening = factory.open(JSON.stringify([namespace, accountId]), DB_VERSION);
    opening.onupgradeneeded = (event) => migrate(opening.result, event.oldVersion);
    const database = await request(opening);
    try {
      const tx = database.transaction([...stores], mode);
      const completed = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error ?? new Error("Storage transaction aborted"));
      });
      // A request can abort the transaction before the caller finishes handling its error.
      void completed.catch(() => {});
      try {
        const result = await run((name) => tx.objectStore(name));
        await completed;
        return result;
      } catch (error) {
        try { tx.abort(); } catch { /* Already finished. */ }
        await completed.catch(() => {});
        throw error;
      }
    } finally {
      database.close();
    }
  }

  function bindAccount(accountId: string): AccountStorage {
    const read = <T>(stores: Store[], run: (store: (name: Store) => IDBObjectStore) => Promise<T>) =>
      transaction(accountId, stores, "readonly", run);
    const write = <T>(stores: Store[], run: (store: (name: Store) => IDBObjectStore) => Promise<T>) =>
      transaction(accountId, stores, "readwrite", run);

    return {
      saveAnalysis(mail, candidates) {
        return write(["MailRef", "Candidate"], async (store) => {
          const { mailKey, subject, sender, projectTags, analysisClassification } = mail;
          const previous: MailRef | undefined = await request(store("MailRef").get(mailKey));
          const preserveClassification = previous && previous.source !== "analysis";
          const saved: MailRef = {
            mailKey, subject, sender, projectTags, analysisClassification,
            classification: preserveClassification ? previous.classification : analysisClassification,
            source: previous?.source ?? "analysis",
            sourceRuleId: previous?.sourceRuleId,
            revision: (previous?.revision ?? 0) + 1,
          };
          await request(store("MailRef").put(saved));
          for (const candidate of candidates) {
            if (candidate.mailKey !== mailKey) throw new StorageConflict("Candidate belongs to another mail");
            const existing: Candidate | undefined = await request(store("Candidate").get(candidate.candidateId));
            if (existing && existing.mailKey !== mailKey) throw new StorageConflict("Candidate ID is in use");
            const { candidateId, actionId, action, owner, dueRaw } = candidate;
            await request(store("Candidate").put({ candidateId, mailKey, actionId, action, owner, dueRaw }));
          }
          return saved;
        });
      },

      getMailSnapshot() {
        return read(["MailRef", "Candidate"], async (store) => ({
          mails: await request(store("MailRef").getAll()) as MailRef[],
          candidates: await request(store("Candidate").getAll()) as Candidate[],
        }));
      },

      saveTask(input) {
        return write(["Task", "Candidate"], async (store) => {
          const tasks = store("Task");
          const existing: Task | undefined = await request(tasks.index("candidateId").get(input.candidateId));
          if (existing) return existing;
          if (!await request(store("Candidate").getKey(input.candidateId))) {
            throw new StorageConflict("Candidate does not exist");
          }
          const task: Task = { ...input, taskId: crypto.randomUUID(), revision: 1, reminderVersion: 1 };
          await request(tasks.add(task));
          return task;
        });
      },

      getTasks() {
        return read(["Task"], (store) => request(store("Task").getAll()) as Promise<Task[]>);
      },

      updateTask(taskId, changes, revision) {
        return write(["Task"], async (store) => {
          const previous: Task | undefined = await request(store("Task").get(taskId));
          if (!previous || previous.revision !== revision) throw new StorageConflict("Task revision changed");
          const task: Task = { ...previous, ...changes, taskId, candidateId: previous.candidateId, revision: revision + 1 };
          task.reminderVersion = previous.reminderVersion + Number(task.reminderAt !== previous.reminderAt);
          await request(store("Task").put(task));
          return task;
        });
      },

      getDueTasks(now) {
        return read(["Task", "Reminder"], async (store) => {
          const tasks: Task[] = await request(store("Task").index("reminderAt").getAll(IDBKeyRange.upperBound(now)));
          const due: Task[] = [];
          for (const task of tasks) {
            if (task.status !== "completed" &&
              !await request(store("Reminder").getKey([task.taskId, task.reminderVersion]))) due.push(task);
          }
          return due;
        });
      },

      saveReminder(reminder) {
        return write(["Task", "Reminder"], async (store) => {
          const task: Task | undefined = await request(store("Task").get(reminder.taskId));
          if (!task || task.status === "completed" || task.reminderVersion !== reminder.reminderVersion ||
            task.reminderAt === null || task.reminderAt > reminder.triggeredAt) {
            throw new StorageConflict("Reminder is no longer due");
          }
          const reminders = store("Reminder");
          const key = [reminder.taskId, reminder.reminderVersion];
          const previous: Reminder | undefined = await request(reminders.get(key));
          if (previous) return previous;
          await request(reminders.add(reminder));
          return reminder;
        });
      },

      getReminders() {
        return read(["Task", "Reminder"], async (store) => {
          const reminders: Reminder[] = await request(store("Reminder").getAll());
          const active: Reminder[] = [];
          for (const reminder of reminders) {
            const task: Task | undefined = await request(store("Task").get(reminder.taskId));
            if (task && task.status !== "completed" && task.reminderVersion === reminder.reminderVersion) {
              active.push(reminder);
            }
          }
          return active;
        });
      },

      getRuleSnapshot() {
        return read(["MailRef", "Rule", "Review", "Change"], async (store) => {
          const mails: MailRef[] = await request(store("MailRef").getAll());
          const changes: RuleChange[] = await request(store("Change").getAll());
          return {
            versions: {
              ruleRevision: changes.at(-1)?.revision ?? 0,
              mailRevisions: Object.fromEntries(mails.map((mail) => [mail.mailKey, mail.revision])),
            },
            mails,
            rules: await request(store("Rule").getAll()) as Rule[],
            reviews: await request(store("Review").getAll()) as Review[],
            changes,
          };
        });
      },

      commitRuleChanges(changes, expected) {
        return write(["MailRef", "Rule", "Review", "Change"], async (store) => {
          const history = store("Change");
          const last = await request(history.openKeyCursor(null, "prev"));
          const ruleRevision = Number(last?.key ?? 0);
          const mails: MailRef[] = await request(store("MailRef").getAll());
          if (ruleRevision !== expected.ruleRevision || mails.length !== Object.keys(expected.mailRevisions).length ||
            mails.some((mail) => expected.mailRevisions[mail.mailKey] !== mail.revision)) {
            throw new StorageConflict("Rule preview has expired");
          }
          const mailByKey = new Map(mails.map((mail) => [mail.mailKey, mail]));
          const before: RuleChange["before"] = { rules: [], reviews: [], mails: [] };
          for (const rule of changes.rules ?? []) {
            before.rules.push(await request(store("Rule").get(rule.ruleId)) ?? null);
            await request(store("Rule").put(rule));
          }
          for (const review of changes.reviews ?? []) {
            if (!mailByKey.has(review.mailKey)) throw new StorageConflict("Reviewed mail does not exist");
            before.reviews.push(await request(store("Review").get(review.mailKey)) ?? null);
            await request(store("Review").put(review));
          }
          for (const change of changes.mails ?? []) {
            const previous = mailByKey.get(change.mailKey);
            if (!previous) throw new StorageConflict("Changed mail does not exist");
            before.mails.push(previous);
            const updated = {
              ...previous,
              classification: change.classification,
              source: change.source,
              sourceRuleId: change.sourceRuleId,
              revision: previous.revision + 1,
            };
            await request(store("MailRef").put(updated));
            mailByKey.set(updated.mailKey, updated);
          }
          const revision = ruleRevision + 1;
          await request(history.add({ revision, before, after: changes } satisfies RuleChange));
          return revision;
        });
      },

      addTag(name) {
        return write(["Tag"], async (store) => {
          const normalized = name.trim();
          if (!normalized) throw new TypeError("Tag name is required");
          const tag: Tag = { tagId: crypto.randomUUID(), name: normalized, createdAt: Date.now() };
          await request(store("Tag").add(tag));
          return tag;
        });
      },

      getTags() {
        return read(["Tag"], (store) => request(store("Tag").getAll()) as Promise<Tag[]>);
      },
    };
  }

  return {
    bindAccount,
    clearAccount(accountId: string) {
      return transaction(accountId, STORES, "readwrite", async (store) => {
        await Promise.all(STORES.map((name) => request(store(name).clear())));
      });
    },
  };
}
