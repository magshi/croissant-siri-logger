// Croissant Siri Logger v2 — Google Apps Script (V8)
// Same endpoint, API token, and shortcut request/response fields as v1.
// Readings and injections are records only; this script never recommends a dose.
// Configure SPREADSHEET_ID in Project Settings > Script properties.
function spreadsheetId() {
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id || !/^[\w-]+$/.test(id)) fail('Configure SPREADSHEET_ID in script properties.');
  return id;
}
function timezone() {
  return PropertiesService.getScriptProperties().getProperty('TIMEZONE') || 'America/Los_Angeles';
}
const HEADER = 6;
const FIRST = 7;
const CYCLES = { am: { bg: 2, dose: 3, time: 4 }, pm: { bg: 16, dose: 17, time: 18 } };

// Run once from the editor, then copy the token from Execution log.
function setup() {
  const props = PropertiesService.getScriptProperties();
  let token = props.getProperty('API_TOKEN');
  if (!token) {
    token = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('API_TOKEN', token);
  }
  console.log(token);
}

function doPost(e) {
  let lock;
  try {
    let p;
    try { p = JSON.parse(e.postData.contents); }
    catch (_) { return reply(false, 'Invalid request.'); }
    if (!p || typeof p !== 'object' || Array.isArray(p)) return reply(false, 'Invalid request.');
    const secret = PropertiesService.getScriptProperties().getProperty('API_TOKEN');
    if (!secret || p.token !== secret) return reply(false, 'Unauthorized request.');
    lock = LockService.getScriptLock();
    lock.waitLock(10000);
    const ss = SpreadsheetApp.openById(spreadsheetId());
    const now = new Date();
    const today = day(now);
    const action = p.action;
    if (action === 'last_insulin') return lastInsulin(ss, now);
    if (action === 'last_glucose') return lastGlucose(ss, now);
    if (action === 'mid_cycle') return midCycle(ss, now, p, secret);
    if (action === 'remarks') return appendRemark(findRow(ss, today), p.value, now);
    if (!['am_preshot','pm_preshot','am_insulin','pm_insulin','am_skip','pm_skip'].includes(action)) fail('Unknown action.');
    const row = findRow(ss, today);
    const cycle = action.startsWith('am_') ? 'am' : 'pm';
    const c = CYCLES[cycle];
    const label = cycle.toUpperCase();
    if (action === 'am_preshot' || action === 'pm_preshot') {
      return writeGlucose(row, c.bg, glucose(p.value), `${cycleName(cycle)} pre-shot`, now, 'preshot');
    }
    if (action === 'am_insulin' || action === 'pm_insulin' || action === 'am_skip' || action === 'pm_skip') {
      // Log ONLY after administration, or after deciding to skip.
      const skip = action.endsWith('_skip');
      const dose = skip ? 'SKIP' : positive(p.value, 'Insulin dose');
      const pair = row.sheet.getRange(row.number, c.dose, 1, 2);
      if (!pair.isBlank()) {
        const [oldDose, oldTime] = pair.getDisplayValues()[0];
        const same = skip ? /^skip$/i.test(oldDose.trim()) && !oldTime.trim() :
          oldDose.trim() !== '' && Number(oldDose) === dose &&
          !!shotTime(today,oldTime) && shotTime(today,oldTime)<=now && oldTime.trim().toUpperCase().endsWith(label);
        const existing = oldDose || oldTime ? describeInsulin(oldDose, oldTime) : 'occupied by a formula or hidden value';
        return reply(false, `${same ? 'Already recorded' : 'Not saved'}: today's ${cycleName(cycle).toLowerCase()} insulin entry is ${existing}. No new entry was made. Check the sheet before changing it.`, {already_recorded: same});
      }
      const clock = Utilities.formatDate(now, timezone(), 'h:mm a');
      if (!skip && !clock.endsWith(label)) fail(`It is ${clock}. The ${label} shortcut does not match the current half of the day. Log manually if this is an unusual schedule.`);
      if (skip) {
        pair.setValues([['SKIP', '']]);
      } else {
        const minutes = Number(Utilities.formatDate(now, timezone(), 'H')) * 60 + Number(Utilities.formatDate(now, timezone(), 'm'));
        row.sheet.getRange(row.number, c.time).setNumberFormat('h:mm AM/PM');
        pair.setValues([[dose, minutes / 1440]]);
      }
      SpreadsheetApp.flush();
      const saved = pair.getDisplayValues()[0];
      return reply(true, skip ? `${cycleName(cycle)} insulin marked as skipped today.` : `Recorded ${saved[0]} units for ${cycleName(cycle).toLowerCase()} insulin at ${saved[1]} today.`);
    }
    fail('Unknown action.');
  } catch (err) {
    if (!err.userSafe) console.error(err);
    return reply(false, err.userSafe ? err.message : 'Unable to complete the request. Check the spreadsheet before retrying.');
  } finally {
    if (lock && lock.hasLock()) lock.releaseLock();
  }
}

function day(d) { return Utilities.formatDate(d, timezone(), 'yyyy-MM-dd'); }
function previousDay(d) {
  const utc = new Date(d + 'T12:00:00Z');
  utc.setUTCDate(utc.getUTCDate() - 1);
  return utc.toISOString().slice(0, 10);
}
function cycleName(cycle) { return cycle === 'am' ? 'Morning' : 'Evening'; }
function dateLabel(date, now) {
  const today = day(now);
  if (date === today) return 'today';
  if (date === previousDay(today)) return 'yesterday';
  return 'on ' + Utilities.formatDate(new Date(date + 'T12:00:00Z'), timezone(),
    date.slice(0,4) === today.slice(0,4) ? 'MMMM d' : 'MMMM d, yyyy');
}
function describeInsulin(dose, clock) {
  if (/^skip$/i.test(String(dose).trim()) || (String(dose).trim() && Number(dose) === 0)) {
    return clock ? `skipped, with a time of ${clock} also entered` : 'marked as skipped';
  }
  return `${dose ? dose + ' units' : 'missing a dose'}${clock ? ' at ' + clock : ', with no time recorded'}`;
}
function ageWarning(time, now) {
  const hours = (now - time) / 3600000;
  if (hours < 24) return '';
  const days = Math.floor(hours / 24);
  return ` This record is ${days} ${days === 1 ? 'day' : 'days'} old. The log may be out of date.`;
}
function fail(message) { const e = new Error(message); e.userSafe = true; throw e; }
function reply(success, message, extra = {}) {
  return ContentService.createTextOutput(JSON.stringify({ success, message, ...extra }))
    .setMimeType(ContentService.MimeType.JSON);
}
function positive(v, label) {
  if ((typeof v !== 'number' && typeof v !== 'string') || String(v).trim() === '' || (typeof v === 'string' && !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(v.trim())) || !Number.isFinite(Number(v)) || Number(v) <= 0) fail(`Invalid ${label}.`);
  return Number(v);
}
function glucose(v) {
  const n = positive(v, 'glucose reading');
  if (!Number.isInteger(n)) fail('Glucose must be a whole number in milligrams per deciliter.');
  return n;
}
function yearSheet(ss, year, required = true) {
  const sheet = ss.getSheetByName(String(year));
  if (!sheet) {
    if (required) fail(`No tab named ${year}. Create the annual tab before logging.`);
    return null;
  }
  const h = sheet.getRange(HEADER, 1, 1, 31).getDisplayValues()[0].map(v => v.toLowerCase().replace(/\s/g, ''));
  const expected = ['date','amps','units','time', ...Array.from({length:11}, (_,i)=>'+'+(i+1)), 'pmps','units','time', ...Array.from({length:11}, (_,i)=>'+'+(i+1)), 'weight(lbs)','remarks'];
  if (expected.some((v,i)=>h[i] !== v)) fail(`The ${year} tab layout does not match the expected glucose log.`);
  return sheet;
}
function cellDay(raw, display, ss) {
  if (raw instanceof Date) return Utilities.formatDate(raw, ss.getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  const s = String(display).trim();
  if (!s) return '';
  for (const format of ['MMM d, yyyy', 'yyyy-MM-dd', 'M/d/yyyy']) {
    try {
      const parsed = Utilities.parseDate(s, timezone(), format);
      // Reject mismatched formats rather than relying on lenient parsing.
      if (format === 'MMM d, yyyy' && !/^[A-Za-z]{3} \d{1,2}, \d{4}$/.test(s)) continue;
      if (format === 'yyyy-MM-dd' && !/^\d{4}-\d{2}-\d{2}$/.test(s)) continue;
      if (format === 'M/d/yyyy' && !/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s)) continue;
      const normalized = format === 'M/d/yyyy' ? s.replace(/\b0(\d)(?=\/)/g, '$1') :
        format === 'MMM d, yyyy' ? s.replace(/ 0(\d),/, ' $1,') : s;
      if (Utilities.formatDate(parsed, timezone(), format) !== normalized) continue;
      return day(parsed);
    } catch (_) {}
  }
  return '';
}
function rowsForYear(ss, year, required = true, includeNotes = false) {
  const sheet = yearSheet(ss, year, required);
  if (!sheet || sheet.getLastRow() < FIRST) return [];
  const range = sheet.getRange(FIRST, 1, sheet.getLastRow() - FIRST + 1, 31);
  const raw = range.getValues(), shown = range.getDisplayValues();
  const notes = includeNotes ? range.getNotes() : null;
  const seen = new Set();
  return raw.map((r,i)=>({sheet, number:FIRST+i, date:cellDay(r[0],shown[i][0],ss), values:shown[i], notes:notes ? notes[i] : null}))
    .filter(r=>r.date).map(r=>{
      if (seen.has(r.date)) fail(`Duplicate date ${r.date} in the ${year} tab.`);
      seen.add(r.date); return r;
    });
}
function findRow(ss, date) {
  const row = rowsForYear(ss, date.slice(0,4)).find(r=>r.date===date);
  if (!row) fail(`No row for ${date}. Nothing saved.`);
  return row;
}
function history(ss, now, includeNotes = false) {
  const today = day(now), year = Number(today.slice(0,4));
  return [...rowsForYear(ss, year, false, includeNotes), ...rowsForYear(ss, year-1, false, includeNotes)]
    .filter(r=>r.date <= today).sort((a,b)=>b.date.localeCompare(a.date));
}
// Preserve existing notes. Metadata binds a timestamp to the date, column and
// value so an obviously changed or moved entry does not reuse the old timestamp.
function readingNote(row, col, value, measured, kind) {
  return `Siri Logger v2: ${JSON.stringify({date:row.date,col,value,at:measured.toISOString(),kind})}`;
}
function writeGlucose(row, col, value, label, measured, kind, detail = '') {
  const cell = row.sheet.getRange(row.number, col);
  if (!cell.isBlank()) {
    const old = cell.getDisplayValue();
    const same = old.trim() !== '' && Number(old) === value;
    return reply(false, `${same ? 'Already recorded' : 'Not saved'}: ${label} contains ${old || 'a formula'}. No new reading was saved.`, {already_recorded:same});
  }
  const humanNote = detail || `Siri logged: ${Utilities.formatDate(measured,timezone(),'yyyy-MM-dd h:mm a')} local time (logging time, not independently verified measurement time).`;
  const note = [cell.getNote(), humanNote, readingNote(row,col,value,measured,kind)].filter(Boolean).join('\n');
  cell.setValue(value);
  cell.setNote(note);
  SpreadsheetApp.flush();
  return reply(true, `${label} of ${cell.getDisplayValue()} saved${kind === 'mid_cycle' && row.date !== day(measured) ? ' to the previous day’s cycle' : ''}.`);
}
function noteTime(row, col, value, now, kind, shot, cycle) {
  const note = row.notes ? row.notes[col-1] : '';
  const records = String(note || '').split('\n').filter(x=>x.startsWith('Siri Logger v2: '));
  if (!records.length) return null;
  try {
    const m = JSON.parse(records[records.length-1].slice('Siri Logger v2: '.length));
    const at = new Date(m.at);
    if (m.date !== row.date || m.col !== col || m.value !== Number(value) || m.kind !== kind ||
        !Number.isFinite(at.getTime()) || at > now) return null;
    if (kind === 'preshot') {
      // Backfilled pre-shots may be logged much later than measured. Do not
      // rank them by log time if the recorded shot already happened or the
      // log time falls in the opposite half of the day.
      if (day(at) !== row.date || !Utilities.formatDate(at,timezone(),'a').endsWith(cycle.toUpperCase()) ||
          (shot && at.getTime() > shot.getTime()+59999)) return null;
    } else if (day(at) !== row.date && previousDay(day(at)) !== row.date) return null;
    return at;
  } catch (_) { return null; }
}
// Older v1 notes include a time but not the glucose value. Use those for
// estimated ordering only; the value may have been manually edited since.
function legacyMidTime(row, col, now) {
  const note = row.notes ? row.notes[col-1] : '';
  if (String(note || '').includes('Siri Logger v2: ')) return null;
  const matches = [...String(note || '').matchAll(/^Siri reading: (\d{4}-\d{2}-\d{2}) (\d{1,2}:\d{2} [AP]M) local time;/gm)];
  if (!matches.length) return null;
  const m = matches[matches.length-1];
  const at = shotTime(m[1],m[2]);
  if (!at || at > now || (m[1] !== row.date && previousDay(m[1]) !== row.date)) return null;
  return at;
}
function shotTime(date, text) {
  const m = String(text).trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i);
  if (!m || Number(m[1])<1 || Number(m[1])>12 || Number(m[2])>59 || Number(m[3]||0)>59) return null;
  try {
    const canonical = `${Number(m[1])}:${m[2]} ${m[4].toUpperCase()}`;
    const d = Utilities.parseDate(`${date} ${canonical}`, timezone(), 'yyyy-MM-dd h:mm a');
    // Reject nonexistent local times (e.g. spring-forward gap).
    return Utilities.formatDate(d,timezone(),'yyyy-MM-dd h:mm a') === `${date} ${canonical}` ? d : null;
  } catch (_) { return null; }
}
function events(rows, now) {
  const result = [];
  for (const row of rows) {
    for (const cycle of ['pm','am']) {
      const c = CYCLES[cycle];
      const dose = row.values[c.dose-1].trim();
      const clock = row.values[c.time-1].trim();
      if (!dose && !clock) continue;
      const skip = /^skip$/i.test(dose) || (dose !== '' && Number(dose)===0);
      const time = shotTime(row.date, clock);
      const valid = !skip && Number.isFinite(Number(dose)) && Number(dose)>0 && time && time<=now && clock.toUpperCase().endsWith(cycle.toUpperCase());
      result.push({row,cycle,dose,clock,skip,time,valid});
    }
  }
  return result;
}
function lastInsulin(ss, now) {
  const list = events(history(ss,now),now);
  const latest = list[0];
  if (!latest) return reply(false,'No insulin entries found in this year or last year.');
  const label = `${cycleName(latest.cycle).toLowerCase()} cycle ${dateLabel(latest.row.date,now)}`;
  if ((!latest.skip && !latest.valid) || (latest.skip && latest.clock)) return reply(false, `Latest insulin entry is incomplete or inconsistent: ${label}, ${describeInsulin(latest.dose,latest.clock)}. Check the sheet.`);
  if (!latest.skip) return reply(true, `Last recorded insulin was ${latest.dose} units at ${latest.clock} ${dateLabel(latest.row.date,now)}.${ageWarning(latest.time,now)}`);
  const earlier = list.find(x=>!x.skip || x.clock);
  const prior = earlier && earlier.valid ? ` Previous recorded shot: ${earlier.dose} units at ${earlier.clock} ${dateLabel(earlier.row.date,now)}.${ageWarning(earlier.time,now)}` : ' Previous shot could not be verified.';
  return reply(true, `Latest insulin entry: ${label} was skipped.${prior}`);
}
function lastGlucose(ss, now) {
  const items=[];
  for (const row of history(ss,now,true)) {
    for (const cycle of ['am','pm']) {
      const c=CYCLES[cycle], label=cycle.toUpperCase();
      const shot=shotTime(row.date,row.values[c.time-1]);
      const validShot=shot && row.values[c.time-1].toUpperCase().trim().endsWith(label) && shot<=now ? shot : null;
      const base=validShot || shotTime(row.date,cycle==='am'?'7:00 AM':'7:00 PM');
      if (!base) continue;
      for (let hour=0;hour<=11;hour++) {
        const col=hour===0?c.bg:c.time+hour;
        const value=row.values[col-1].trim();
        if (!value) continue;
        const at=noteTime(row,col,value,now,hour?'mid_cycle':'preshot',validShot,cycle);
        // Historical entries have no verified measurement timestamp. Retain
        // their original cycle order, but never report a guessed future time.
        const legacy=hour ? legacyMidTime(row,col,now) : null;
        const estimate=legacy ? legacy.getTime() : base.getTime()+hour*3600000;
        const order=at ? at.getTime() : Math.min(estimate,now.getTime());
        items.push({value,order,estimate,at,canEstimate:!!(legacy || validShot),label:hour?`${label} plus ${hour}`:`${cycleName(cycle)} pre-shot`,date:row.date,hour});
      }
    }
  }
  items.sort((a,b)=>b.order-a.order || b.estimate-a.estimate);
  const x=items[0];
  if (!x) return reply(false,'No glucose entries found.');
  return reply(true, glucoseMessage(x,now));
}
function glucoseMessage(x, now) {
  const time = x.at || (x.canEstimate && x.estimate <= now.getTime() ? new Date(x.estimate) : null);
  const prefix = `Last glucose reading was ${x.value} at ${x.label}`;
  if (!time) return `${prefix} ${dateLabel(x.date,now)}. Time unknown.`;
  const format = Utilities.formatDate(time,timezone(),'m') === '0' ? 'h a' : 'h:mm a';
  const clock = Utilities.formatDate(time,timezone(),format);
  return `${prefix}, ${x.at ? 'logged at' : 'around'} ${clock} ${dateLabel(day(time),now)}.${x.at ? ageWarning(x.at,now) : ''}`;
}
function midTarget(ss, now, measured) {
  const today=day(now), yesterday=previousDay(today);
  const rows=history(ss,now).filter(r=>r.date===today || r.date===yesterday);
  const list=events(rows,now);
  const shot=list[0];
  if (!shot || !shot.valid) fail('No recent complete, non-skipped insulin entry. Check the sheet; mid-cycle reading not saved.');
  const elapsedMs=measured.getTime()-shot.time.getTime();
  if (elapsedMs<0) fail('The reading was logged before the latest recorded shot. Start Mid Cycle again.');
  const minutes=Math.floor(elapsedMs/60000);
  const hour=Math.round(elapsedMs/3600000);
  if (hour<1 || hour>11) fail('Reading falls outside the plus 1 through plus 11 columns. Enter it manually.');
  return {row:shot.row,col:CYCLES[shot.cycle].time+hour,minutes,hour,cycle:shot.cycle,shot};
}
function signature(secret, payload) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(payload,secret));
}
function midCycle(ss, now, p, secret) {
  const value=glucose(p.value);
  const commit=p.stage==='commit';
  if (!commit && p.stage!=='preview') fail('Mid Cycle requires a preview and confirmation.');
  const measured=commit ? new Date(p.measured_at) : now;
  if (!Number.isFinite(measured.getTime()) || measured>now || now-measured>300000) fail('Mid-cycle confirmation expired. Start again.');
  const t=midTarget(ss,now,measured);
  const label=`${t.cycle.toUpperCase()} plus ${t.hour}`;
  const h=Math.floor(t.minutes/60), m=t.minutes%60;
  const elapsed=[h?`${h} ${h===1?'hour':'hours'}`:'',m?`${m} ${m===1?'minute':'minutes'}`:''].filter(Boolean).join(' and ') || 'less than a minute';
  const stamp=measured.toISOString();
  const payload=JSON.stringify([stamp,value,t.row.sheet.getSheetId(),t.row.number,t.col,t.shot.dose,t.shot.clock]);
  const sig=signature(secret,payload);
  if (commit && p.confirmation!==sig) fail('The reading or target changed. Start Mid Cycle again.');
  const cell=t.row.sheet.getRange(t.row.number,t.col);
  if (!cell.isBlank()) {
    const old=cell.getDisplayValue();
    const same=old.trim()!=='' && Number(old)===value;
    return reply(false, `${same?'Already recorded':'Not saved'}: ${label} ${dateLabel(t.row.date,now)} contains ${old || 'a formula'}. No new reading was saved.`, {already_recorded:same});
  }
  if (!commit) return reply(true, `The reading is ${value}, ${elapsed} after the ${cycleName(t.cycle).toLowerCase()} shot${t.row.date!==day(now)?' yesterday':''}. Save to ${label}?`, {measured_at:stamp,confirmation:sig});
  const note=`Siri reading: ${Utilities.formatDate(measured,timezone(),'yyyy-MM-dd h:mm a')} local time; ${elapsed} after recorded injection (${t.shot.clock}, ${t.row.date}). Rounded to +${t.hour}.`;
  return writeGlucose(t.row,t.col,value,label,measured,'mid_cycle',note);
}

// Remarks are ordinary cell text, not Google Sheets cell notes.
function remarkText(value) {
  if (typeof value !== 'string') fail('Please dictate a text remark.');
  const text = value.trim();
  if (!text || text.length > 2000) fail('Remark must contain 1 to 2000 characters.');
  return text;
}
function appendRemark(row, value, now) {
  const text = remarkText(value);
  const cell = row.sheet.getRange(row.number, 31);
  if (cell.getFormula()) fail('The remarks cell contains a formula. Add your remark manually.');
  const existing = String(cell.getValue());
  const line = Utilities.formatDate(now, timezone(), 'h:mm a') + ': ' + text;
  // The time prefix prevents dictated text from becoming a formula. Protect
  // existing literal text starting with '=' when rewriting the combined cell.
  const combined = existing ? existing + '\n' + line : line;
  if (combined.length > 50000) fail('The remarks cell is full. Add your remark manually.');
  cell.setValue(combined.startsWith('=') ? "'" + combined : combined);
  SpreadsheetApp.flush();
  if (String(cell.getValue()) !== combined) fail('Could not verify the saved remark. Check the spreadsheet before retrying.');
  return reply(true, 'Remark saved for today.');
}
