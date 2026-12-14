/**
 * Gmail push: tells your agent about each new inbox email within about a minute.
 * Runs in your own Google account (script.google.com), every minute.
 * It sends the agent only the Gmail thread and message IDs, never the email's text:
 * the agent reads the email itself through its Gmail connector.
 *
 * Setup: replace <YOUR_TASK_ID> below with your messages task's ID (trig_...).
 * Project Settings -> Script properties -> add KK_FIRE_TOKEN = that task's API token.
 * Then run kkInstall once and approve the permissions. kkUninstall stops it.
 */
const KK_FIRE_URL = 'https://api.anthropic.com/v1/claude_code/routines/<YOUR_TASK_ID>/fire';
const KK_QUERY = 'in:inbox -category:promotions -category:social -category:forums';
const KK_OVERLAP_MS = 3 * 60 * 1000;  // re-scan the last 3 minutes; the seen-list stops repeats
const KK_SEEN_MAX = 300;

function kkInstall() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'kkCheckMail')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('kkCheckMail').timeBased().everyMinutes(1).create();
  PropertiesService.getScriptProperties().setProperty('KK_LAST_MS', String(Date.now()));
  Logger.log('Agent Gmail push installed: checks every minute, starting now.');
}

function kkUninstall() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'kkCheckMail')
    .forEach(t => ScriptApp.deleteTrigger(t));
  Logger.log('Agent Gmail push stopped.');
}

function kkCheckMail() {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('KK_FIRE_TOKEN');
  if (!token) throw new Error('Missing script property KK_FIRE_TOKEN');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    const me = Session.getEffectiveUser().getEmail().toLowerCase();
    const last = Number(props.getProperty('KK_LAST_MS') || Date.now());
    const since = last - KK_OVERLAP_MS;
    const seen = JSON.parse(props.getProperty('KK_SEEN') || '[]');
    const threads = GmailApp.search(KK_QUERY + ' after:' + Math.floor(since / 1000), 0, 25);
    const items = [];
    const newSeen = [];
    let maxMs = last;
    threads.forEach(t => t.getMessages().forEach(m => {
      const ms = m.getDate().getTime();
      const id = m.getId();
      if (ms < since || seen.indexOf(id) >= 0) return;
      newSeen.push(id);
      maxMs = Math.max(maxMs, ms);
      if (m.getFrom().toLowerCase().indexOf(me) >= 0) return;  // your own mail
      if (m.isInTrash() || m.isDraft()) return;
      items.push('thread=' + t.getId() + ' message=' + id);
    }));
    if (items.length > 0) {
      const res = UrlFetchApp.fetch(KK_FIRE_URL, {
        method: 'post',
        contentType: 'application/json',
        headers: {
          'Authorization': 'Bearer ' + token,
          'anthropic-beta': 'experimental-cc-routine-2026-04-01',
          'anthropic-version': '2023-06-01',
        },
        payload: JSON.stringify({ text: 'EMAIL\n' + items.join('\n') }),
        muteHttpExceptions: true,
      });
      if (res.getResponseCode() >= 300) {
        // Don't save state: the next minute retries these emails.
        Logger.log('kk fire failed: HTTP ' + res.getResponseCode() + ' ' + res.getContentText().slice(0, 300));
        return;
      }
    }
    props.setProperty('KK_SEEN', JSON.stringify(seen.concat(newSeen).slice(-KK_SEEN_MAX)));
    props.setProperty('KK_LAST_MS', String(maxMs));
  } finally {
    lock.releaseLock();
  }
}
