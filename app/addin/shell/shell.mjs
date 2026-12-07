import { createAccess, prepareSelection, readMail } from "./access.mjs";
import { mountBatchPanel } from "./batch-panel.mjs";
import { createAccountManager, virtualMailKey } from "./account.mjs";
import { createMailboxState, mailIdentity } from "./mailbox-state.mjs";
import { mountMailResult, mountTasks, mountToday } from "../cards/pages.ts";
import { mountRules, mountValidation } from "../rules/pages.ts";
const $ = id => document.getElementById(id);
const folderLabels = { inbox: "收件箱", unread: "未读", starred: "星标", archive: "归档" };
const tiles = [
  ["今日","◷","今日到期与待办提醒"], ["邮件","✉","选段分析、摘要与原文定位"],
  ["任务","☑","搜索、筛选与跟进任务"], ["纠错与规则","⚖","修正分类、预览规则影响"],
  ["验证","✓","核对样本与分类变化"], ["设置","⚙","账号与本机数据"],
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
  let correctionMailKey;
  const batchPanel = mountBatchPanel(mails, runtime.endpoint, async (mail, result, current, selection) => {
    await accounts.save(mail, result, current);
    if (!current() || mail.accountId !== session.id) return;
    analyses.set(mailIdentity(mail), { result, selection });
    if (mail === access.getCurrentMail()) {
      if (!resultPage) renderResult();
      await showSaved();
    }
  }, recipient, mail => {
    if (mail.accountId !== session.id) return;
    correctionMailKey = virtualMailKey(mail.mailId);
    navigate("纠错与规则");
  });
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
      compactEvidence: true,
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
    $("list-title").textContent = folderLabels[$("folder").value];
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
      if (!window.confirm(document.documentElement.lang === "en" ? `Clear local mail status, analyses, tasks, rules and tags for ${name}? This cannot be undone.` : `清除 ${name} 在本浏览器的邮件状态、分析记录、任务、规则和标签？此操作无法撤销。`)) return;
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
      "纠错与规则": container => {
        const initialMailKey = correctionMailKey;
        correctionMailKey = undefined;
        return mountRules(container, { service: session.rules, initialMailKey });
      },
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
    $("pet-date").textContent = new Intl.DateTimeFormat(document.documentElement.lang,{month:"long",day:"numeric",weekday:"long"}).format(new Date());
    navigate("", false);
  }
  for (const account of inbox.accounts) $("account").add(new Option(account.name, account.accountId));
  $("account").disabled = false;
  $("account").onchange = changeAccount;
  for (const [i, option] of [...$("folder").options].entries()) {
    const button = element("button", "");
    const icon = element("span",["▣","✉","☆","▤"][i]);
    icon.setAttribute("aria-hidden","true");
    button.append(icon, folderLabels[option.value]);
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
const englishLabels = new Map(`
语言|Language
账号|Account
MailPet · 虚拟邮箱|MailPet · Mailbox
邮箱|Mailbox
搜索邮件|Search mail
搜索邮件、发件人或正文|Search mail, senders or messages
邮件操作|Mail actions
文件夹|Folders
当前文件夹|Current folder
收件箱|Inbox
未读|Unread
星标|Starred
归档|Archive
标为未读|Mark unread
标为已读|Mark read
加星标|Star
取消星标|Unstar
移回收件箱|Move to inbox
选择一封邮件|Select a message
正在读取邮箱…|Loading mailbox…
没有匹配的邮件。|No matching messages.
这个文件夹暂无邮件。|This folder is empty.
今日|Today
邮件|Mail
任务|Tasks
纠错与规则|Corrections & Rules
验证|Validation
设置|Settings
面板|Panel
今日到期与待办提醒|Due today and upcoming reminders
选段分析、摘要与原文定位|Analyze passages, view summaries and locate evidence
搜索、筛选与跟进任务|Search, filter and track tasks
修正分类、预览规则影响|Correct classifications and preview rule effects
核对样本与分类变化|Review samples and classification changes
账号与本机数据|Account and local data
打开面板|Open panel
打开任务|Open tasks
开启免打扰|Enable Do Not Disturb
退出免打扰|Turn off Do Not Disturb
免打扰|Do Not Disturb
打开今日|Open Today
关闭面板|Close panel
返回功能菜单|Back to menu
桌宠功能|Pet features
打开 MailPet 桌宠面板|Open MailPet panel
关闭 MailPet 桌宠面板|Close MailPet panel
打开桌宠面板（Alt+P）|Open pet panel (Alt+P)
切换桌宠提醒角标|Toggle the pet reminder badge
Esc 关闭 · Alt+P 开关面板 · 右键桌宠查看更多|Esc to close · Alt+P to toggle · Right-click the pet for more
当前邮件|Current message
选择发送的段落|Select passages to send
发送预览|Sending preview
接收方 · 本地模拟分析服务|Recipient · Local mock service
接收方 · 阿里云百炼|Recipient · Alibaba Cloud Model Studio
确认并分析|Confirm and analyze
请至少选中一段正文。|Select at least one passage.
批量分析|Batch analysis
扫描近期邮件|Scan recent mail
勾选邮件并核对发送内容|Select messages and review the passages
确认批量分析|Confirm batch analysis
取消本批|Cancel batch
只重试失败邮件|Retry failed messages
桌宠样式|Pet appearance
经典蓝星|Classic blue star
信箱小猫|Mailbox cat
提醒与桌宠|Reminders and pet
桌宠置顶|Keep pet on top
在邮箱窗口右下角悬浮，关闭后收回工具栏|Float in the lower-right corner. Turn off to dock in the toolbar.
减少动效|Reduce motion
关闭桌宠动作和面板弹出动画|Turn off pet and panel animations
隐藏桌宠提醒角标|Hide the pet reminder badge
数据与隐私|Data and privacy
任务、证据和规则按虚拟账号保存在当前浏览器。|Tasks, evidence and rules are stored per account in this browser.
清除此账号的本机数据|Clear local data for this account
正在分析所选段落…|Analyzing selected passages…
分析完成，正在保存…|Analysis complete. Saving…
分析完成，已保存到当前账号。|Analysis saved to this account.
今日截止|Due today
待处理任务|Pending tasks
正在刷新今日任务…|Refreshing tasks…
到期提醒|Due reminders
没有新的到期提醒。|No new reminders.
查看全部任务|View all tasks
今天需要处理什么|What needs attention today
管理本地待办|Manage local tasks
搜索任务|Search tasks
标题、负责人或来源|Title, owner or source
状态|Status
未完成|Open
待办|To do
未注明|Unspecified
无截止时间|No due date
已完成|Completed
全部|All
等待中|Waiting
完成|Complete
撤销完成|Undo completion
标记等待中|Mark as waiting
条件已满足，恢复待办|Resume task
修改任务|Edit task
取消|Cancel
手动添加任务|Add task manually
清除搜索和筛选|Clear search and filters
没有符合当前筛选的任务。|No tasks match these filters.
此分组暂无任务。|No tasks in this group.
AI 分析结果|AI analysis
AI 摘要|AI summary
摘要|Summary
查看摘要证据|View summary evidence
分类判断|Classification
分类|Classification
查看分类依据|View classification evidence
需行动|Action required
需要行动|Action required
仅供知悉|For information
待核对|Needs review
已定位|Verified
缺失|Missing
未识别，请人工核对|Unverified. Review manually.
动作|Action
负责人|Owner
期限|Due
查看动作证据|View action evidence
查看负责人证据|View owner evidence
查看期限证据|View due-date evidence
引文只能证明原句存在，是否属于你仍需人工确认。|A quote verifies the wording. Confirm whether the task is yours.
这项任务由你负责吗？|Are you responsible for this task?
由我负责|Assign to me
与我无关|Not my task
已确认由你负责。请核对字段并设置截止与提醒。|Assigned to you. Review the details, due date and reminder.
已标记为与我无关；未创建本地任务，也未修改服务器邮件。|Marked as not yours. No task was created.
保存任务|Save task
任务标题|Task title
截止方式|Due date type
截止日期|Due date
截止时间|Deadline
仅日期|Date only
具体时间|Date and time
提醒时间|Reminder time
手动补录事项|Add a missing action
手动任务|Manual task
手动任务会保存在当前账号，不经过 AI，也不产生证据高亮。|Manual tasks are saved to this account without AI analysis or evidence highlights.
人工补充的标题、负责人和期限会标记为用户填写。|Manually supplied titles, owners and dates are marked as user-entered.
人工填写的字段不会显示为 AI 证据。|User-entered fields have no AI evidence.
没有对应的邮件事项？|Missing a mail action?
漏提事项？|Missing an action?
创建本地任务|Create local task
新建本地任务|New local task
确认待办|Confirm task
再次确认并保存|Confirm and save
修改字段|Edit fields
返回字段|Return to field
这封邮件没有识别出候选事项，你仍可手动补录。|No actions found. You can add one manually.
纠正单封邮件|Correct one message
默认只纠正本封。推广到同一发件人或项目之前，请先查看影响与未命中对照。已有待办保持不变。|Correct one message here. Preview matches and controls before applying a sender or project rule. Existing tasks are preserved.
待纠正邮件|Message to correct
单封目标分类|New message classification
仅纠正本封|Correct this message only
单封分类已保存。|Message classification saved.
预览规则推广|Preview a rule
规则范围|Rule scope
推广范围|Apply to
同一发件人|Same sender
同一项目|Same project
发件人邮箱|Sender email
目标分类|Target classification
规则目标分类|Rule target classification
本次确认的历史邮件样本|Historical messages to include
预览影响|Preview impact
项目标签|Project tags
新标签名称|New tag name
建立标签|Create tag
项目规则按邮件已有标签匹配。新建标签不会自动给邮件添加标签；邮件标签由接入页面管理。|Project rules match existing message tags. Creating a tag does not assign it to messages.
确认并启用规则|Confirm and enable rule
纠正此邮件分类|Correct this message
使用所选邮件的发件人|Use selected message’s sender
提醒时间晚于截止时间，可能错过处理窗口。|The reminder is after the deadline. You may miss the time you need to act.
我确认提醒晚于截止时间，仍要保留该提醒。|I confirm that I want to keep this reminder after the deadline.
请检查以下内容：|Please review the following:
已保存规则|Saved rules
尚未建立规则。|No rules yet.
刷新邮件与规则|Refresh messages and rules
导出当前输入|Export current input
规则效果验证|Rule validation
独立人工参照须由你另行判断。单封纠错不会自动成为参照；参照只适用于标注时的邮件版本。|Judge each reference independently. Corrections do not create references. A reference applies to the message version you reviewed.
参照邮件|Reference message
人工参照|Human reference
人工参照分类|Reference classification
我已独立判断，不以规则目标或模型输出代替答案|I made an independent judgment.
保存独立人工参照|Save independent reference
当前邮件与参照|Messages and references
历史分类变化|Classification history
刷新验证结果|Refresh validation
尚无已提交的分类影响。先在纠错与规则页预览并提交规则。|No rule changes yet. Preview and apply a rule in Corrections & Rules.
没有版本一致的独立人工参照，仅报告分类变化。|No version-matched reference. Only classification changes are shown.
规则影响预览|Rule impact preview
确认撤销此版本|Confirm rollback
已包含未命中对照。|Includes an unmatched control.
所选样本全部命中，没有未命中对照。|All selected samples match. No unmatched control.
本次样本为空，没有未命中对照。|No samples or unmatched controls.
本次没有历史邮件样本；启用后仅对之后处理的匹配邮件生效。|No historical samples. The rule will apply to future matching messages.
预览已生成，请核对影响后确认。|Preview ready. Review the impact before confirming.
保存成功，已有待办保持不变。|Saved. Existing tasks are unchanged.
独立人工参照已保存。|Independent reference saved.
验证结果已刷新。|Validation refreshed.
分类相同，来源变化|Same classification, different source
分类与来源保持不变|Classification and source unchanged
分类变化|Classification changed
已跳过，不修改|Skipped
已启用|Enabled
已暂停|Paused
已撤销|Revoked
请选择项目标签|Select a project tag
列表已刷新。|List refreshed.
标签已建立。|Tag created.
人工判断|Human judgment
AI / 初始分类|AI / initial classification
人工纠错|Manual correction
分析服务|Analysis service
分类规则|Classification rule
未标注独立参照|No independent reference
参照已过期，请重新核对|Reference outdated. Review again.
请先确认这是独立人工判断。|Confirm your independent judgment first.
已保存的历史影响|Saved historical impact
撤销影响清单|Rollback preview
人工填写|User supplied
我|Me
未填写时显示为“我”|Defaults to Me
正在刷新今日任务…|Refreshing today's tasks…
`.trim().split("\n").map(row => row.split("|")));

function englishText(text) {
  const label = text.trim();
  if (englishLabels.has(label)) return text.replace(label, englishLabels.get(label));
  if (label.startsWith("MailPet · ")) return "MailPet · " + (englishLabels.get(label.slice("MailPet · ".length)) ?? label.slice("MailPet · ".length));
  const decision = (classification, source) => (englishLabels.get(classification) ?? classification) + " (" + (englishLabels.get(source) ?? source) + ")";
  return text
    .replace(/^分类依据 (\d+)$/, "Classification evidence $1")
    .replace(/^已保存分类 · (.+?)（(.+)）$/, (_, type, source) => "Saved classification · " + decision(type, source))
    .replace(/^(之前|之后)：(.+?)（(.+)）$/, (_, when, type, source) => (when === "之前" ? "Before: " : "After: ") + decision(type, source))
    .replace(/^(.+)：(需行动|待核对|仅供知悉)（(.+?)）；(.+)。$/, (_, subject, type, source, reference) => subject + ": " + decision(type, source) + " · " + (englishLabels.get(reference) ?? reference.replace(/^人工参照为(.+)$/, (_, value) => "Reference: " + (englishLabels.get(value) ?? value))))
    .replace(/^有效人工参照 (\d+\/\d+)；改善 (\d+)，变差 (\d+)，持平 (\d+)。$/, "Valid references: $1 · Improved: $2 · Worse: $3 · Unchanged: $4")
    .replace(/^持平且正确 (\d+)，持平且仍错误 (\d+)。$/, "Unchanged: $1 correct, $2 incorrect.")
    .replace(/^正确数：之前 (\d+\/\d+) → 之后 (\d+\/\d+)。$/, "Correct: $1 before → $2 after")
    .replace(/^改用建议时间 /, "Use suggested time: ")
    .replace(/^邮件原话：/, "Original wording: ")
    .replace(/^段落 (P\d+)$/, "Passage $1")
    .replace(/^变更记录 #(\d+) · (\d+) 封$/, "Change #$1 · $2 messages")
    .replace(/^(暂停规则|预览撤销规则) #(\d+)$/, (_, action, order) => (action === "暂停规则" ? "Pause rule #" : "Preview rollback of rule #") + order)
    .replace(/^(\d+) 封邮件$/, "$1 messages")
    .replace(/^确认分析 (\d+) 封$/, "Analyze $1 messages")
    .replace(/^样本日期 (.+?) · .+接收方 · (.+)$/, (_, date, service) => "Sample date " + date + " · Last 7 days, up to 50 messages. Select up to 5. Recipient · " + (service === "阿里云百炼" ? "Alibaba Cloud Model Studio" : "Local mock service"))
    .replace(/^邮件 (\d+) 封，分类变化 (\d+) 封。$/, "$1 messages, $2 classifications changed.")
    .replace(/^缺少参照 (\d+) 封，参照过期 (\d+) 封；.*$/, "Missing references: $1. Outdated references: $2. Both are excluded from evaluation.")
    .replace(/^显示 (\d+) \/ (\d+) 条任务$/, "Showing $1 of $2 tasks")
    .replace(/^候选事项 · /, "Suggested actions · ").replace(/^事项 (\d+)$/, "Action $1")
    .replace(/^任务已保存：/, "Task saved: ").replace(/^负责人：/, "Owner: ").replace(/^截止：/, "Due: ").replace(/^提醒：/, "Reminder: ")
    .replace(/^P(\d+) 发送文本$/, "P$1 outgoing text")
    .replace(/^● 免打扰$/, "● Do Not Disturb")
    .replace(/^(打开|关闭) MailPet 桌宠面板（Alt\+P）$/, (_, verb) => (verb === "打开" ? "Open" : "Close") + " MailPet panel (Alt+P)")
    .replace(/^已分析 (\d+) \/ 失败 (\d+) \/ 未分析 (\d+)$/, "Analyzed $1 / Failed $2 / Skipped $3")
    .replace(/^(.*) · 已分析 /, "$1 · Analyzed ");
}

function installLanguageSwitch() {
  const select = $("language");
  const originals = new WeakMap();
  const attributes = ["title", "aria-label", "placeholder"];
  const protectedContent = "script,style,textarea,#subject,#sender,#original,#preview p,#list,#pick-mail,#account,#language,blockquote";
  function update(node, key, value, write) {
    const fields = originals.get(node) ?? {};
    const previous = fields[key];
    const source = previous?.shown === value ? previous.source : value;
    const shown = select.value === "en" ? englishText(source) : source;
    if (shown !== source || previous) {
      fields[key] = { source, shown };
      originals.set(node, fields);
    }
    if (shown !== value) write(shown);
  }
  function apply(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.parentElement?.closest(protectedContent)) update(node, "text", node.data, value => { node.data = value; });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE || node.matches(protectedContent)) return;
    for (const key of attributes) {
      if (node.hasAttribute(key)) update(node, key, node.getAttribute(key), value => node.setAttribute(key, value));
    }
    for (const child of node.childNodes) apply(child);
  }
  function setLanguage() {
    document.documentElement.lang = select.value;
    apply(document.body);
    document.title = select.value === "en" ? "MailPet · Mailbox" : "MailPet · 虚拟邮箱";
    $("pet-date").textContent = new Intl.DateTimeFormat(select.value, { month:"long", day:"numeric", weekday:"long" }).format(new Date());
  }
  select.value = localStorage.getItem("mailpet.language") === "en" ? "en" : "zh-CN";
  select.onchange = () => { localStorage.setItem("mailpet.language", select.value); setLanguage(); };
  setLanguage();
  new MutationObserver(records => {
    for (const record of records) {
      if (record.type === "childList") { for (const child of record.addedNodes) apply(child); }
      else apply(record.target);
    }
  }).observe(document.body, {subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:attributes});
}

installLanguageSwitch();
