import { prepareSelection } from "./access.mjs";
import { createBatch, scanInbox } from "./batch.mjs";

export function mountBatchPanel(mails, endpoint, saveResult, recipient, onCorrect) {
  const get = id => document.getElementById(id);
  const choices = get("batch-mails");
  const start = get("batch-start");
  const cancel = get("batch-cancel");
  const retry = get("batch-retry");
  const scan = get("scan");
  // The fixture inbox is a dated snapshot. Its scan window stays reproducible.
  const asOf = Math.max(...mails.map(mail => Date.parse(mail.sentAt)).filter(Number.isFinite));
  const date = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai" }).format(asOf);
  get("batch-range").textContent = "样本日期 " + date + " · 近 7 天，最多 50 封。每批可选 5 封。接收方 · " + recipient;
  let account, batch;
  let options = [];
  let failures = [];
  let running = false;
  function updateControls() {
    const count = options.filter(o => o.check.checked).length;
    for (const {check} of options) check.disabled = running || (!check.checked && count >= 5);
    start.disabled = running || !count;
    start.textContent = count ? "确认分析 " + count + " 封" : "确认批量分析";
    scan.disabled = running;
    cancel.hidden = !running;
    retry.hidden = running || !failures.length;
  }
  function render(entries, active) {
    running = active;
    failures = entries.filter(e => e.status === "failed").map(e => e.selection.mail.mailId);
    const success = entries.filter(e => e.status === "success").length;
    const skipped = entries.filter(e => e.status === "skipped").length;
    get("batch-counts").textContent = entries.length
      ? (active ? "进行中 · " : "") + "已分析 " + success + " / 失败 " + failures.length + " / 未分析 " + skipped
      : "";
    const labels = { waiting: "等待", running: "分析中", saving: "正在保存", success: "已分析", failed: "失败", skipped: "未分析" };
    get("batch-results").replaceChildren(...entries.map(item => {
      const li = document.createElement("li");
      li.textContent = item.selection.mail.subject + " · " + labels[item.status];
      const detail = item.error || item.result?.summary.map(s => s.text.value).filter(Boolean).join(" ");
      if (detail) li.append(" " + detail);
      if (item.status === "success" && onCorrect) {
        const correct = document.createElement("button");
        correct.type = "button";
        correct.textContent = "纠正此邮件分类";
        correct.onclick = () => onCorrect(item.selection.mail);
        li.append(" ", correct);
      }
      return li;
    }));
    updateControls();
  }
  scan.onclick = () => {
    choices.replaceChildren();
    options = scanInbox(mails, account, asOf).map(mail => {
      const selection = prepareSelection(mail, new Map());
      const label = document.createElement("label");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.onchange = updateControls;
      label.append(check, " " + mail.subject);
      const preview = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = "发送预览";
      preview.append(summary);
      for (const paragraph of selection.paragraphs) {
        const p = document.createElement("p");
        p.textContent = paragraph.text;
        preview.append(p);
      }
      choices.append(label, preview);
      return { selection, check };
    });
    if (!options.length) choices.textContent = "当前账号最近 7 天没有邮件。";
    get("batch-choices").hidden = false;
    start.hidden = false;
    updateControls();
  };
  start.onclick = () => batch.analyzeBatch(options.filter(o => o.check.checked).map(o => o.selection));
  cancel.onclick = () => batch.cancelBatch();
  retry.onclick = () => batch.retryFailed(failures);
  return {
    changeAccount(id) {
      batch?.cancelBatch();
      account = id;
      const next = createBatch(id, endpoint, (entries, active) => {
        if (batch === next) render(entries, active);
      }, fetch, saveResult);
      batch = next;
      options = [];
      choices.replaceChildren();
      get("batch-choices").hidden = true;
      start.hidden = true;
      render([], false);
    },
  };
}
