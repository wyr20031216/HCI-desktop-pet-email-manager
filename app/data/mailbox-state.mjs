const storageKey = "mailpet-virtual-inbox-v1";

export function mailIdentity(mail) {
  return JSON.stringify([mail.accountId, mail.mailId]);
}

export function createMailboxState() {
  let preferences = new Map();
  try {
    preferences = new Map(JSON.parse(localStorage.getItem(storageKey) ?? "[]"));
  } catch { /* Mail can still be read when browser storage is unavailable. */ }

  function get(mail) {
    return preferences.get(mailIdentity(mail)) ?? { read: false, starred: false, archived: false };
  }

  function persist() {
    try { localStorage.setItem(storageKey, JSON.stringify([...preferences])); } catch { /* Use the current session. */ }
  }

  return {
    get,
    update(mail, changes) {
      preferences.set(mailIdentity(mail), { ...get(mail), ...changes });
      persist();
    },
    belongs(mail, folder) {
      const { read, starred, archived } = get(mail);
      if (folder === "archive") return archived;
      if (archived) return false;
      return folder === "inbox" || (folder === "starred" ? starred : !read);
    },
    clearAccount(accountId) {
      const prefix = JSON.stringify([accountId]).slice(0, -1) + ",";
      for (const key of preferences.keys()) {
        if (typeof key === "string" && key.startsWith(prefix)) preferences.delete(key);
      }
      persist();
    },
  };
}
