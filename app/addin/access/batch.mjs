import { createAccess } from "./access.mjs";

const WEEK = 7 * 24 * 60 * 60 * 1000;

export function scanInbox(mails, accountId, now = Date.now()) {
  return mails.filter(mail => {
    const time = Date.parse(mail.sentAt);
    return mail.accountId === accountId && time >= now - WEEK && time <= now;
  }).sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt)).slice(0, 50);
}

// Each instance belongs to one account. Single-mail and batch requests have independent guards.
export function createBatch(accountId, endpoint, onChange, send = fetch, saveResult) {
  let entries = [];
  let currentRun;

  function notify() {
    onChange(entries, Boolean(currentRun));
  }

  async function run(queue) {
    const runId = { active: new Set() };
    currentRun = runId;
    for (const item of queue) {
      item.status = "waiting";
      item.error = "";
    }
    let next = 0;
    async function worker() {
      while (currentRun === runId && !runId.cancelled && next < queue.length) {
        const item = queue[next++];
        const access = createAccess(endpoint, send);
        runId.active.add(access);
        access.setMail(item.selection.mail);
        item.status = "running";
        notify();
        try {
          const result = await access.analyzeSelection(item.selection);
          if (currentRun !== runId || runId.cancelled) return;
          if (saveResult) {
            item.status = "saving";
            notify();
            await saveResult(item.selection.mail, result, () => currentRun === runId, item.selection);
          }
          item.result = result;
          item.status = "success";
        } catch (error) {
          if (currentRun !== runId || item.status === "skipped") return;
          item.status = "failed";
          item.error = error.message;
        } finally {
          runId.active.delete(access);
        }
        notify();
      }
    }
    await Promise.all([worker(), worker()]);
    if (currentRun === runId) {
      currentRun = undefined;
      notify();
    }
  }

  return {
    analyzeBatch(selections) {
      if (currentRun) throw new Error("请等待本批完成或先取消。");
      if (!selections.length || selections.length > 5) throw new Error("每批请选择 1 至 5 封邮件。");
      const ids = new Set(selections.map(s => s.mail.mailId));
      if (ids.size !== selections.length || selections.some(s => s.mail.accountId !== accountId))
        throw new Error("请选择当前账号的不同邮件。");
      entries = selections.map(selection => ({ selection, status: "waiting" }));
      return run(entries);
    },
    cancelBatch() {
      if (!currentRun) return;
      currentRun.cancelled = true;
      for (const access of currentRun.active) access.invalidate();
      if (!entries.some(item => item.status === "saving")) currentRun = undefined;
      for (const item of entries) {
        if (item.status === "running" || item.status === "waiting") item.status = "skipped";
      }
      notify();
    },
    retryFailed(ids) {
      if (currentRun) throw new Error("请等待本批完成或先取消。");
      const wanted = new Set(ids);
      const failures = entries.filter(item => item.status === "failed" && wanted.has(item.selection.mail.mailId));
      if (failures.length) return run(failures);
    },
  };
}
