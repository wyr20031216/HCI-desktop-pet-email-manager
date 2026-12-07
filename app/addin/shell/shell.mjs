import { createAccess, prepareSelection, readMail } from "./access.mjs";
import { mountBatchPanel } from "./batch-panel.mjs";
import { createAccountManager, virtualMailKey } from "./account.mjs";
import { createMailboxState, mailIdentity } from "./mailbox-state.mjs";
import { mountMailResult, mountTasks, mountToday } from "../cards/pages.ts";
import { mountRules, mountValidation } from "../rules/pages.ts";
const $ = id => document.getElementById(id);
const tiles = [
  ["今日","◷","今日到期与待办提醒"], ["邮件","✉","选段分析、摘要与原文定位"],
  ["任务","☑","搜索、筛选与跟进任务"], ["纠错与规则","⚖","修正分类、预览规则影响"],
  ["验证","✓","核对样本与分类变化"], ["设置","⚙","虚拟账号与本机数据"],
];
function element(tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}
export function createStubPage(name) {
  return element("p", name + "页面待接入。");
}
export function mountApp({ views: pages = {}, mounts = {}, onNavigate } = {}) {
  const panel = $("pet-panel");
  let mounted;
  let opener = $("pet");
  const home = () => navigate("");
  function navigate(next, focus = true) {
    if (next && !tiles.some(([name]) => name === next)) return;
    mounted?.dispose();
    mounted = undefined;
    $("title").textContent = next ? "MailPet · " + next : "MailPet · 面板";
    $("nav").hidden = $("home-actions").hidden = Boolean(next);
    $("back").hidden = !next;
    $("mail-page").hidden = next !== "邮件";
    $("other").hidden = !next || next === "邮件";
    panel.classList.toggle("detail", Boolean(next));
    $("other").replaceChildren();
    if (mounts[next]) mounted = mounts[next]($("other"));
    else if (next && next !== "邮件") $("other").append(pages[next]?.() ?? createStubPage(next));
    panel.querySelector(".bubble-body").scrollTop = 0;
    onNavigate?.(next);
    if (focus && !panel.hidden) $("title").focus();
  }
  for (const [name, icon, description] of tiles) {
    const button = element("button","");
    button.className = "tile";
    button.setAttribute("aria-label",name);
    const glyph = element("span",icon);
    glyph.className = "tile-icon";
    glyph.setAttribute("aria-hidden","true");
    button.append(glyph,element("strong",name),element("small",description));
    if (["邮件","今日","任务"].includes(name)) {
      const badge = element("span","");
      badge.className = "tile-count";
      badge.id = "count-" + name;
      badge.hidden = true;
      button.append(badge);
    }
    button.onclick = () => navigate(name);
    $("nav").append(button);
  }
  function setOpen(open, trigger = $("pet")) {
    $("pet-menu").hidden = true;
    if (open) opener = trigger;
    panel.hidden = !open;
    for (const id of ["pet","addin-cmd"]) $(id).setAttribute("aria-expanded",String(open));
    const action = open ? "关闭 MailPet 桌宠面板" : "打开 MailPet 桌宠面板";
    $("pet").setAttribute("aria-label", action);
    $("pet").title = action + "（Alt+P）";
    if (open) $("title").focus(); else opener.focus();
  }
  for (const id of ["pet","addin-cmd"]) $(id).onclick = () => setOpen(panel.hidden,$(id));
  $("back").onclick = home;
  $("close").onclick = () => setOpen(false);
  $("go-today").onclick = () => navigate("今日");
  $("go-settings").onclick = () => navigate("设置");
  function toggleQuiet() {
    const quiet = $("pet").classList.toggle("quiet");
    $("quiet").setAttribute("aria-pressed",String(quiet));
    const setting = document.querySelector('[data-pref="quiet"]');
    if (setting) setting.checked = quiet;
    $("quiet").textContent = quiet ? "退出免打扰" : "开启免打扰";
    $("pet-menu").querySelector('[data-action="quiet"]').textContent = $("quiet").textContent;
    $("panel-state").textContent = quiet ? "● 免打扰" : "● " + $("account").selectedOptions[0]?.textContent;
  }
  $("quiet").setAttribute("aria-pressed","false");
  $("quiet").title = "切换桌宠提醒角标";
  $("quiet").onclick = toggleQuiet;
  $("pet").oncontextmenu = event => {
    event.preventDefault();
    $("pet-menu").hidden = !$("pet-menu").hidden;
    if (!$("pet-menu").hidden) $("pet-menu").querySelector("button").focus();
  };
  $("pet-menu").onclick = event => {
    const action = event.target.closest("button")?.dataset.action;
    if (!action) return;
    $("pet-menu").hidden = true;
    if (action === "quiet") { toggleQuiet(); $("pet").focus(); return; }
    setOpen(true);
    navigate({home:"", tasks:"任务", settings:"设置"}[action]);
  };
  document.addEventListener("pointerdown", event => {
    if (!event.target.closest("#pet-menu,#pet")) $("pet-menu").hidden = true;
  });
  document.addEventListener("keydown", event => {
    if (event.defaultPrevented) return;
    if (event.altKey && event.code === "KeyP") {
      event.preventDefault();
      setOpen(panel.hidden);
    } else if (event.key === "Escape" && !$("pet-menu").hidden) {
      $("pet-menu").hidden = true;
      $("pet").focus();
    } else if (event.key === "Escape" && !panel.hidden) setOpen(false);
  });
  navigate("", false);
  return { navigate };
}

async function load(path, format) {
  const r = await fetch(path);
  if (!r.ok) throw new Error("无法读取虚拟邮箱数据，刷新页面可重试。");
  return r[format]();
}
async function start() {
  const [inbox, runtime] = await Promise.all([load("/inbox.json","json"), load("/runtime.json","json")]);
  const access = createAccess(runtime.endpoint);
  const recipient = runtime.mode === "bailian" ? "阿里云百炼" : "本地模拟分析服务";
  $("analysis-recipient").textContent = "接收方 · " + recipient;
  const mails = await Promise.all(inbox.mails.map(async meta => readMail(meta, await load("/mail/" + meta.fixtureId, "text"))));
  // The first paragraph matches fixture-0; the signature stays local by default.
  mails.unshift(readMail({ ...inbox.mails[0], mailId: "draft-reminder", subject: "初稿提交提醒" },
    "请组长提交初稿。\n--\n课程项目组"));
  const edits = new Map();
  mails.push(readMail({ ...inbox.mails[0], mailId: "followup-draft", subject: "初稿提交跟进" },
    "请组长提交初稿。\n> 上次讨论：先确认提交格式。"));
  const accounts = createAccountManager();
  const mailbox = createMailboxState();
  const analyses = new Map();
  let session;
  let resultPage;
  let activeView = "邮件";
  let preview;
  let uiRevision = 0;
  let readRevision = 0;
  const batchPanel = mountBatchPanel(mails, runtime.endpoint, async (mail, result, current, selection) => {
    await accounts.save(mail, result, current);
    if (!current() || mail.accountId !== session.id) return;
    analyses.set(mailIdentity(mail), { result, selection });
    if (mail === access.getCurrentMail()) {
      if (!resultPage) renderResult();
      await showSaved();
    }
  }, recipient);
  function disposeResult() {
    resultPage?.dispose();
    resultPage = undefined;
    $("result").replaceChildren();
  }
  function renderOriginal(mail, location) {
    $("original").replaceChildren(...mail.paragraphs.map(paragraph => {
      const p = element("p", paragraph.text);
      if (location?.state === "located" && location.paragraphId === paragraph.id) {
        p.replaceChildren(paragraph.text.slice(0, location.start),
          element("mark", paragraph.text.slice(location.start, location.end)), paragraph.text.slice(location.end));
      }
      return p;
    }));
  }
  function setCount(id, value, unit) {
    const badge = $(id);
    badge.textContent = String(value);
    badge.hidden = value === 0;
    badge.title = value + " " + unit;
  }
  let countVersion = 0;
  async function refreshCounts() {
    if (!session) return;
    const token = ++countVersion;
    try {
      const tasks = await session.db.getTasks();
      if (token !== countVersion) return;
      const open = tasks.filter(t => t.status !== "completed");
      const now = Date.now();
      const reminders = open.filter(t => t.reminderAt != null && t.reminderAt <= now).length;
      setCount("count-今日",reminders,"条到时提醒");
      setCount("count-任务",open.length,"个未完成任务");
      setCount("pet-count",reminders,"条到时提醒");
    } catch {
      if (token === countVersion) for (const id of ["count-今日","count-任务","pet-count"]) $(id).hidden = true;
    }
  }
  function cardsContext() {
    return {
      storage: session.db,
      onTaskChanged: refreshCounts,
      onTaskConfirmed: refreshCounts,
      onNavigate(target) { navigate({ mail: "邮件", today: "今日", tasks: "任务" }[target]); },
    };
  }
  function renderResult() {
    disposeResult();
    const mail = access.getCurrentMail();
    if (!mail || activeView !== "邮件" || !preview) return;
    const entry = analyses.get(mailIdentity(mail));
    if (!entry || JSON.stringify(entry.selection.paragraphs) !== JSON.stringify(preview.paragraphs)) return;
    const sent = new Map(entry.selection.paragraphs.map(p => [p.id, p.text]));
    resultPage = mountMailResult($("result"), {
      ...cardsContext(),
      result: entry.result,
      currentUserName: $("account").selectedOptions[0].text,
      mail: {
        mailKey: virtualMailKey(mail.mailId), subject: mail.subject, sender: mail.sender,
        sentAt: mail.sentAt, timeZone: mail.timeZone, locale: mail.locale,
        analysisClassification: entry.result.classification.value,
        paragraphs: mail.paragraphs.map(({ id, text }) => ({ id, text, sentText: sent.get(id) })),
      },
      onEvidence(location) { renderOriginal(mail, location); },
    });
  }
  function matchingMails() {
    const query = $("mail-search").value.trim().toLocaleLowerCase();
    return mails.filter(mail => mail.accountId === session.id && mailbox.belongs(mail, $("folder").value) &&
      [mail.subject, mail.sender, mail.body].some(value => value.toLocaleLowerCase().includes(query)));
  }
  function renderList(matches = matchingMails()) {
    const current = access.getCurrentMail();
    $("list").replaceChildren(...matches.map(mail => {
      const button = element("button", "");
      const flags = mailbox.get(mail);
      button.type = "button";
      button.setAttribute("aria-current", String(mail === current));
      button.className = flags.read ? "is-read" : "unread";
      button.append(element("small",mail.sender), element("strong",mail.subject + (flags.starred ? " ★" : "")), element("span",mail.paragraphs[0]?.text ?? ""));
      button.onclick = () => {
        mailbox.update(mail, { read: true });
        openMail(mail);
        renderList();
        $("subject").focus();
      };
      return button;
    }));
    $("pick-mail").replaceChildren(...matches.map(mail => new Option(mail.subject, mail.mailId)));
    if (current) $("pick-mail").value = current.mailId;
    $("pick-mail").disabled = !matches.length;
    $("list-count").textContent = matches.length + " 封邮件";
    for (const button of $("folders").children) button.setAttribute("aria-current",button.dataset.folder === $("folder").value ? "page" : "false");
    const unread = mails.filter(m => m.accountId === session.id && mailbox.belongs(m,"unread")).length;
    $("pet").dataset.mailState = unread > 0 ? "unread" : "idle";
    setCount("count-邮件",unread,"封未读邮件");
    $("list-title").textContent = $("folder").selectedOptions[0].text;
    $("list-empty").hidden = matches.length > 0;
    $("list-empty").textContent = $("mail-search").value.trim() ? "没有匹配的邮件。" : "这个文件夹暂无邮件。";
  }
  function updateMailActions(mail) {
    const flags = mailbox.get(mail);
    $("read-toggle").textContent = flags.read ? "标为未读" : "标为已读";
    $("star-toggle").textContent = flags.starred ? "取消星标" : "加星标";
    $("star-toggle").setAttribute("aria-pressed", String(flags.starred));
    $("archive-toggle").textContent = flags.archived ? "移回收件箱" : "归档";
  }
  function showFolder() {
    const matches = matchingMails();
    if (!matches.includes(access.getCurrentMail())) openMail(matches[0]);
    renderList(matches);
  }
  async function showSaved() {
    const revision = ++readRevision;
    const mail = access.getCurrentMail();
    if (!mail || mail.accountId !== session?.id) return;
    try {
      const label = await accounts.savedLabel(session, mail.mailId);
      if (revision === readRevision) $("saved-classification").textContent = label;
    } catch {
      if (revision === readRevision) $("saved-classification").textContent = "读取本地分类失败，请重新打开邮件。";
    }
  }
  function refreshPreview() {
    uiRevision++;
    access.invalidate();
    const mail = access.getCurrentMail();
    preview = mail && prepareSelection(mail, edits);
    $("status").textContent = "";
    if (!preview) {
      $("send").disabled = true;
      disposeResult();
      return;
    }
    const paragraphs = preview.paragraphs;
    $("preview").replaceChildren(...paragraphs.map(p => element("p", p.text)));
    if (!paragraphs.length) $("preview").textContent = "请至少选中一段正文。";
    $("send").disabled = !paragraphs.length;
    renderOriginal(mail);
    renderResult();
  }
  function openMail(mail) {
    access.setMail(mail);
    $("saved-classification").textContent = "";
    ++readRevision;
    edits.clear();
    $("message").hidden = $("analysis-form").hidden = !mail;
    if (!mail) $("original").replaceChildren();
    $("subject").textContent = mail?.subject ?? "选择一封邮件";
    $("sender").textContent = mail?.sender ?? "";
    $("edits").replaceChildren();
    if (!mail) { refreshPreview(); return; }
    void showSaved();
    updateMailActions(mail);
    for (const p of mail.paragraphs) {
      const row = element("div","");
      row.className = "edit";
      const label = element("label","");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = p.selected;
      label.append(check, " " + p.id);
      const input = document.createElement("textarea");
      input.rows = 1;
      input.value = p.text;
      input.disabled = !check.checked;
      input.setAttribute("aria-label",p.id + " 发送文本");
      function edit() {
        input.disabled = !check.checked;
        edits.set(p.id,{ selected: check.checked, text: input.value });
        refreshPreview();
      }
      check.onchange = edit;
      input.oninput = edit;
      row.append(label,input);
      $("edits").append(row);
    }
    refreshPreview();
  }
  const root = document.documentElement;
  const skinKey = "mailpet.pet.skin";
  function applySkin(skin) {
    root.dataset.skin = skin === "cat" ? "cat" : "classic";
  }
  applySkin(localStorage.getItem(skinKey) ?? "cat");
  function applyPreference(key, value) {
    root.dataset[key] = String(value);
    if (key === "pinned") {
      const pet = $("pet");
      if (value) $("pet-menu").before(pet);
      else $("addin-cmd").after(pet);
    }
  }
  applyPreference("pinned", localStorage.getItem("mailpet.pet.pinned") !== "false");
  const reduced = localStorage.getItem("mailpet.pet.reduced");
  applyPreference("reduced", reduced === null ? matchMedia("(prefers-reduced-motion: reduce)").matches : reduced === "true");

  function settings() {
    const panel = element("section", "");
    const name = $("account").selectedOptions[0].textContent;
    const id = session.id;
    const clear = element("button", "清除此账号的本机数据");
    const message = element("p", "");
    message.setAttribute("role", "status");
    clear.onclick = async () => {
      if (!window.confirm(`清除 ${name} 在本浏览器的邮件状态、分析记录、任务、规则和标签？此操作无法撤销。`)) return;
      clear.disabled = true;
      batchPanel.changeAccount(id);
      refreshPreview();
      session = accounts.bind(id);
      ++readRevision;
      $("saved-classification").textContent = "";
      try {
        await accounts.clear(id);
        mailbox.clearAccount(id);
        for (const mail of mails.filter(mail => mail.accountId === id)) analyses.delete(mailIdentity(mail));
        renderList();
        if (access.getCurrentMail()) updateMailActions(access.getCurrentMail());
        disposeResult();
        void refreshCounts();
        message.textContent = name + " 的本机数据已清除。";
      } catch (error) {
        message.textContent = "清除失败：" + error.message;
      } finally {
        clear.disabled = false;
      }
    };
    panel.append($("preferences").content.cloneNode(true));
    const choices = panel.querySelectorAll("[data-skin]");
    function markSkin() {
      for (const button of choices) button.setAttribute("aria-pressed", String(button.dataset.skin === root.dataset.skin));
    }
    markSkin();
    for (const button of choices) button.onclick = () => {
      applySkin(button.dataset.skin);
      localStorage.setItem(skinKey, root.dataset.skin);
      markSkin();
    };
    for (const toggle of panel.querySelectorAll("[data-pref]")) {
      const key = toggle.dataset.pref;
      toggle.checked = key === "quiet" ? $("pet").classList.contains("quiet") : root.dataset[key] === "true";
      toggle.onchange = () => {
        if (key === "quiet") $("quiet").click();
        else {
          applyPreference(key, toggle.checked);
          localStorage.setItem("mailpet.pet." + key, String(toggle.checked));
        }
      };
    }
    panel.querySelector(".pet-settings").append(clear, message);
    return panel;
  }
  const { navigate } = mountApp({
    views: { "设置": settings },
    mounts: {
      "今日": container => mountToday(container, cardsContext()),
      "任务": container => mountTasks(container, cardsContext()),
      "纠错与规则": container => mountRules(container, { service: session.rules }),
      "验证": container => mountValidation(container, { service: session.rules }),
    },
    onNavigate(view) {
      if (!view) void refreshCounts();
      activeView = view;
      if (view === "邮件" && session) {
        renderResult();
        void showSaved();
      } else disposeResult();
    },
  });
  function changeAccount() {
    session = accounts.bind($("account").value);
    batchPanel.changeAccount($("account").value);
    $("folder").value = "inbox";
    $("mail-search").value = "";
    showFolder();
    $("panel-state").textContent = $("pet").classList.contains("quiet") ? "● 免打扰" : "● " + $("account").selectedOptions[0].textContent;
    $("pet-date").textContent = new Intl.DateTimeFormat("zh-CN",{month:"long",day:"numeric",weekday:"long"}).format(new Date());
    navigate("", false);
  }
  for (const account of inbox.accounts) $("account").add(new Option(account.name, account.accountId));
  $("account").disabled = false;
  $("account").onchange = changeAccount;
  for (const [i, option] of [...$("folder").options].entries()) {
    const button = element("button", "");
    const icon = element("span",["▣","✉","☆","▤"][i]);
    icon.setAttribute("aria-hidden","true");
    button.append(icon, option.text);
    button.dataset.folder = option.value;
    button.onclick = () => { $("folder").value = option.value; showFolder(); };
    $("folders").append(button);
  }
  $("pick-mail").onchange = () => {
    const mail = matchingMails().find(m => m.mailId === $("pick-mail").value);
    if (mail) { mailbox.update(mail,{read:true}); openMail(mail); renderList(); }
  };
  $("folder").onchange = showFolder;
  $("mail-search").oninput = showFolder;
  $("read-toggle").onclick = () => {
    const mail = access.getCurrentMail();
    mailbox.update(mail, { read: !mailbox.get(mail).read });
    updateMailActions(mail);
    renderList();
  };
  $("star-toggle").onclick = () => {
    const mail = access.getCurrentMail();
    mailbox.update(mail, { starred: !mailbox.get(mail).starred });
    updateMailActions(mail);
    renderList();
  };
  $("archive-toggle").onclick = () => {
    const mail = access.getCurrentMail();
    mailbox.update(mail, { archived: !mailbox.get(mail).archived });
    showFolder();
    $("list").querySelector("button")?.focus();
  };
  $("send").onclick = async () => {
    const version = uiRevision;
    const mail = access.getCurrentMail();
    const selection = preview;
    $("send").disabled = true;
    $("status").textContent = "正在分析所选段落…";
    analyses.delete(mailIdentity(mail));
    disposeResult();
    try {
      const result = await access.analyzeSelection(selection);
      if (!result || version !== uiRevision) return;
      $("status").textContent = "分析完成，正在保存…";
      await accounts.save(mail, result, () => version === uiRevision);
      if (version !== uiRevision) return;
      analyses.set(mailIdentity(mail), { result, selection });
      renderResult();
      $("status").textContent = "分析完成，已保存到当前账号。";
      await showSaved();
    } catch (error) {
      if (version === uiRevision) $("status").textContent = error.message;
    } finally {
      if (version === uiRevision) $("send").disabled = false;
    }
  };
  changeAccount();
}
start().catch(error => { $("subject").textContent = error.message; });
