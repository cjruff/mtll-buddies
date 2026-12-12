/**
 * MTLL Challenger Buddies — Coordinator web page (back end)
 * File: AdminWeb.gs   (pairs with AdminPage.html)
 *
 * The coordinator page is this same script deployed a SECOND time as a web app:
 *   Deploy > New deployment > Web app > Execute as: Me > Who has access: Only myself
 * Google makes you sign in to the coordinator Google account before the page
 * opens, so there is no separate password. Paste that /exec link into
 * Settings > Admin Page URL and the "Coordinator log-in" link appears on the
 * public page.
 *
 * Every function here that isn't private (no trailing underscore) starts with
 * requireAdmin_(), the same check the Sheet's Buddies menu uses.
 */

/** Served by doGet() in Code.gs when the link has ?admin=1. */
function adminPage_() {
  try { requireAdmin_(); } catch (err) {
    return HtmlService.createHtmlOutput('<div style="font-family:Arial,sans-serif;text-align:center;padding:40px 16px">' +
      '<h2 style="color:#2B3187">Coordinator only</h2><p>This page only opens for the Buddy Coordinator Google account.</p>' +
      '<p style="color:#666;font-size:14px">If that\'s you: sign out of other Google accounts, or open this link in a private window ' +
      'signed in to only the coordinator account.</p></div>')
      .setTitle('MTLL Buddies · Coordinator').addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }
  return HtmlService.createHtmlOutputFromFile('AdminPage')
    .setTitle('MTLL Buddies · Coordinator')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/* =========================================================================
 * DASHBOARD
 * ========================================================================= */

/** Everything the coordinator page shows, including private contact info. */
function adminGetData(showPast) {
  requireAdmin_();
  const s = getSettings_();
  const today = dayKey_(new Date());
  const tz = tz_();

  const bySlot = {};
  let cancelled = 0;
  readTable_(TAB.SIGNUPS).forEach(r => {
    if (!r['Slot ID']) return;
    if (/cancel/i.test(r['Status'])) { cancelled++; return; }
    const sub = asDate_(r['Submitted']);
    (bySlot[String(r['Slot ID'])] = bySlot[String(r['Slot ID'])] || []).push({
      id: String(r['Signup ID'] || ''),
      name: String(r['Name'] || ''),
      qty: qtyOf_(r),
      comment: String(r['Comment'] || ''),
      email: String(r['Email'] || ''),
      cell: String(r['Cell'] || ''),
      textsOk: yes_(r['Texts OK']),
      submitted: sub ? Utilities.formatDate(sub, tz, 'M/d h:mm a') : ''
    });
  });

  const days = [], byKey = {};
  let pastHidden = 0, totalSlots = 0, totalPeople = 0;
  loadSlots_().forEach(sl => {
    const past = sl.dayKey < today;
    if (past && !showPast) { if (!byKey['p' + sl.dayKey]) { byKey['p' + sl.dayKey] = 1; pastHidden++; } return; }
    let d = byKey[sl.dayKey];
    if (!d) {
      d = byKey[sl.dayKey] = { key: sl.dayKey, date: sl.dateText, weekday: sl.weekday, location: sl.location, past: past, slots: [] };
      days.push(d);
    }
    const people = bySlot[sl.id] || [];
    const filled = people.reduce((a, p) => a + p.qty, 0);
    totalSlots++; totalPeople += filled;
    d.slots.push({
      id: sl.id, start: sl.start, end: sl.end, role: sl.role, location: sl.location,
      capacity: sl.capacity, filled: filled, status: sl.status, notes: sl.notes, signups: people
    });
  });

  return {
    season: String(s['Season Name'] || s['Page Title'] || ''),
    title: String(s['Page Title'] || ''),
    signupsOpen: !no_(s['Sign-Ups Open']),
    remindersOn: remindersOn_(),
    reminderDays: reminderDays_(s),
    smsReady: !!twilio_(),
    emailQuota: MailApp.getRemainingDailyQuota(),
    publicUrl: String(s['Public Page URL'] || ''),
    sheetUrl: ss_().getUrl(),
    me: String(Session.getActiveUser().getEmail() || ''),
    hasSlots: loadSlots_().length > 0,
    pastHidden: pastHidden,
    cancelledCount: cancelled,
    totals: { slots: totalSlots, people: totalPeople },
    days: days
  };
}

/** Open or close sign-ups on the public page. */
function adminSetSignupsOpen(open) {
  requireAdmin_();
  setSetting_('Sign-Ups Open', open ? 'Yes' : 'No');
  return { ok: true };
}

/** Turn the daily reminder emails on or off. */
function adminSetReminders(on) {
  requireAdmin_();
  if (on) startReminders_(); else removeReminderTriggers_();
  return { ok: true, on: remindersOn_() };
}

/** changes = {status: 'Open'|'Closed'|'Cancelled', capacity: number} */
function adminUpdateSlot(slotId, changes) {
  requireAdmin_();
  changes = changes || {};
  const sl = findSlot_(slotId);
  if (!sl) throw new Error('That time slot no longer exists. Tap Refresh.');
  const upd = {};
  if (changes.status) {
    if (['Open', 'Closed', 'Cancelled'].indexOf(changes.status) < 0) throw new Error('Unknown status.');
    upd['Status'] = changes.status;
  }
  if (changes.capacity !== undefined) {
    const c = parseInt(changes.capacity, 10);
    if (!(c >= 0 && c <= 999)) throw new Error('Spots must be a number from 0 to 999.');
    upd['Capacity'] = c;
  }
  updateRecord_(TAB.SLOTS, sl.row, upd);
  return { ok: true };
}

/* =========================================================================
 * REMOVE A SIGN-UP
 * ========================================================================= */

/** Deletes the sign-up row. If notify is true, emails the volunteer that they were removed. */
function adminDeleteSignup(signupId, notify, note) {
  requireAdmin_();
  signupId = String(signupId || '');
  if (!signupId) throw new Error('This sign-up has no ID, so it can only be removed in the Sheet.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('The sign-up sheet is busy. Please try again in a moment.');
  let r;
  try {
    r = readTable_(TAB.SIGNUPS).filter(x => String(x['Signup ID']) === signupId)[0];
    if (!r) throw new Error('That sign-up is already gone. Tap Refresh.');
    sheet_(TAB.SIGNUPS).deleteRow(r._row);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  const s = getSettings_();
  let emailed = false;
  if (notify && r['Email']) {
    try {
      const extra = String(note || '').trim().slice(0, 1000);
      MailApp.sendEmail(mailOptions_(s, {
        to: String(r['Email']),
        subject: 'Your Buddy sign-up was removed: ' + r['Slot'],
        htmlBody: emailShell_('<p>Hi ' + esc_(r['Name']) + ',</p>' +
          '<p>The coordinator removed your sign-up for <b>' + esc_(r['Slot']) + '</b>.</p>' +
          (extra ? '<p>' + esc_(extra).replace(/\n/g, '<br>') + '</p>' : '') +
          '<p>If you think this was a mistake, just reply to this email.' +
          (s['Public Page URL'] ? ' You can sign up again anytime on the <a href="' + esc_(s['Public Page URL']) + '">sign-up page</a>.' : '') +
          '</p>', s)
      }));
      emailed = true;
    } catch (err) { console.error('Removal email failed: ' + err); }
  }
  appendRecord_(TAB.LOG, {
    'Sent': new Date(), 'Type': 'Removed', 'Audience': asText_(r['Name'] + ' (' + qtyOf_(r) + ') · ' + r['Slot']),
    'Channels': emailed ? 'Email' : '', 'Subject': '', 'Message': asText_(String(note || '')),
    'Emails Sent': emailed ? 1 : 0, 'Texts Sent': 0, 'Problems': ''
  });
  return { ok: true, emailed: emailed };
}

/* =========================================================================
 * MESSAGES  (uses sendBroadcast / previewBroadcast in Admin.gs)
 * ========================================================================= */

function adminPreviewMessage(aud) { return previewBroadcast(aud); }
function adminSendMessage(p) { return sendBroadcast(p); }

/* =========================================================================
 * SEASONS
 * ========================================================================= */

/** Pre-fills the new-season form from Settings. */
function adminSeasonDefaults() {
  requireAdmin_();
  const d = getDateDefaults();
  const s = getSettings_();
  const now = new Date();
  const year = now.getMonth() >= 6 ? now.getFullYear() + 1 : now.getFullYear();
  d.seasonName = 'Spring ' + year;
  d.pageTitle = 'MTLL Challenger Athlete Buddies ' + year;
  d.currentSeason = String(s['Season Name'] || s['Page Title'] || '');
  d.hasSlots = loadSlots_().length > 0;
  return d;
}

/**
 * End of season: copies every date, slot and sign-up (with contact info) to a
 * new "Archive <season>" tab, then empties Slots and Signups, closes sign-ups
 * and turns reminders off. The Broadcast Log is kept as-is.
 */
function adminArchiveSeason(confirmText) {
  requireAdmin_();
  if (String(confirmText || '').trim().toUpperCase() !== 'ARCHIVE') throw new Error('Type ARCHIVE to confirm.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('The sign-up sheet is busy. Please try again in a moment.');
  try {
    const s = getSettings_();
    const ss = ss_();
    const slots = loadSlots_();
    const signups = readTable_(TAB.SIGNUPS).filter(r => r['Slot ID']);
    if (!slots.length && !signups.length) throw new Error('There is nothing to archive. Slots and Signups are already empty.');

    const head = ['Date', 'Day', 'Start', 'End', 'Location', 'Role', 'Spots', 'Slot Status',
      'Name', 'Volunteers', 'Comment', 'Email', 'Cell', 'Texts OK', 'Sign-up Status', 'Submitted'];
    const rows = [];
    const bySlot = {};
    signups.forEach(r => { (bySlot[String(r['Slot ID'])] = bySlot[String(r['Slot ID'])] || []).push(r); });
    const person = r => [String(r['Name'] || ''), qtyOf_(r), String(r['Comment'] || ''), String(r['Email'] || ''),
      String(r['Cell'] || ''), String(r['Texts OK'] || ''), String(r['Status'] || ''), r['Submitted'] || ''];
    slots.forEach(sl => {
      const base = [sl.date, sl.weekday, sl.start, sl.end, sl.location, sl.role, sl.capacity, sl.status];
      const list = bySlot[sl.id] || [];
      if (!list.length) rows.push(base.concat(['(no sign-ups)', '', '', '', '', '', '', '']));
      list.forEach(r => rows.push(base.concat(person(r))));
      delete bySlot[sl.id];
    });
    // Sign-ups whose slot row was deleted by hand: keep them, using the slot label they saved.
    Object.keys(bySlot).forEach(id => bySlot[id].forEach(r =>
      rows.push(['', '', '', '', String(r['Slot'] || ''), '', '', 'Removed'].concat(person(r)))));

    const name = uniqueTabName_(ss, 'Archive ' + (String(s['Season Name'] || s['Page Title'] || '').trim() ||
      Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd')));
    const ar = ss.insertSheet(name, ss.getSheets().length);
    ar.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground('#5f6272').setFontColor('#ffffff');
    ar.setFrozenRows(1);
    if (rows.length) {
      ar.getRange(2, 1, rows.length, head.length).setValues(rows);
      ar.getRange(2, 1, rows.length, 1).setNumberFormat('mm/dd/yyyy');
      ar.getRange(2, 16, rows.length, 1).setNumberFormat('mm/dd/yyyy h:mm am/pm');
      ar.getRange(2, 13, rows.length, 1).setNumberFormat('@');
    }
    ar.autoResizeColumns(1, head.length);

    clearBody_(sheet_(TAB.SLOTS));
    clearBody_(sheet_(TAB.SIGNUPS));
    setSetting_('Sign-Ups Open', 'No');
    removeReminderTriggers_();
    SpreadsheetApp.flush();

    appendRecord_(TAB.LOG, {
      'Sent': new Date(), 'Type': 'Archived', 'Audience': asText_(name), 'Channels': '',
      'Subject': '', 'Message': asText_(slots.length + ' slots, ' + signups.length + ' sign-ups'),
      'Emails Sent': 0, 'Texts Sent': 0, 'Problems': ''
    });
    return { ok: true, tab: name, slots: slots.length, signups: signups.length };
  } finally {
    lock.releaseLock();
  }
}

/**
 * p = {mode:'new'|'add', seasonName, pageTitle, location, address, role, capacity,
 *      slots:[{start,end}], dates:['2027-03-07', ...], openNow:bool, reminders:bool}
 * 'new' needs an empty Slots tab (archive first) and saves these choices as the
 * new defaults. 'add' just adds more dates to the current season.
 */
function adminCreateSeason(p) {
  requireAdmin_();
  p = p || {};
  const mode = p.mode === 'add' ? 'add' : 'new';
  if (mode === 'new' && loadSlots_().length) {
    throw new Error('The current season still has dates. Archive it first, or choose "Add dates to the current season".');
  }
  const dates = (p.dates || []).map(x => {
    const m = String(x).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? parseInt(m[2], 10) + '/' + parseInt(m[3], 10) + '/' + m[1] : String(x);
  });
  if (!dates.length) throw new Error('Pick at least one game date.');
  const today = dayKey_(new Date());
  if ((p.dates || []).some(x => String(x) < today)) throw new Error('One or more dates have already passed.');

  if (mode === 'new') {
    const season = cleanText_(p.seasonName, 60);
    if (!season) throw new Error('Please give the season a name (for example, Spring 2027).');
    setSetting_('Season Name', season);
    if (cleanText_(p.pageTitle, 120)) setSetting_('Page Title', cleanText_(p.pageTitle, 120));
  }

  const res = addGameDates({
    dates: dates.join(', '), location: p.location, address: p.address,
    role: p.role, capacity: p.capacity, slots: p.slots
  });

  if (mode === 'new') {
    // Remember this season's choices so next year's form starts from them.
    setSetting_('Default Location', cleanText_(p.location, 80));
    setSetting_('Default Address', cleanText_(p.address, 120));
    setSetting_('Default Role', cleanText_(p.role, 40) || 'Buddy');
    setSetting_('Default Capacity', String(parseInt(p.capacity, 10)));
    const sl = (p.slots || []).filter(x => x && x.start && x.end);
    [0, 1].forEach(i => {
      setSetting_('Slot ' + (i + 1) + ' Start', sl[i] ? timeText_(sl[i].start) : '');
      setSetting_('Slot ' + (i + 1) + ' End', sl[i] ? timeText_(sl[i].end) : '');
    });
    setSetting_('Sign-Ups Open', p.openNow ? 'Yes' : 'No');
    if (p.reminders) startReminders_(); else removeReminderTriggers_();
  }
  return { ok: true, added: res.added, dates: res.dates, mode: mode };
}

/* =========================================================================
 * HELPERS
 * ========================================================================= */

/** Set a value on the Settings tab, adding the row if it's missing. */
function setSetting_(key, value) {
  const sh = sheet_(TAB.SETTINGS);
  const last = sh.getLastRow();
  const keys = last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map(r => String(r[0]).trim()) : [];
  const i = keys.indexOf(key);
  if (i >= 0) sh.getRange(i + 2, 2).setValue(value);
  else sh.getRange(last + 1, 1, 1, 2).setValues([[key, value]]);
}

function remindersOn_() {
  return ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'runDailyReminders');
}

/** Empty every row under the header, keeping columns, formats and dropdowns. */
function clearBody_(sh) {
  const last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, Math.max(1, sh.getLastColumn())).clearContent();
}

function uniqueTabName_(ss, base) {
  base = base.replace(/[\[\]\*\?\/\\:]/g, '-').slice(0, 90);
  let name = base, n = 2;
  while (ss.getSheetByName(name)) name = base + ' (' + (n++) + ')';
  return name;
}
