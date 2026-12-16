/**
 * Google Apps Script that receives the wedding forms and writes them to a Google Sheet.
 * Setup steps are in weddings/README.md.
 *
 * Feedback form: sheet "תשובות" (one row per couple) and "סיכום" (averages and counts).
 * Landing page: sheet "פניות" (leave details / meeting) and "שאלון מתחתנים".
 * A new "פניות" row also sends an email to NOTIFY_EMAIL (or to the sheet owner if it is empty).
 * A feedback with an email address gets an automatic thank-you email (THANK_YOU_* below).
 */

// Thank-you email sent to couples who leave their email in the feedback form
var THANK_YOU_SUBJECT = "תודה רבה על המשוב!";
var THANK_YOU_LINES = [
  "תודה רבה שמילאתם את המשוב, אנחנו מעריכים את זה מאוד!",
  "הפידבק שלכם יעזור לנו מאוד להשתפר בעתיד ולתת את השירות הטוב ביותר לזוגות הבאים :)",
  "",
  "אוהבים",
  "נועה ויואב",
];
var THANK_YOU_FROM_NAME = "Katnoa & Megged";

// Where new meeting requests are emailed
var NOTIFY_EMAIL = "";

var COLUMNS = [
  ["submitted_at", "נשלח ב"],
  ["couple", "שמות"],
  ["wedding_date", "תאריך החתונה"],
  ["communication", "1. תקשורת לפני החתונה (1-5)"],
  ["communication_details", "1. פירוט"],
  ["taste", "2. התאמה לטעם האישי (1-5)"],
  ["taste_details", "2. פירוט"],
  ["crowd", "3. קריאת הקהל (1-5)"],
  ["crowd_details", "3. פירוט"],
  ["flow", "4. זרימה מוזיקלית (1-5)"],
  ["flow_details", "4. פירוט"],
  ["professional", "5. מקצועיות ביום החתונה (1-5)"],
  ["professional_details", "5. פירוט"],
  ["loved", "6. מה הכי אהבתם"],
  ["different", "7. מה הייתם רוצים אחרת"],
  ["missing", "8. מה חסר"],
  ["recommend", "9. המלצה"],
  ["recommend_details", "9. פירוט"],
  ["more", "10. המלצה לפרסום"],
  ["share", "אישור שיתוף"],
  ["email", "אימייל"],
];

var CONTACT_COLUMNS = [
  ["submitted_at", "נשלח ב"],
  ["names", "שמות"],
  ["phone", "טלפון"],
  ["email", "אימייל"],
  ["wedding_date", "תאריך החתונה"],
  ["venue", "מקום האירוע"],
  ["guests", "מספר אורחים"],
  ["message", "הודעה"],
];

var QUESTIONNAIRE_COLUMNS = [
  ["submitted_at", "נשלח ב"],
  ["names", "שמות"],
  ["wedding_date", "תאריך החתונה"],
  ["phone", "טלפון"],
  ["venue", "מקום האירוע"],
  ["styles", "1. סגנונות"],
  ["styles_details", "1. פירוט"],
  ["artists", "2. אמנים ושירים שמייצגים"],
  ["avoid", "3. לא לנגן"],
  ["reception", "4. קבלת פנים"],
  ["reception_details", "4. פירוט"],
  ["chuppah", "5. חופה"],
  ["moments", "6. רגעים מיוחדים"],
  ["must_play", "7. חייבים להתנגן"],
  ["crowd", "8. קהל"],
  ["crowd_details", "8. פירוט"],
  ["playlist", "9. פלייליסט"],
  ["more", "10. עוד"],
];

var RATINGS = ["communication", "taste", "crowd", "flow", "professional"];
var RECOMMEND = ["בהחלט היינו ממליצים", "כנראה שהיינו ממליצים", "לא בטוחים", "כנראה שלא"];
var SHARE = ["כן, עם השמות שלנו", "כן, בעילום שם", "מעדיפים שלא"];

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var p = e.parameter || {};
    if (p.form === "contact") {
      appendTo_(tableSheet_("פניות", CONTACT_COLUMNS), CONTACT_COLUMNS, p);
      notify_(p);
      return ContentService.createTextOutput("ok");
    }
    if (p.form === "questionnaire") {
      appendTo_(tableSheet_("שאלון מתחתנים", QUESTIONNAIRE_COLUMNS), QUESTIONNAIRE_COLUMNS, p);
      return ContentService.createTextOutput("ok");
    }
    var sheet = responsesSheet_();
    sheet.appendRow(COLUMNS.map(function (c) {
      var v = p[c[0]] || "";
      if (c[0] === "submitted_at" && v) return new Date(v);
      if (RATINGS.indexOf(c[0]) !== -1 && v) return Number(v);
      return v;
    }));
    thankYou_(p.email);
    return ContentService.createTextOutput("ok");
  } finally {
    lock.releaseLock();
  }
}

// Run once from the editor to create the sheets and approve permissions.
function setup() {
  responsesSheet_();
  summarySheet_();
  tableSheet_("פניות", CONTACT_COLUMNS);
  tableSheet_("שאלון מתחתנים", QUESTIONNAIRE_COLUMNS);
  MailApp.getRemainingDailyQuota();
}

function appendTo_(sheet, columns, p) {
  sheet.appendRow(columns.map(function (c) {
    var v = p[c[0]] || "";
    if (c[0] === "submitted_at" && v) return new Date(v);
    if (c[0] === "phone" && v) return "'" + v;
    return v;
  }));
}

function tableSheet_(name, columns) {
  var ss = SpreadsheetApp.getActive();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.setRightToLeft(true);
    sheet.appendRow(columns.map(function (c) { return c[1]; }));
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, columns.length).setFontWeight("bold").setBackground("#eef0e6");
    sheet.setColumnWidths(1, columns.length, 170);
  }
  return sheet;
}

// Email about a new meeting request, with the couple's details and quick links to call or message them
function notify_(p) {
  try {
    var esc = function (v) { return String(v || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); };
    var phone = String(p.phone || "").replace(/[^\d+]/g, "");
    var intl = phone.replace(/^\+/, "").replace(/^0/, "972");
    var rows = CONTACT_COLUMNS.slice(1).map(function (c) {
      return "<tr><td style=\"padding:6px 0 6px 18px;color:#6b6c5e;white-space:nowrap;vertical-align:top\">" + c[1] +
        "</td><td style=\"padding:6px 0\">" + (esc(p[c[0]]) || "-") + "</td></tr>";
    }).join("");
    var html = "<div dir=\"rtl\" style=\"font-family:Arial,sans-serif;font-size:15px;color:#2f3127\">" +
      "<p style=\"font-size:18px;margin:0 0 14px\">פנייה חדשה מדף החתונות</p>" +
      "<table style=\"border-collapse:collapse\">" + rows + "</table>" +
      (phone ? "<p style=\"margin:18px 0 0\"><a href=\"tel:" + phone + "\">התקשרות</a> · <a href=\"https://wa.me/" + intl + "\">וואטסאפ</a></p>" : "") +
      "<p style=\"margin:18px 0 0;font-size:13px\"><a href=\"" + SpreadsheetApp.getActive().getUrl() + "\">לגיליון</a></p></div>";
    var text = CONTACT_COLUMNS.slice(1).map(function (c) { return c[1] + ": " + (p[c[0]] || "-"); }).join("\n");
    var options = { htmlBody: html, name: "Megged & Katnoa Weddings" };
    if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email || "")) options.replyTo = p.email;
    MailApp.sendEmail(NOTIFY_EMAIL || Session.getEffectiveUser().getEmail(),
      "פנייה חדשה: " + (p.names || "זוג חדש") + (p.wedding_date ? " · " + p.wedding_date : ""), text, options);
  } catch (err) {}
}

// Thank-you email to the couple. At most one per address every 6 hours, so the form can't be used to spam someone.
function thankYou_(email) {
  try {
    email = String(email || "").trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return;
    var cache = CacheService.getScriptCache();
    var key = "thanks:" + email.toLowerCase();
    if (cache.get(key)) return;
    cache.put(key, "1", 21600);
    var html = "<div dir=\"rtl\" style=\"font-family:Arial,sans-serif;font-size:16px;line-height:1.7;color:#3b2f25\">" +
      THANK_YOU_LINES.map(function (l) { return l ? "<div>" + l + "</div>" : "<div>&nbsp;</div>"; }).join("") + "</div>";
    var options = { htmlBody: html, name: THANK_YOU_FROM_NAME };
    if (NOTIFY_EMAIL) options.replyTo = NOTIFY_EMAIL;
    MailApp.sendEmail(email, THANK_YOU_SUBJECT, THANK_YOU_LINES.join("\n"), options);
  } catch (err) {}
}

function responsesSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sheet = ss.getSheetByName("תשובות");
  if (!sheet) {
    sheet = ss.insertSheet("תשובות", 0);
    sheet.setRightToLeft(true);
    sheet.appendRow(COLUMNS.map(function (c) { return c[1]; }));
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, COLUMNS.length).setFontWeight("bold").setBackground("#eef0e6");
    sheet.setColumnWidths(1, COLUMNS.length, 170);
  } else if (sheet.getLastColumn() < COLUMNS.length) {
    // A column was added to COLUMNS: add its heading to the existing sheet
    var from = sheet.getLastColumn() + 1;
    var heads = COLUMNS.slice(from - 1).map(function (c) { return c[1]; });
    sheet.getRange(1, from, 1, heads.length).setValues([heads]).setFontWeight("bold").setBackground("#eef0e6");
    sheet.setColumnWidths(from, heads.length, 170);
  }
  return sheet;
}

function summarySheet_() {
  var ss = SpreadsheetApp.getActive();
  var sheet = ss.getSheetByName("סיכום") || ss.insertSheet("סיכום");
  sheet.clear();
  sheet.setRightToLeft(true);
  var R = "'תשובות'!";
  var colOf = function (key) {
    for (var i = 0; i < COLUMNS.length; i++) if (COLUMNS[i][0] === key) return columnLetter_(i + 1);
  };
  var rows = [["", "ממוצע", "מספר תשובות", "1", "2", "3", "4", "5"]];
  RATINGS.forEach(function (key) {
    var col = R + colOf(key) + "2:" + colOf(key);
    var label = COLUMNS.filter(function (c) { return c[0] === key; })[0][1];
    var row = [label, "=IFERROR(ROUND(AVERAGE(" + col + "),2),\"\")", "=COUNT(" + col + ")"];
    for (var s = 1; s <= 5; s++) row.push("=COUNTIF(" + col + "," + s + ")");
    rows.push(row);
  });
  rows.push(["", "", "", "", "", "", "", ""]);
  rows.push(["המלצה", "מספר", "אחוז", "", "", "", "", ""]);
  var rec = R + colOf("recommend") + "2:" + colOf("recommend");
  RECOMMEND.forEach(function (o) {
    rows.push([o, "=COUNTIF(" + rec + ",\"" + o + "\")", "=IFERROR(COUNTIF(" + rec + ",\"" + o + "\")/COUNTA(" + rec + "),\"\")", "", "", "", "", ""]);
  });
  rows.push(["", "", "", "", "", "", "", ""]);
  rows.push(["אישור שיתוף", "מספר", "", "", "", "", "", ""]);
  var sh = R + colOf("share") + "2:" + colOf("share");
  SHARE.forEach(function (o) {
    rows.push([o, "=COUNTIF(" + sh + ",\"" + o + "\")", "", "", "", "", "", ""]);
  });
  sheet.getRange(1, 1, rows.length, 8).setValues(rows);
  sheet.getRange(1, 1, 1, 8).setFontWeight("bold").setBackground("#eef0e6");
  sheet.getRange(8, 1, 1, 3).setFontWeight("bold").setBackground("#eef0e6");
  sheet.getRange(14, 1, 1, 3).setFontWeight("bold").setBackground("#eef0e6");
  sheet.getRange(9, 3, RECOMMEND.length, 1).setNumberFormat("0%");
  sheet.setColumnWidth(1, 260);
  return sheet;
}

function columnLetter_(n) {
  var s = "";
  while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
