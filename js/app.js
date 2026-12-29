(function () {
  var ROOMS = ["Küche", "Bad", "Wohnzimmer", "Schlafzimmer", "Flur", "Überall"];
  var INTERVALS = [[1, "täglich"], [3, "alle 3 Tage"], [7, "wöchentlich"], [14, "alle 2 Wochen"], [30, "monatlich"], [90, "vierteljährlich"]];
  var GEAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.1 5.4 L10.5 2.7 L13.5 2.7 L13.9 5.4 L16.8 7.1 L19.3 6.1 L20.8 8.6 L18.7 10.3 L18.7 13.7 L20.8 15.4 L19.3 17.9 L16.8 16.9 L13.9 18.6 L13.5 21.3 L10.5 21.3 L10.1 18.6 L7.2 16.9 L4.7 17.9 L3.2 15.4 L5.3 13.7 L5.3 10.3 L3.2 8.6 L4.7 6.1 L7.2 7.1z"/><circle cx="12" cy="12" r="2.8"/></svg>';
  var CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

  function $(id) { return document.getElementById(id); }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  var db = null;
  var tasks = null;          // null = lädt noch
  var logs = [];             // Protokoll aller Erledigungen
  var dbMissing = false;
  var me = lsGet("pp-me");
  if (me !== "F" && me !== "C") me = null;
  var filter = lsGet("pp-filter");
  if (filter !== "F" && filter !== "C") filter = "alle";
  var open = {};
  var editing = {};
  var confirmDel = null;
  var togetherAsk = null;
  var newFollow = {};
  var pickF = { q: "", tm: 0, em: 0, l: [] }, cookQ = "", cookL = [], cookX = [], cookTm = 0, cookEm = 0, openDish = {}, openRec = {}, pickFOpen = false, labelDefs = [{ id: "_side", emoji: "🥣", name: "Beilage" }], confirmLabelDel = null, newLabel = { emoji: "", name: "" };
  var confirmExamples = false;
  var period = "30";
  var view = "plan";
  var toastTimer = null;
  var section = "home";   // beim Öffnen immer die Startseite
  var events = [], eventsLoaded = false;
  var calOpen = {};
  var calMode = ({ week: "week", list: "list" })[lsGet("pp-calmode")] || "month";
  var calAnchor = 0, calSel = 0;      // Tage seit 1970 (werden unten gesetzt)
  var evDraft = null, confirmEvDel = false;
  var budgets = null;        // null = lädt noch
  var spends = [];
  var curBudget = lsGet("pp-budget");
  var budgetAuto = false;
  var budgetForm = null;     // null | "new" | "edit"
  var confirmBudgetDel = false;
  var formBudget = null;     // für welches Budget das Datum im Formular gesetzt wurde
  var recipes = null;        // null = lädt noch
  var picked = {};           // gewählte Gerichte (id -> true)
  var pantry = { rows: [] };
  var draft = null;
  var cookMode = "list";
  var confirmRecDel = false;
  var confirmCookEx = false;
  var plan = {};             // Datum (JJJJ-MM-TT) -> { dishes: [{id, name}] }
  var planLoaded = false;
  var weekOffset = 0;
  var pickDay = null;
  var cookTab = "menu";
  var cookPeriod = "90";
  var mealIds = [];
  var mealCtx = { slots: [], all: [], allIds: [] };
  var pantryCtx = null;
  var stores = null;         // null = lädt noch
  var items = [];            // Einkaufsartikel aller Läden
  var curStore = lsGet("pp-store");
  var addingStore = false;
  var confirmStoreDel = false;

  function h(tag, attrs) {
    var e = document.createElement(tag);
    var a = attrs || {};
    Object.keys(a).forEach(function (k) {
      var v = a[k];
      if (v === false || v == null) return;
      if (k === "class") e.className = v;
      else if (k.indexOf("on") === 0) e.addEventListener(k.slice(2), v);
      else if (k === "style") e.style.cssText = v;   // CSSOM statt Attribut: erlaubt ohne 'unsafe-inline'
      else if (v === true) e.setAttribute(k, "");
      else e.setAttribute(k, v);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null || c === false) continue;
      e.append(c);
    }
    return e;
  }

  /* Datum */
  function pad(n) { return String(n).padStart(2, "0"); }
  function todayStr() { var d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function dn(s) { var p = s.split("-").map(Number); return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / 864e5); }
  function fmt(s) { var p = s.split("-"); return p[2] + "." + p[1] + "."; }
  function weekStart(n) { return n - ((n + 3) % 7); }   // Montag
  function dayLabel(n) { var d = new Date(n * 864e5); return pad(d.getUTCDate()) + "." + pad(d.getUTCMonth() + 1) + "."; }
  var DEMAND = 1e9;   // Sortierwert für Aufgaben ohne Rhythmus
  function intervalLabel(n) {
    if (n === 0) return "nach Bedarf";
    for (var i = 0; i < INTERVALS.length; i++) if (INTERVALS[i][0] === n) return INTERVALS[i][1];
    if (n % 30 === 0) return "alle " + (n / 30) + " Monate";
    if (n % 7 === 0) return "alle " + (n / 7) + " Wochen";
    return "alle " + n + " Tage";
  }
  /* Punkte: jede Aufgabe zählt 1 Punkt, wenn nichts anderes eingestellt ist */
  function pointsOf(x) { var n = Math.round(Number(x && x.points)); return n >= 1 ? Math.min(n, 10) : 1; }
  /* Tauschbörse: Bonus-Punkte, die eine Person für eine Aufgabe dazulegt */
  function giftOf(l) { var n = Math.round(Number(l && l.gift && l.gift.pts)); return n >= 1 ? Math.min(n, 10) : 0; }
  /* Verspätung: Ab dem 4. Tag nach Fälligkeit −1 Punkt pro Tag (höchstens −10) für die zugeteilte Person.
     Nicht bei „egal wer“, „nach Bedarf“, Folgeaufgaben oder wenn ein Bonus angeboten wurde. */
  function lateOf(t) {
    if (!t || t.pending === true || isDemand(t) || t.assignee === "egal" || !t.lastDone || offerOf(t)) return null;
    var days = Number(t.intervalDays) || 7;
    var o = dn(todayStr()) - (dn(t.lastDone) + days);
    var pen = Math.min(10, Math.max(0, o - 3));
    if (pen < 1) return null;
    return { who: info(t).who, pts: pen, days: o };
  }
  function lateOfLog(l) { var n = Math.round(Number(l && l.late && l.late.pts)); return n >= 1 ? Math.min(n, 10) : 0; }
  function ptsNet(l, who) {
    var p = 0;
    if (lateOfLog(l) && l.late.who === who) p -= lateOfLog(l);
    if (l.by === who) p += pointsOf(l) + giftOf(l);
    if (l.gift && l.gift.from === who && l.by !== who) p -= giftOf(l);
    return p;
  }
  function offerOf(t) {
    var o = t && t.offer;
    if (!o || !o.by || !o.date) return null;
    var n = Math.round(Number(o.pts));
    if (!(n >= 1) || dn(todayStr()) - dn(o.date) >= 7) return null;
    return { by: o.by === "C" ? "C" : "F", pts: Math.min(n, 10), date: o.date, at: o.at || 0, status: o.status === "accepted" ? "accepted" : "open" };
  }
  /* Spielraum: 10 % der selbst erarbeiteten Punkte der letzten 30 Tage, abzüglich Vergebenem */
  function giftRoom(who) {
    var t30 = dn(todayStr()) - 29, base = 0, bound = 0;
    (logs || []).forEach(function (l) {
      if (!l.date) return;
      if (l.by === who && dn(l.date) >= t30) base += pointsOf(l);
      if (l.gift && l.gift.from === who && l.gift.offerDate && dn(l.gift.offerDate) >= t30) bound += giftOf(l);
    });
    (tasks || []).forEach(function (t) { var o = offerOf(t); if (o && o.by === who) bound += o.pts; });
    var limit = Math.floor(base * 0.1);
    return { base: base, limit: limit, bound: bound, free: Math.max(0, Math.min(10, limit - bound)) };
  }
  function readPoints(el) {
    var n = Number(String(el.value).replace(",", "."));
    return isFinite(n) && n >= 1 && n <= 10 && Math.floor(n) === n ? n : null;
  }
  function isDemand(t) { return t.intervalDays === 0 || t.intervalDays === "0"; }
  /* Eigene Abstände: Zahl + Einheit -> Tage (oder null, wenn ungültig) */
  function customDays(n, unit) {
    n = Math.floor(Number(n));
    if (!isFinite(n) || n < 1) return null;
    var d = n * (unit === "m" ? 30 : unit === "w" ? 7 : 1);
    return d > 3650 ? null : d;
  }
  function readInterval(sel, nEl, unitEl) {
    if (sel.value === "demand") return 0;
    if (sel.value === "custom") return customDays(nEl.value, unitEl.value);
    return Number(sel.value);
  }
  function intervalOptions(sel, current) {
    var known = false;
    INTERVALS.forEach(function (i) { if (i[0] === current) known = true; });
    INTERVALS.forEach(function (i) { sel.append(h("option", { value: String(i[0]) }, i[1])); });
    sel.append(h("option", { value: "custom" }, "Eigener Abstand …"));
    sel.append(h("option", { value: "demand" }, "Nach Bedarf (kein Rhythmus)"));
    sel.value = current === 0 ? "demand" : known ? String(current) : "custom";
  }
  function agoText(last) {
    if (!last) return "Noch nie erledigt";
    var d = dn(todayStr()) - dn(last);
    return d <= 0 ? "Heute erledigt" : d === 1 ? "Zuletzt gestern" : "Zuletzt vor " + d + " Tagen";
  }
  function dueText(d) {
    if (d < -1) return "seit " + (-d) + " Tagen überfällig";
    if (d === -1) return "seit gestern überfällig";
    if (d === 0) return "heute fällig";
    if (d === 1) return "morgen";
    return "in " + d + " Tagen";
  }
  function info(t) {
    var today = dn(todayStr());
    var who = t.assignee === "egal" ? "egal"
      : t.assignee === "abwechselnd" ? (t.turn === "C" ? "C" : "F") : (t.assignee === "C" ? "C" : "F");
    if (t.pending === true) {
      var nat = isDemand(t) ? 0 : (t.lastDone ? dn(t.lastDone) + (Number(t.intervalDays) || 7) - today : 0);
      return { d: Math.min(0, nat), who: who, pending: true };
    }
    if (isDemand(t)) return { d: DEMAND, who: who, demand: true };
    var days = Number(t.intervalDays) || 7;
    var due = t.lastDone ? dn(t.lastDone) + days : today;
    return { d: due - today, who: who };
  }

  /* Hinweis unten */
  function toast(msg, actionLabel, action, long) {
    $("toasttext").textContent = msg;
    var b = $("toastbtn");
    if (actionLabel) {
      b.hidden = false;
      b.textContent = actionLabel;
      b.onclick = function () { hideToast(); action(); };
    } else { b.hidden = true; b.onclick = null; }
    $("toast").hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, long ? 15000 : actionLabel ? 7000 : 4500);
  }
  function hideToast() { $("toast").hidden = true; }
  function writeFail(e) {
    var code = e && e.code ? String(e.code) : "";
    if (code === "23514") toast("Das wurde von der Datenbank abgelehnt. Falls das im Kalender passiert: Das einmalige Datenbank-Update fehlt noch (Anleitung „Update Kalender“).", null, null, true);
    else if (code === "permission-denied") toast("Kein Zugriff zum Speichern. Melde dich ab und wieder an. Falls das bleibt, prüfe die Sicherheitsregeln (Anleitung).", null, null, true);
    else if (code === "unavailable") toast("Keine Verbindung. Versuch es gleich noch einmal.");
    else toast("Speichern hat nicht geklappt" + (code ? " (" + code + ")" : "") + ". Versuch es gleich noch einmal.");
  }
  var dbErr = "";
  function connText() {
    return "Keine Verbindung zum Speicher" + (dbErr ? " (" + dbErr + ")" : "") + ". Prüfe deine Internetverbindung und lade die Seite neu. Hilfe steht in der Anleitung unter „Wenn etwas nicht klappt“.";
  }
  var readFailShown = false;
  function readFail(e) {
    var code = e && e.code ? String(e.code) : "";
    dbMissing = true; dbErr = code;
    if (!readFailShown) {
      readFailShown = true;
      if (code === "permission-denied") toast("Kein Zugriff auf die Daten. Prüft das SQL-Setup und die E-Mail-Adressen in der Mitglieder-Liste (Anleitung).", null, null, true);
      else toast("Die Verbindung zum Speicher ist abgebrochen" + (code ? " (" + code + ")" : "") + ". Lade die Seite neu.", null, null, true);
    }
    render();
  }

  /* Kleine Glitzer-Animation beim Abhaken (aus, wenn das Handy „Animationen reduzieren“ eingestellt hat) */
  var burstFrom = null;
  var offerFor = null, offerPts = 1;
  function sparkleBurst(el, colors) {
    try { if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return; } catch (e) {}
    var r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, made = [];
    var ring = h("span", { class: "sparkring", "aria-hidden": "true" });
    ring.style.left = cx + "px"; ring.style.top = cy + "px";
    document.body.append(ring); made.push(ring);
    var n = colors.length > 2 ? 11 : 9;
    for (var i = 0; i < n; i++) {
      var ang = (i / n) * Math.PI * 2 + Math.random() * 0.5, dist = 28 + Math.random() * 26, size = 7 + Math.random() * 7;
      var sp = h("span", { class: "spark", "aria-hidden": "true" });
      sp.style.left = cx + "px"; sp.style.top = cy + "px";
      sp.style.width = size + "px"; sp.style.height = size + "px"; sp.style.margin = (-size / 2) + "px 0 0 " + (-size / 2) + "px";
      sp.style.setProperty("--dx", Math.round(Math.cos(ang) * dist) + "px");
      sp.style.setProperty("--dy", Math.round(Math.sin(ang) * dist - 6) + "px");
      sp.style.setProperty("--rot", Math.round(-90 + Math.random() * 180) + "deg");
      sp.style.setProperty("--sc", colors[i % colors.length]);
      sp.style.animationDelay = Math.round(Math.random() * 90) + "ms";
      document.body.append(sp); made.push(sp);
    }
    setTimeout(function () { made.forEach(function (x) { if (x.parentNode) x.parentNode.removeChild(x); }); }, 1000);
  }

  /* Neue Einträge gleiten ein (nur Einträge, die nach dem ersten Laden dazukommen) */
  var seenIds = {}, seenReady = {};
  function isNewId(kind, id) {
    var m = seenIds[kind] = seenIds[kind] || {};
    var fresh = !!seenReady[kind] && !m[id];
    m[id] = 1;
    if (!seenReady[kind]) seenReady[kind] = setTimeout(function () { seenReady[kind] = true; }, 1500);
    return fresh && seenReady[kind] === true;
  }
  /* Konfetti, wenn die letzte fällige Aufgabe des Tages erledigt wurde */
  function confetti() {
    if (reducedMotion()) return;
    var ov = h("div", { class: "bzfw", "aria-hidden": "true" }), cols = ["var(--f)", "var(--c)", "#e9b949", "var(--accent)", "#ffffff"];
    document.body.append(ov);
    var W = window.innerWidth;
    for (var i = 0; i < 44; i++) {
      var c = h("span", { class: "cfp" });
      c.style.left = (Math.random() * W).toFixed(0) + "px"; c.style.background = cols[i % cols.length];
      c.style.setProperty("--sx", ((Math.random() - 0.5) * 120).toFixed(0) + "px");
      c.style.setProperty("--rt", Math.round(360 + Math.random() * 540) + "deg");
      c.style.animationDelay = Math.round(Math.random() * 600) + "ms"; c.style.animationDuration = (1800 + Math.random() * 1200).toFixed(0) + "ms";
      ov.append(c);
    }
    setTimeout(function () { ov.remove(); }, 3800);
  }
  var prevOpenDue;
  function dueNow() { return (tasks || []).filter(function (t) { var i = info(t); return !i.demand && i.d <= 0; }).length; }
  function checkAllDone() {
    if (tasks === null) return;
    var n = dueNow(), ts = todayStr();
    if (prevOpenDue !== undefined && prevOpenDue > 0 && n === 0 && lsGet("pp-conf") !== ts && (section === "putz" || section === "home")) { lsSet("pp-conf", ts); confetti(); }
    prevOpenDue = n;
  }

  /* Wischen nach rechts = erledigt */
  function attachSwipe(li, t, check) {
    var sx = 0, sy = 0, dx = 0, active = false, horiz = false, LIM = 90;
    li.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (e.target.closest && e.target.closest("input,select,textarea,form")) return;
      sx = e.clientX; sy = e.clientY; dx = 0; active = true; horiz = false; li.classList.remove("swipeback");
    });
    li.addEventListener("pointermove", function (e) {
      if (!active) return;
      var mx = e.clientX - sx, my = e.clientY - sy;
      if (!horiz) {
        if (Math.abs(my) > 12 && Math.abs(my) > Math.abs(mx)) { active = false; return; }
        if (mx > 12 && mx > Math.abs(my) * 1.5) { horiz = true; try { li.setPointerCapture(e.pointerId); } catch (x) {} } else return;
      }
      dx = Math.max(0, Math.min(mx, 150));
      li.style.transform = "translateX(" + dx + "px)";
      li.classList.add("swiping"); li.classList.toggle("swipeok", dx >= LIM);
    });
    function end() {
      if (!active) return;
      active = false;
      if (!horiz) return;
      var go = dx >= LIM;
      var swallow = function (ev) { ev.stopPropagation(); ev.preventDefault(); };
      li.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(function () { li.removeEventListener("click", swallow, true); }, 400);
      li.classList.add("swipeback"); li.classList.remove("swiping", "swipeok"); li.style.transform = "";
      if (go) { lsSet("pp-swiped", "1"); burstFrom = check; markDone(t); burstFrom = null; }
    }
    li.addEventListener("pointerup", end); li.addEventListener("pointercancel", end);
  }

  /* Aktionen */
  function markDone(t, both, who) {
    togetherAsk = null;
    var by = who || me;
    if (!db) { toast("Keine Verbindung zum Speicher. Bitte lade die Seite neu und melde dich an."); return; }
    if (!by && !both) {
      toast("Wähle oben zuerst, ob du F oder C bist.");
      var seg = $("me");
      seg.classList.remove("nudge"); void seg.offsetWidth; seg.classList.add("nudge");
      seg.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    if (burstFrom) { sparkleBurst(burstFrom, both ? ["var(--f)", "var(--c)", "#e9b949"] : [by === "C" ? "var(--c)" : by === "F" ? "var(--f)" : "var(--accent)", "#e9b949", "var(--accent)"]); burstFrom = null; }
    var prev = {
      pending: t.pending === true,
      pendingBy: t.pendingBy || "",
      lastDone: t.lastDone || "",
      lastBy: t.lastBy || "",
      turn: t.turn || "",
      countF: t.countF || 0,
      countC: t.countC || 0
    };
    var next = both ? {
      pending: false, pendingBy: "",
      lastDone: todayStr(),
      lastBy: "F & C",
      countF: prev.countF + 1,
      countC: prev.countC + 1,
      turn: t.assignee === "abwechselnd" ? (t.turn === "C" ? "C" : "F") : ""
    } : {
      pending: false, pendingBy: "",
      lastDone: todayStr(),
      lastBy: by,
      countF: prev.countF + (by === "F" ? 1 : 0),
      countC: prev.countC + (by === "C" ? 1 : 0),
      turn: t.assignee === "abwechselnd" ? (by === "F" ? "C" : "F") : ""
    };
    var demand = isDemand(t);
    var offer = offerOf(t);
    var giftNow = !both && offer && by !== offer.by ? offer : null;
    if (t.offer) { next.offer = null; prev.offer = t.offer; }
    if (t.offerNo) { next.offerNo = null; prev.offerNo = t.offerNo; }
    var ref = db.doc("tasks/" + t.id);
    var whoList = both ? ["F", "C"] : [by];
    var lrefs = whoList.map(function () { return db.collection("log").doc(); });
    var late = lateOf(t);
    var entries = whoList.map(function (w, wi) {
      var en = { taskId: t.id, task: t.name, room: t.room || "Überall", by: w, date: todayStr(), at: Date.now(), points: pointsOf(t) };
      if (both) en.together = true;
      if (late && wi === 0) en.late = { who: late.who, pts: late.pts };
      if (giftNow) en.gift = { from: giftNow.by, pts: giftNow.pts, offerDate: giftNow.date };
      return en;
    });
    var fol = (Array.isArray(t.follow) ? t.follow : []).map(function (id) { return (tasks || []).filter(function (y) { return y.id === id; })[0]; }).filter(function (x) { return x && x.id !== t.id; });
    var folPrev = fol.map(function (x) { return { id: x.id, pending: x.pending === true, pendingBy: x.pendingBy || "" }; });
    var folWrites = fol.map(function (x) { return db.doc("tasks/" + x.id).update({ pending: true, pendingBy: t.name }); });
    Promise.all([ref.update(next)].concat(lrefs.map(function (lr, i) { return lr.set(entries[i]); }), folWrites)).then(function () {
      var days = Number(t.intervalDays) || 7;
      toast("„" + t.name + "“ erledigt" + (both ? " (zusammen, beide bekommen " + pointsOf(t) + (pointsOf(t) === 1 ? " Punkt" : " Punkte") + ")." : giftNow ? " " + giftNow.pts + (giftNow.pts === 1 ? " Bonus-Punkt" : " Bonus-Punkte") + " von " + giftNow.by + " gutgeschrieben." : ".")+ (late ? " " + late.who + " bekommt " + late.pts + (late.pts === 1 ? " Punkt" : " Punkte") + " Abzug (zu spät)." : "") + (fol.length ? " Jetzt fällig: " + fol.map(function (x) { return x.name; }).join(", ") + "." : "") + (demand ? "" : " Wieder dran " + (days === 1 ? "morgen" : "in " + days + " Tagen") + "."), "Rückgängig", function () {
        Promise.all([ref.update(prev)].concat(lrefs.map(function (lr) { return lr.delete(); }), folPrev.map(function (x) { return db.doc("tasks/" + x.id).update({ pending: x.pending, pendingBy: x.pendingBy }); }))).catch(writeFail);
      });
    }).catch(writeFail);
  }
  var confirmLogDel = null;
  /* Einen erledigten Eintrag nachträglich zurücknehmen (bei "zusammen" beide Einträge) */
  function removeLog(l) {
    confirmLogDel = null;
    if (!db) { toast("Keine Verbindung zum Speicher. Bitte lade die Seite neu und melde dich an."); return; }
    var gone = [l];
    if (l.together) {
      var sib = logs.filter(function (x) { return x.id !== l.id && x.together && x.taskId === l.taskId && x.date === l.date && x.by !== l.by && Math.abs((x.at || 0) - (l.at || 0)) < 120000; })[0];
      if (sib) gone.push(sib);
    }
    var goneIds = {}; gone.forEach(function (x) { goneIds[x.id] = true; });
    var saved = gone.map(function (x) { var d = Object.assign({}, x); delete d.id; return { id: x.id, data: d }; });
    var writes = gone.map(function (x) { return db.doc("log/" + x.id).delete(); });
    var t = l.taskId ? (tasks || []).filter(function (y) { return y.id === l.taskId; })[0] : null;
    var prev = null;
    if (t) {
      var rest = logs.filter(function (x) { return x.taskId === t.id && !goneIds[x.id]; })
        .sort(function (a, b) { return String(b.date).localeCompare(String(a.date)) || (b.at || 0) - (a.at || 0); });
      var last = rest[0] || null;
      var cF = t.countF || 0, cC = t.countC || 0;
      gone.forEach(function (x) { if (x.by === "C") cC = Math.max(0, cC - 1); else cF = Math.max(0, cF - 1); });
      var upd = { lastDone: last ? last.date : "", lastBy: last ? (last.together ? "F & C" : last.by) : "", countF: cF, countC: cC };
      if (t.assignee === "abwechselnd") upd.turn = last ? (last.together ? (t.turn || "F") : (last.by === "F" ? "C" : "F")) : (l.together ? (t.turn || "F") : (l.by === "C" ? "C" : "F"));
      prev = { lastDone: t.lastDone || "", lastBy: t.lastBy || "", countF: t.countF || 0, countC: t.countC || 0, turn: t.turn || "" };
      writes.push(db.doc("tasks/" + t.id).update(upd));
    }
    Promise.all(writes).then(function () {
      toast("Eintrag „" + (l.task || "Aufgabe") + "“ entfernt.", "Rückgängig", function () {
        var back = saved.map(function (s) { return db.doc("log/" + s.id).set(s.data); });
        if (t && prev) back.push(db.doc("tasks/" + t.id).update(prev));
        Promise.all(back).catch(writeFail);
      });
    }).catch(writeFail);
  }
  var ddOpen = {};
  /* Ausklappbare Auswahl (Dropdown) mit Häkchen für verknüpfte Aufgaben */
  function followChips(sel, exceptId) {
    var key = exceptId || "new";
    var others = (tasks || []).filter(function (x) { return x.id !== exceptId; }).slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name), "de"); });
    var count = function () { return Object.keys(sel).filter(function (k) { return sel[k] && others.some(function (o) { return o.id === k; }); }).length; };
    var label = h("span", { class: "ddcount" });
    var upd = function () { var n = count(); label.textContent = n === 0 ? "keine ausgewählt" : n === 1 ? "1 Aufgabe" : n + " Aufgaben"; };
    var dd = h("details", { class: "dd" }, h("summary", null, "Aufgaben auswählen · ", label));
    dd.open = !!ddOpen[key];
    dd.addEventListener("toggle", function () { ddOpen[key] = dd.open; });
    var box = h("div", { class: "ddlist" });
    others.forEach(function (x) {
      var cb = h("input", { type: "checkbox", checked: !!sel[x.id], onchange: function (e) { sel[x.id] = e.target.checked; upd(); } });
      box.append(h("label", { class: "chk" }, cb, " " + x.name));
    });
    dd.append(box);
    upd();
    return dd;
  }
  function renderNewFollow() {
    var box = $("newfollow");
    if (!box) return;
    box.replaceChildren();
    var many = (tasks || []).length > 0;
    box.append(many ? followChips(newFollow, null) : h("p", { class: "hint" }, "Noch keine andere Aufgabe da. Lege zuerst eine zweite an, dann kannst du sie hier verknüpfen."));
  }
  function deleteTask(t) {
    confirmDel = null;
    var saved = Object.assign({}, t); delete saved.id;
    db.doc("tasks/" + t.id).delete().then(function () {
      toast("„" + t.name + "“ gelöscht.", "Rückgängig", function () { db.doc("tasks/" + t.id).set(saved).catch(writeFail); });
    }).catch(writeFail);
  }
  function removeExamples() {
    var ex = (tasks || []).filter(function (t) { return t.example === true; });
    confirmExamples = false;
    var chain = Promise.resolve();
    ex.forEach(function (t) { chain = chain.then(function () { return db.doc("tasks/" + t.id).delete(); }); });
    chain.then(function () { toast("Beispielaufgaben entfernt."); }).catch(writeFail);
  }

  /* Darstellung: Plan */
  function row(t) {
    var inf = info(t);
    var status = inf.pending ? "today" : inf.demand ? "ok" : inf.d < 0 ? "late" : inf.d === 0 ? "today" : "ok";
    var isOpen = !!open[t.id];
    var metaParts = [t.room || "Überall", intervalLabel(Number(t.intervalDays))];
    if (t.assignee === "abwechselnd") metaParts.push("abwechselnd");
    if (t.assignee === "egal") metaParts.push("egal wer");
    if (pointsOf(t) > 1) metaParts.push(pointsOf(t) + " Punkte");
    var lt = lateOf(t);
    var fol = (Array.isArray(t.follow) ? t.follow : []).map(function (id) { var x = (tasks || []).filter(function (y) { return y.id === id; })[0]; return x ? x.name : ""; }).filter(Boolean);
    if (fol.length) metaParts.push("danach: " + fol.join(", "));
    var li = h("li", { class: "task" + (isNewId("task", t.id) ? " glidein" : "") });
    var offer = offerOf(t);
    var mine = !!me && (t.assignee === "egal" || inf.who === me);
    var blocked = !!(t.offerNo && t.offerNo.by === me && dn(todayStr()) - dn(t.offerNo.date) < 7);
    var canOffer = mine && !offer && !blocked;
    var check = h("button", { class: "check", type: "button", "aria-label": "Erledigt: " + t.name, onclick: function () {
      burstFrom = check; markDone(t); burstFrom = null;
    } });
    check.innerHTML = CHECK;
    var gearOn = !!editing[t.id] || confirmDel === t.id;
    var gear = h("button", { class: "tog gear" + (gearOn ? " on" : ""), type: "button", title: "Aufgabe bearbeiten oder löschen", "aria-label": "Bearbeiten oder löschen: " + t.name, "aria-expanded": gearOn ? "true" : "false", onclick: function () {
      if (gearOn) { editing[t.id] = false; confirmDel = null; } else { editing[t.id] = true; confirmDel = null; }
      render();
    } });
    gear.innerHTML = GEAR;
    var title = h("button", { class: "title", type: "button", "aria-expanded": isOpen ? "true" : "false", onclick: function () {
      if (open[t.id]) delete open[t.id]; else open[t.id] = true;
      confirmDel = null; render();
    } }, t.name);
    li.append(
      check,
      h("div", { class: "body" }, title, h("div", { class: "dueline" },
        h("span", { class: "chip " + inf.who, title: inf.who === "egal" ? "Zuständig: egal wer" : "Zuständig: " + inf.who, "aria-label": inf.who === "egal" ? "Zuständig: egal wer" : "Zuständig: " + inf.who }, inf.who === "egal" ? "F·C" : inf.who),
        h("span", { class: "due " + status }, inf.pending ? "fällig" + (t.pendingBy ? " nach „" + t.pendingBy + "“" : "") : inf.demand ? agoText(t.lastDone) : dueText(inf.d))),
        offer ? (offer.by !== me && offer.status !== "accepted"
          ? h("button", { class: "giftb", type: "button", title: "Brief öffnen", onclick: function () { showMail({ k: "offer", t: t, o: offer }); } }, "🎁 +" + offer.pts + " Bonus von " + offer.by + " · Brief öffnen")
          : h("div", { class: "giftb" }, "🎁 +" + offer.pts + (offer.by === me ? " von dir" : " Bonus von " + offer.by) + (offer.status === "accepted" ? " · angenommen" : " · wartet auf Antwort"))) : null,
        lt ? h("div", { class: "giftb lateb" }, "⏰ −" + lt.pts + (lt.pts === 1 ? " Punkt" : " Punkte") + " für " + lt.who + ", wenn es heute erledigt wird") : null),
      h("div", { class: "side" },
        canOffer ? h("button", { class: "tog gift", type: "button", title: "Bonus-Punkte anbieten", "aria-label": "Bonus-Punkte anbieten: " + t.name, onclick: function () { open[t.id] = true; offerFor = t.id; offerPts = 1; confirmDel = null; render(); } }, "🎁") : null,
        h("button", { class: "tog", type: "button", title: "Zusammen erledigt (beide bekommen die Punkte)", "aria-label": "Zusammen erledigt: " + t.name, onclick: function (ev) { burstFrom = ev.currentTarget; markDone(t, true); burstFrom = null; } }, "👥"),
        gear)
    );
    if (isOpen) {
      var last = t.lastDone ? "Zuletzt erledigt von " + (t.lastBy || "?") + " am " + fmt(t.lastDone) : "Noch nie erledigt";
      var actions = h("div", { class: "row" });
      if (offer && offer.by === me) actions.append(h("button", { class: "linkbtn", type: "button", onclick: function () { db.doc("tasks/" + t.id).update({ offer: null }).then(function () { toast("Angebot zurückgezogen."); }).catch(writeFail); } }, "Angebot zurückziehen"));
      if (blocked && mine && !offer) actions.append(h("span", { class: "hint" }, "Dein letztes Angebot hier wurde abgelehnt. Versuch es bei einer anderen Aufgabe."));
      li.append(h("div", { class: "more" }, h("div", { class: "meta" }, metaParts.join(" · ")), h("div", null, last), canOffer && offerFor === t.id ? offerForm(t) : null, actions.children.length ? actions : null));
    }
    attachSwipe(li, t, check);
    /* Zahnrad: Bearbeiten und Löschen direkt, ohne die Aufgabe vorher zu öffnen */
    if (gearOn) {
      var drow = h("div", { class: "row" });
      if (confirmDel === t.id) {
        drow.append(
          h("button", { class: "linkbtn danger", type: "button", onclick: function () { deleteTask(t); } }, "Ja, löschen"),
          h("button", { class: "linkbtn", type: "button", onclick: function () { confirmDel = null; render(); } }, "Abbrechen")
        );
      } else {
        drow.append(h("button", { class: "linkbtn", type: "button", onclick: function () { confirmDel = t.id; render(); } }, "Aufgabe löschen"));
      }
      li.append(h("div", { class: "gearpanel" }, editing[t.id] ? editForm(t) : null, drow));
    }
    return li;
  }



  /* Adventskalender */
  var advHave = {}, advEditHave = {}, advListed = false, advOpen = false, advCache = {}, advSel = 0, advBusy = false, advEditYear = 0, advWipe = false;
  /* Dateien pro Jahr und Tür: Jedes Foto bekommt einen eigenen Dateinamen (Tag-Zeit.jpg). So zeigt der Speicher nie ein altes, zwischengespeichertes Bild. */
  var advFiles = {}, advFrames = {};
  var ADV_FRAMES = [["holz", "Holz"], ["gold", "Gold"], ["silber", "Silber"], ["weiss", "Weiß"], ["tanne", "Tanne"], ["zucker", "Zuckerstange"]];
  function advNames(y, d) { return ((advFiles[String(y)] || {})[d]) || []; }
  function advFrameOf(y, d) { var f = advFrames[y + "/" + d]; return ADV_FRAMES.some(function (x) { return x[0] === f; }) ? f : "holz"; }
  function advYear() { return Number(todayStr().slice(0, 4)); }
  function advToday() { var t = todayStr(); return { y: Number(t.slice(0, 4)), m: Number(t.slice(5, 7)), d: Number(t.slice(8, 10)) }; }
  var ADV_N = 25;   // Türen (ab 2027: 25)
  function advActive() { var t = advToday(); return t.m === 12 && t.d <= 26 && lsGet("pp-adv-off") !== "1"; }
  function advEY() { return advEditYear || advYear(); }
  function advHaveE() { return advEY() === advYear() ? advHave : advEditHave; }
  function advDayNow() { return Math.min(ADV_N, advToday().d); }
  function advSeenGet() { try { var a = JSON.parse(lsGet("pp-adv-" + advYear()) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function advSeenAdd(day) { var a = advSeenGet(); if (a.indexOf(day) < 0) { a.push(day); lsSet("pp-adv-" + advYear(), JSON.stringify(a)); } }
  /* Kerzen: 4 Adventssonntage (der 4. ist der letzte Sonntag bis einschließlich 24.12.) */
  function advLit() {
    var dow = new Date(Date.UTC(advYear(), 11, 24)).getUTCDay(), a4 = 24 - dow, n = 0;
    [a4 - 21, a4 - 14, a4 - 7, a4].forEach(function (d) { if (d <= advToday().d) n++; });
    return advActive() ? n : 0;
  }
  function advRand(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  /* Kranz als SVG (Mitte cx,cy; Radius R) */
  function advWreath(size, cx, cy, R, n, lw, lh, opt) {
    opt = opt || {};
    var svg = svgEl("svg", { viewBox: (opt.vb || "0 0 " + size + " " + size), width: size, height: opt.h || size, "aria-hidden": "true" });
    var rnd = advRand(7), g = svgEl("g");
    var cols = ["#2f7d4f", "#256b42", "#3c8f5c", "#1f5a38"], i, a, r, x, y;
    for (i = 0; i < n; i++) {
      a = i / n * 2 * Math.PI + (rnd() - .5) * .06; r = R + (rnd() - .5) * 8;
      x = cx + r * Math.cos(a); y = cy + r * Math.sin(a);
      var deg = a * 180 / Math.PI + 90 + [-35, -20, 20, 35][Math.floor(rnd() * 4)];
      g.append(svgEl("ellipse", { cx: x.toFixed(1), cy: y.toFixed(1), rx: lw / 2, ry: lh / 2, fill: cols[Math.floor(rnd() * 4)], transform: "rotate(" + deg.toFixed(0) + " " + x.toFixed(1) + " " + y.toFixed(1) + ")" }));
    }
    if (opt.berries !== false) for (i = 0; i < Math.round(n / 6); i++) {
      a = rnd() * 2 * Math.PI; r = R + (rnd() - .5) * 10;
      g.append(svgEl("circle", { cx: (cx + r * Math.cos(a)).toFixed(1), cy: (cy + r * Math.sin(a)).toFixed(1), r: Math.max(1.6, lw / 9), fill: "#c8362d" }));
    }
    svg.append(g);
    if (opt.bow) {
      var k = opt.bow, b = svgEl("g", { transform: "translate(" + cx + " " + (cy - R) + ") scale(" + k + ")" });
      b.append(svgEl("path", { d: "M0 0 L-26 -14 Q-34 0 -26 14Z", fill: "#c8362d" }), svgEl("path", { d: "M0 0 L26 -14 Q34 0 26 14Z", fill: "#c8362d" }),
        svgEl("path", { d: "M-4 6 L-16 34 L-6 30 L0 38Z", fill: "#a6271f" }), svgEl("path", { d: "M4 6 L16 34 L6 30 L0 38Z", fill: "#a6271f" }), svgEl("circle", { r: 7, fill: "#a6271f" }));
      svg.append(b);
    }
    if (opt.candles) opt.candles.forEach(function (c) { svg.append(advCandle(c.x, c.y, c.lit, c.k || 1)); });
    return svg;
  }
  function advCandle(x, y, lit, k) {
    var g = svgEl("g", { transform: "translate(" + x.toFixed(1) + " " + y.toFixed(1) + ") scale(" + k + ")" });
    g.append(svgEl("rect", { x: -5, y: -28, width: 10, height: 28, rx: 2, fill: "#f6ecd2", stroke: "#c9a064", "stroke-width": "1" }),
      svgEl("rect", { x: -5, y: -20, width: 10, height: 4, fill: "#c8362d" }), svgEl("circle", { cx: 0, cy: 1, r: 4, fill: "#e9b949" }));
    if (lit) {
      var f = svgEl("g", { class: "flame" });
      f.append(svgEl("ellipse", { cx: 0, cy: -37, rx: 5, ry: 8, fill: "#ffb52e" }), svgEl("ellipse", { cx: 0, cy: -35, rx: 2.6, ry: 5, fill: "#fff1b0" }));
      g.append(svgEl("circle", { cx: 0, cy: -36, r: 14, fill: "#ffd24a", opacity: ".22" }), f);
    }
    return g;
  }
  function advImg(day) {
    var y = arguments[1] || advYear(), nm = advNames(y, day)[0];
    if (!nm) return Promise.reject(new Error("kein Bild"));
    var ck = y + "/" + nm;
    if (advCache[ck]) return Promise.resolve(advCache[ck]);
    return db.imgGet(y + "/" + nm).then(function (blob) {
      return new Promise(function (res, rej) { var fr = new FileReader(); fr.onload = function () { advCache[ck] = fr.result; res(fr.result); }; fr.onerror = rej; fr.readAsDataURL(blob); });
    });
  }
  function advList(y) {
    return db.imgList(String(y)).then(function (list) {
      var by = {}, have = {}, fl = {};
      list.forEach(function (f) {
        var m = /^(\d{1,2})(?:-([0-9a-z]+))?\.jpg$/.exec(f.name || "");
        if (m && +m[1] >= 1 && +m[1] <= ADV_N) (by[+m[1]] = by[+m[1]] || []).push({ name: f.name, ts: m[2] ? parseInt(m[2], 36) : 0 });
      });
      Object.keys(by).forEach(function (d) {
        by[d].sort(function (a, b) { return b.ts - a.ts; });
        fl[+d] = by[d].map(function (x) { return x.name; }); have[+d] = fl[+d][0];
      });
      advFiles[String(y)] = fl;
      return have;
    });
  }
  function advRefresh() {
    if (!db || !db.imgList) return Promise.resolve();
    return advList(advYear()).then(function (have) { advHave = have; advListed = true; advSync(); checkPost(); })
      .then(function () { if (advEY() !== advYear()) return advList(advEY()).then(function (h2) { advEditHave = h2; }); })
      .catch(function () { advListed = false; advSync(); });
  }
  function advSync() {
    var btn = $("advbtn"), act = advActive();
    btn.hidden = !act;
    if (act) {
      btn.textContent = "";
      var seen = advSeenGet(), dn0 = advDayNow();
      btn.classList.toggle("unseen", !!advHave[dn0] && seen.indexOf(dn0) < 0);
      btn.append(advWreath(44, 22, 22, 15, 24, 10, 5, { berries: false }), h("span", null, String(dn0)));
    }
  }
  function checkAdv() {
    if (advOpen || mailOpen || !advActive() || !advListed || document.getElementById("newsbox") || $("appview").hidden) return;
    var d = advToday().d;
    if (d > ADV_N || !advHave[d] || advSeenGet().indexOf(d) >= 0) return;
    advShow("day", d);
  }
  function checkPost() { checkAdv(); checkMail(); }
  /* Anzeige */
  function advClose() {
    var ov = document.getElementById("advov"); if (ov) ov.remove();
    document.removeEventListener("keydown", advKey);
    advOpen = false; advSync();
    setTimeout(checkPost, 300);
  }
  function advKey(e) { if (e.key === "Escape") advClose(); }
  function advShow(kind, day, yr) {
    var vy = yr || advYear(), HVs = vy === advYear() ? advHave : advEditHave;
    var old = document.getElementById("advov"); if (old) old.remove();
    advOpen = true;
    var ov = h("div", { class: "advov", id: "advov", role: "dialog", "aria-modal": "true", "aria-label": "Adventskalender" });
    var stage = h("div", { class: "advstage" });
    var sc = Math.min(1, (window.innerHeight - 70) / 700, (window.innerWidth - 20) / 340);
    stage.style.setProperty("--s", String(Math.max(0.5, sc)));
    var closeBtn = h("button", { class: "advx", type: "button", "aria-label": "Schließen", onclick: advClose }, "✕");
    var lit = advLit();
    stage.append(h("div", { class: "advrope" }));
    if (kind === "day") {
      var wrap = h("div", { class: "advwreath" });
      var cx = 110, cy = 110, R = 84, cs = [-148, -118, -62, -32].map(function (deg, i) {
        var a = deg * Math.PI / 180; return { x: cx + R * Math.cos(a), y: cy + R * Math.sin(a) + 2, lit: i < lit, k: .9 };
      });
      wrap.append(advWreath(220, cx, cy, R, 80, 30, 13, { vb: "0 -30 220 250", h: 250, bow: 1.1, candles: cs }));
      var hang = h("div", { class: "advhang" },
        h("span", { class: "advstr l" }), h("span", { class: "advstr r" }));
      var photo = h("div", { class: "advphoto" }, h("span", { class: "advwait" }, "…"));
      var frameEl = h("div", { class: "advframe f-" + advFrameOf(vy, day) }, photo, h("div", { class: "advdate" }, day + ". Dezember"));
      hang.append(frameEl);
      var more = h("button", { class: "advmore", type: "button", onclick: function () { advShow("all"); } }, "Alle Türen ansehen");
      stage.append(wrap, hang); ov.dataset.more = "1"; ov.moreBtn = more;
      if (vy === advYear()) advSeenAdd(day);
      if (!HVs[day]) photo.firstChild.textContent = "Für diese Tür gibt es noch kein Bild. 🎄";
      else advImg(day, vy).then(function (url) {
        var im = h("img", { src: url, alt: "Bild für den " + day + ". Dezember" });
        /* Rahmen passt sich dem Foto an: ganzes Bild, mittig, hoch oder quer */
        var fit = function () {
          var w = im.naturalWidth || 4, hh = im.naturalHeight || 3, k = Math.min(218 / w, 240 / hh), pw = Math.max(80, Math.round(w * k)), ph = Math.max(80, Math.round(hh * k));
          photo.style.width = pw + "px"; photo.style.height = ph + "px"; photo.style.padding = "0";
          frameEl.style.width = (pw + 34) + "px"; frameEl.style.left = Math.round((340 - (pw + 34)) / 2) + "px";
        };
        if (im.complete && im.naturalWidth) fit(); else im.addEventListener("load", fit);
        photo.textContent = ""; photo.append(im);
      }).catch(function () { photo.firstChild.textContent = "Das Bild konnte nicht geladen werden."; });
    } else {
      var wrap2 = h("div", { class: "advwreath big" });
      wrap2.append(advWreath(340, 170, 170, 134, 110, 34, 15, { bow: 1.25 }));
      var ring = h("div", { class: "advring" });
      var seen = advSeenGet(), today = advToday().d;
      for (var d = 1; d <= ADV_N; d++) (function (d) {
        var ang = (d - 1) / ADV_N * 2 * Math.PI - Math.PI / 2;
        var locked = d > today;
        var cls = "advtok " + (locked ? "lock" : d === today ? "today" : seen.indexOf(d) >= 0 ? "seen" : "fresh");
        var t = h("button", { class: cls, type: "button", "aria-label": locked ? d + ". Tür, noch verschlossen" : d + ". Tür öffnen", onclick: function () {
          if (locked) { toast("Diese Tür öffnet sich am " + d + ". Dezember."); t.classList.add("shake"); setTimeout(function () { t.classList.remove("shake"); }, 450); return; }
          advShow("day", d);
        } }, locked ? h("span", null, "🔒", h("b", null, String(d))) : String(d));
        t.style.left = (170 + 134 * Math.cos(ang) - 22).toFixed(0) + "px"; t.style.top = (170 + 134 * Math.sin(ang) - 22).toFixed(0) + "px";
        ring.append(t);
      })(d);
      var cand = svgEl("svg", { class: "advcand", viewBox: "0 0 160 70", width: 160, height: 70, "aria-hidden": "true" });
      for (var i = 0; i < 4; i++) cand.append(advCandle(20 + i * 40, 62, i < lit, 1));
      stage.append(wrap2, ring, h("div", { class: "advcandbox" }, cand));
      stage.append(h("div", { class: "advtitle" }, "Dein Adventskalender", h("small", null, "Gesehene Türen kannst du jederzeit nochmal öffnen. Die übrigen warten. 🔒")));
    }
    ov.append(stage, closeBtn);
    if (ov.moreBtn) ov.append(ov.moreBtn);
    document.body.append(ov);
    document.addEventListener("keydown", advKey);
    closeBtn.focus();
  }
  /* Einstellungen: Upload */
  function advResize(file) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onerror = function () { rej(new Error("Datei nicht lesbar")); };
      fr.onload = function () {
        var im = new Image();
        im.onerror = function () { rej(new Error("Das ist kein Bild, das ich öffnen kann")); };
        im.onload = function () {
          var w = im.naturalWidth, hh = im.naturalHeight, k = Math.min(1, 1000 / Math.max(w, hh));
          var c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(hh * k));
          c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
          c.toBlob(function (b) { if (b) res(b); else rej(new Error("Verkleinern hat nicht geklappt")); }, "image/jpeg", 0.82);
        };
        im.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }
  function advStat(t) { $("advstat").textContent = t || ""; }
  function advUp(day, file) {
    var y = advEY(), nm = day + "-" + Date.now().toString(36) + ".jpg", old = advNames(y, day).slice();
    return advResize(file).then(function (blob) { return db.imgPut(y + "/" + nm, blob); }).then(function () {
      var fl = advFiles[String(y)] = advFiles[String(y)] || {};
      fl[day] = [nm].concat(old); advHaveE()[day] = nm;
      if (old.length) db.imgDel(old.map(function (n) { return y + "/" + n; })).then(function () { fl[day] = [nm]; }).catch(function () {});
    });
  }
  function advUpErr(ex) {
    var m = String(ex && ex.message || ex);
    advStat(/bucket|not found|404/i.test(m) ? "Der Bilderspeicher ist noch nicht eingerichtet. Bitte zuerst das SQL-Update ausführen." : "Hochladen hat nicht geklappt: " + m);
  }
  function advRenderSet() {
    if (!advEditYear) advEditYear = advYear();
    $("advon").checked = lsGet("pp-adv-off") !== "1";
    advRefresh().then(advDrawGrid); advDrawGrid();
  }
  function advDrawGrid() {
    var g = $("advgrid"); g.textContent = "";
    var HV = advHaveE(), ey = advEY(), cy = advYear();
    $("advyear").textContent = String(ey);
    $("advyprev").disabled = ey <= cy - 1; $("advynext").disabled = ey >= cy + 1;
    $("advwipe").textContent = advWipe ? "Wirklich alle Fotos " + ey + " entfernen?" : "Alle Fotos dieses Jahres entfernen";
    for (var d = 1; d <= ADV_N; d++) (function (d) {
      g.append(h("button", { class: "advtile" + (HV[d] ? " has" : "") + (advSel === d ? " sel" : ""), type: "button", "aria-label": d + ". Tür" + (HV[d] ? ", Foto vorhanden" : ", noch kein Foto"), onclick: function () { advSel = advSel === d ? 0 : d; advDrawGrid(); } }, String(d), HV[d] ? h("i", null, "✓") : null));
    })(d);
    var pn = $("advpanel"); pn.hidden = !advSel; pn.textContent = "";
    if (!advSel) return;
    var day = advSel;
    pn.append(h("b", null, day + ". Dezember " + ey),
      h("div", { class: "row" },
        h("button", { class: "linkbtn", type: "button", onclick: function () { $("advfile").click(); } }, HV[day] ? "Foto ersetzen" : "Foto wählen"),
        HV[day] ? h("button", { class: "linkbtn", type: "button", onclick: function () { advShow("day", day, ey); } }, "Ansehen") : null,
        HV[day] ? h("button", { class: "linkbtn danger", type: "button", onclick: function () {
          db.imgDel(advNames(ey, day).map(function (n) { return ey + "/" + n; })).then(function () { HV[day] = false; (advFiles[String(ey)] || {})[day] = []; advDrawGrid(); advSync(); advStat("Foto entfernt."); }).catch(advUpErr);
        } }, "Entfernen") : null));
    if (HV[day]) {
      var cur = advFrameOf(ey, day), fr = h("div", { class: "advframes", role: "group", "aria-label": "Rahmen wählen" });
      ADV_FRAMES.forEach(function (f) {
        fr.append(h("button", { class: "bchip advfr f-" + f[0] + (cur === f[0] ? " sel" : ""), type: "button", "aria-pressed": String(cur === f[0]), onclick: function () { advSetFrame(ey, day, f[0]); } }, f[1]));
      });
      pn.append(h("p", { class: "slabel2" }, "Rahmen"), fr);
    }
  }
  function advSetFrame(y, day, f) {
    advFrames[y + "/" + day] = f;
    if (db) db.doc("plan/_advent").set({ frames: advFrames, at: Date.now() }).catch(writeFail);
    advDrawGrid();
  }
  function advWire() {
    $("advbtn").addEventListener("click", function () { advShow("all"); });
    $("advon").addEventListener("change", function () { lsSet("pp-adv-off", this.checked ? "0" : "1"); advSync(); if (this.checked) checkPost(); });
    $("advyprev").addEventListener("click", function () { advEditYear = advEY() - 1; advSel = 0; advWipe = false; advStat(""); advRefresh().then(advDrawGrid); advDrawGrid(); });
    $("advynext").addEventListener("click", function () { advEditYear = advEY() + 1; advSel = 0; advWipe = false; advStat(""); advRefresh().then(advDrawGrid); advDrawGrid(); });
    $("advwipe").addEventListener("click", function () {
      if (!db) return;
      if (!advWipe) { advWipe = true; advDrawGrid(); setTimeout(function () { if (advWipe) { advWipe = false; advDrawGrid(); } }, 6000); return; }
      advWipe = false; var y = advEY(), HV = advHaveE(), paths = [];
      for (var d = 1; d <= ADV_N; d++) advNames(y, d).forEach(function (n) { paths.push(y + "/" + n); });
      if (!paths.length) { advStat("Für " + y + " gibt es keine Fotos."); advDrawGrid(); return; }
      db.imgDel(paths).then(function () {
        advFiles[String(y)] = {}; for (var d2 = 1; d2 <= ADV_N; d2++) { HV[d2] = false; }
        advStat("Alle Fotos von " + y + " entfernt."); advDrawGrid(); advSync();
      }).catch(advUpErr);
    });
    $("advfile").addEventListener("change", function () {
      var f = this.files && this.files[0], day = advSel; this.value = "";
      if (!f || !day || !db) return;
      advStat("Lade hoch …");
      advUp(day, f).then(function () { advStat(day + ". Dezember: Foto gespeichert."); advDrawGrid(); advSync(); }).catch(advUpErr);
    });
    $("advbulk").addEventListener("click", function () { $("advmulti").click(); });
    $("advmulti").addEventListener("change", function () {
      var fs = Array.prototype.slice.call(this.files || [], 0, ADV_N); this.value = "";
      if (!fs.length || !db || advBusy) return;
      var free = []; for (var d = 1; d <= ADV_N; d++) if (!advHaveE()[d]) free.push(d);
      if (!free.length) { advStat("Alle Türen haben schon ein Foto. Tippe eine Tür an, um ein Foto zu ersetzen."); return; }
      fs = fs.slice(0, free.length); advBusy = true;
      var i = 0;
      (function next() {
        if (i >= fs.length) { advBusy = false; advStat(fs.length + (fs.length === 1 ? " Foto gespeichert." : " Fotos gespeichert.") + " Sie liegen der Reihe nach auf den freien Türen."); advDrawGrid(); advSync(); return; }
        advStat("Lade hoch: " + (i + 1) + " von " + fs.length + " …");
        advUp(free[i], fs[i]).then(function () { i++; next(); }).catch(function (ex) { advBusy = false; advUpErr(ex); advDrawGrid(); });
      })();
    });
  }

  /* Post: Angebote kommen als Brief, Antworten als Karte */
  var mailOpen = false;
  function snoozeKey(t, o) { return "pp-snz-" + t.id + "-" + o.at; }
  function mailNext() {
    var out = [];
    (tasks || []).forEach(function (t) {
      var o = offerOf(t);
      if (o && me && o.by !== me && o.status !== "accepted" && lsGet(snoozeKey(t, o)) !== todayStr()) out.push({ k: "offer", t: t, o: o });
      if (t.reply && me && t.reply.to === me) out.push({ k: "reply", t: t, r: t.reply });
    });
    return out[0] || null;
  }
  function checkMail() {
    if (mailOpen || advOpen || !me || tasks === null || document.getElementById("newsbox")) return;
    if ($("appview").hidden) return;
    var m = mailNext();
    if (m) showMail(m);
  }
  function showMail(m) {
    if (mailOpen) return;
    mailOpen = true;
    var reduce = reducedMotion();
    var ov = h("div", { class: "mailov", role: "dialog", "aria-modal": "true", "aria-label": m.k === "offer" ? "Brief mit einem Angebot" : "Antwort auf dein Angebot" });
    var stage = h("div", { class: "mailstage" });
    var sc = Math.min(1, (window.innerHeight - 24) / 560, (window.innerWidth - 24) / 330);
    stage.style.setProperty("--s", String(Math.max(0.5, sc)));
    var other = me === "F" ? "C" : "F";
    function close(after) {
      if (ov.parentNode) ov.parentNode.removeChild(ov);
      document.removeEventListener("keydown", onKey);
      mailOpen = false;
      if (after) after();
      setTimeout(checkPost, 400);
    }
    var letter;
    if (m.k === "offer") {
      var o = m.o, t = m.t, total = pointsOf(t) + o.pts;
      var cur = function () { var c = (tasks || []).filter(function (x) { return x.id === t.id; })[0]; var co = c ? offerOf(c) : null; return co && co.at === o.at ? co : null; };
      var answer = function (kind) {
        if (!db) { toast("Keine Verbindung zum Speicher."); return; }
        var co = cur();
        if (!co) { toast("Das Angebot gibt es nicht mehr."); close(); return; }
        var reply = { to: o.by, kind: kind, task: t.name, pts: o.pts, at: Date.now() };
        var patch = kind === "accepted"
          ? { offer: { by: o.by, pts: o.pts, date: o.date, at: o.at, status: "accepted" }, reply: reply }
          : { offer: null, reply: reply, offerNo: { by: o.by, date: todayStr() } };
        db.doc("tasks/" + t.id).update(patch).then(function () {
          toast(kind === "accepted" ? "Angenommen: " + total + " Punkte, sobald du „" + t.name + "“ erledigst." : "Abgelehnt. " + o.by + " bekommt die Punkte zurück.");
        }).catch(writeFail);
        close();
      };
      var yes = h("button", { class: "yes", type: "button", onclick: function () { answer("accepted"); } }, "Annehmen");
      var no = h("button", { class: "no", type: "button", onclick: function () { answer("declined"); } }, "Ablehnen");
      var later = h("button", { class: "later", type: "button", onclick: function () { lsSet(snoozeKey(t, o), todayStr()); close(); } }, "Später entscheiden");
      letter = h("div", { class: "mletter" },
        h("div", { class: "mseal", "aria-hidden": "true" }, "🎁"),
        h("div", { class: "mto" }, "Für " + me),
        h("h3", null, "Ein Angebot von " + o.by),
        h("p", null, o.by + " möchte „" + t.name + "“ nicht übernehmen und legt etwas dazu, wenn du es machst:"),
        h("div", { class: "mpts" }, "Du bekommst ", h("b", null, pointsOf(t) + " + " + o.pts + " = " + total + " Punkte"), "Bonus " + o.pts + (o.pts === 1 ? " Punkt" : " Punkte") + ", gilt bis " + fmt(dnToStr(dn(o.date) + 6)) ),
        h("div", { class: "mbtns" }, yes, no, later));
      var env = h("div", { class: "menv", role: "button", tabindex: "0", "aria-label": "Umschlag öffnen" },
        h("div", { class: "mback" }), letter,
        h("div", { class: "mfront" }, h("span", { class: "rib v" }), h("span", { class: "rib h" })),
        h("div", { class: "mflap" }),
        h("div", { class: "mbow" }, h("span", { class: "tail l" }), h("span", { class: "tail r" }), h("i"), h("i"), h("b")),
        h("div", { class: "mlabel" }, "Für " + me + " ✉"));
      var hint = h("div", { class: "mhint" }, "Du hast Post!", h("small", null, "Tippe auf den Umschlag"));
      var opened = false;
      var openIt = function () {
        if (opened) return; opened = true;
        ov.classList.add("go");
        setTimeout(function () { ov.classList.add("done"); yes.focus(); }, reduce ? 0 : 1900);
      };
      env.addEventListener("click", openIt);
      env.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openIt(); } });
      stage.append(hint, env);
      ov.append(stage);
      document.body.append(ov);
      if (reduce) { ov.classList.add("quick"); openIt(); } else env.focus();
    } else {
      var r = m.r, ok = r.kind === "accepted";
      var okb = h("button", { class: "yes", type: "button", onclick: function () {
        if (db) db.doc("tasks/" + m.t.id).update({ reply: null }).catch(writeFail);
        close();
      } }, "OK");
      letter = h("div", { class: "mletter reply" },
        h("div", { class: "mseal", "aria-hidden": "true" }, "✉️"),
        h("div", { class: "mto" }, "Für " + me),
        h("h3", null, "Antwort von " + other),
        h("p", null, ok
          ? other + " hat dein Angebot für „" + (r.task || m.t.name) + "“ angenommen. 🎉 Die " + r.pts + " Bonus-Punkte werden dir abgezogen, sobald " + other + " die Aufgabe erledigt."
          : other + " hat dein Angebot für „" + (r.task || m.t.name) + "“ abgelehnt. Deine " + r.pts + " Punkte sind wieder frei."),
        h("div", { class: "mbtns" }, okb));
      stage.append(letter); ov.append(stage); ov.classList.add("go", "done", "quick");
      document.body.append(ov); okb.focus();
    }
    function onKey(e) {
      if (e.key === "Escape" && ov.classList.contains("done")) {
        if (m.k === "offer") lsSet(snoozeKey(m.t, m.o), todayStr());
        close();
      }
    }
    document.addEventListener("keydown", onKey);
  }

  function offerForm(t) {
    var gr = giftRoom(me), other = me === "F" ? "C" : "F";
    var box = h("div", { class: "offerbox" }, h("b", null, "🎁 Bonus-Punkte anbieten"));
    var close = h("button", { class: "linkbtn", type: "button", onclick: function () { offerFor = null; render(); } }, "Abbrechen");
    if (gr.free < 1) {
      box.append(h("p", { class: "hint" }, gr.limit < 1
        ? "Anbieten geht ab 10 selbst erarbeiteten Punkten in den letzten 30 Tagen. Du hast aktuell " + gr.base + "."
        : "Dein Spielraum ist ausgeschöpft: " + gr.bound + " von " + gr.limit + " Punkten sind vergeben. Sie werden nach und nach wieder frei."), close);
      return box;
    }
    var n = Math.min(Math.max(1, offerPts), gr.free);
    var minus = h("button", { class: "stepb", type: "button", "aria-label": "Weniger", disabled: n <= 1, onclick: function () { offerPts = n - 1; render(); } }, "−");
    var plus = h("button", { class: "stepb", type: "button", "aria-label": "Mehr", disabled: n >= gr.free, onclick: function () { offerPts = n + 1; render(); } }, "+");
    var go = h("button", { class: "primary", type: "button", onclick: function () {
      if (!db) { toast("Keine Verbindung zum Speicher."); return; }
      var fresh = giftRoom(me);
      if (fresh.free < n) { toast("Dein Spielraum hat sich geändert. Bitte neu wählen."); render(); return; }
      db.doc("tasks/" + t.id).update({ offer: { by: me, pts: n, date: todayStr(), at: Date.now() } })
        .then(function () { offerFor = null; toast("Angebot abgegeben: " + n + (n === 1 ? " Punkt" : " Punkte") + " Bonus für " + other + "."); render(); }).catch(writeFail);
    } }, "Angebot abgeben");
    box.append(
      h("p", { class: "hint" }, "Dein Spielraum: noch " + gr.free + " von " + gr.limit + " Punkten (10 % deiner " + gr.base + " selbst erarbeiteten Punkte der letzten 30 Tage)."),
      h("div", { class: "stepper" }, minus, h("span", { class: "v" }, String(n)), plus),
      h("p", { class: "sum" }, other + " bekommt " + pointsOf(t) + " + " + n + " = " + (pointsOf(t) + n) + " Punkte · dir werden " + n + " abgezogen, sobald " + other + " die Aufgabe erledigt. Das Angebot gilt 7 Tage."),
      go, close);
    return box;
  }

  function editForm(t) {
    var sel = h("select", { "aria-label": "Wie oft?" });
    var n = h("input", { type: "number", min: "1", max: "999", inputmode: "numeric", "aria-label": "Anzahl" });
    var unit = h("select", { "aria-label": "Einheit" }, h("option", { value: "d" }, "Tage"), h("option", { value: "w" }, "Wochen"), h("option", { value: "m" }, "Monate"));
    var cur = isDemand(t) ? 0 : (Number(t.intervalDays) || 7);
    intervalOptions(sel, cur);
    if (sel.value === "custom") {
      if (cur % 30 === 0) { n.value = cur / 30; unit.value = "m"; }
      else if (cur % 7 === 0) { n.value = cur / 7; unit.value = "w"; }
      else { n.value = cur; unit.value = "d"; }
    } else { n.value = "2"; unit.value = "w"; }
    var cust = h("div", { class: "custom" }, "alle ", n, unit);
    var who = h("select", { "aria-label": "Zuständig" },
      h("option", { value: "F" }, "F"), h("option", { value: "C" }, "C"),
      h("option", { value: "abwechselnd" }, "Abwechselnd"), h("option", { value: "egal" }, "Egal wer"));
    who.value = t.assignee || "F";
    var pts = h("input", { type: "number", min: "1", max: "10", step: "1", inputmode: "numeric", "aria-label": "Punkte", value: String(pointsOf(t)) });
    var nm = h("input", { type: "text", maxlength: "80", "aria-label": "Name der Aufgabe", value: t.name || "", required: true });
    var fsel = {};
    (Array.isArray(t.follow) ? t.follow : []).forEach(function (id) { fsel[id] = true; });
    var fbox = (tasks || []).some(function (x) { return x.id !== t.id; }) ? followChips(fsel, t.id) : h("p", { class: "hint" }, "Noch keine andere Aufgabe da. Sobald es eine zweite gibt, kannst du sie hier verknüpfen.");
    var err = h("p", { class: "autherr", role: "alert" });
    function sync() { cust.hidden = sel.value !== "custom"; n.disabled = sel.value !== "custom"; }
    sel.addEventListener("change", sync); sync();
    return h("form", { class: "editbox", onsubmit: function (e) {
      e.preventDefault();
      var days = readInterval(sel, n, unit);
      if (days === null) { err.textContent = "Bitte eine Zahl von 1 bis 999 eingeben (höchstens 10 Jahre)."; return; }
      var pv = readPoints(pts);
      if (pv === null) { err.textContent = "Punkte: bitte eine ganze Zahl von 1 bis 10."; return; }
      var newName = nm.value.trim();
      if (!newName) { err.textContent = "Die Aufgabe braucht einen Namen."; return; }
      var upd = { name: newName, intervalDays: days, assignee: who.value, points: pv, follow: Object.keys(fsel).filter(function (k) { return fsel[k]; }) };
      if (who.value === "abwechselnd") upd.turn = t.turn === "C" ? "C" : "F"; else upd.turn = "";
      db.doc("tasks/" + t.id).update(upd).then(function () { editing[t.id] = false; toast("Gespeichert."); render(); }).catch(writeFail);
    } },
      h("label", null, "Name", nm),
      h("label", null, "Wie oft?", sel), cust,
      h("label", null, "Zuständig", who), h("label", null, "Punkte (wie anstrengend ist die Aufgabe?)", pts),
      h("div", { class: "alsobox" }, h("span", { class: "hint" }, "Verknüpfen: Welche Aufgabe wird fällig, wenn diese abgehakt wird?"), fbox), err,
      h("button", { class: "primary", type: "submit" }, "Speichern"));
  }

  function renderSummary() {
    var head = $("headline");
    if (tasks === null) { head.textContent = "Putzplan wird geladen …"; $("share").hidden = true; return; }
    var n = 0, cf = 0, cc = 0;
    tasks.forEach(function (t) { if (info(t).d <= 0) n++; });
    /* Balken: nur Punkte der letzten 30 Tage (Gesamtpunkte stehen in der Statistik) */
    var t30 = dn(todayStr()) - 29;
    (logs || []).forEach(function (l) {
      if (!l.date || dn(l.date) < t30) return;
      cf += ptsNet(l, "F"); cc += ptsNet(l, "C");
    });
    cf = Math.max(0, cf); cc = Math.max(0, cc);
    if (!tasks.length) head.textContent = "Noch keine Aufgaben";
    else if (n === 0) head.textContent = "Heute ist alles erledigt.";
    else head.textContent = n === 1 ? "1 Aufgabe ist heute dran." : n + " Aufgaben sind heute dran.";
    var total = cf + cc;
    $("share").hidden = total === 0;
    if (total > 0) {
      $("nf").textContent = cf; $("nc").textContent = cc;
      $("bf").style.width = (cf / total * 100) + "%";
      $("bc").style.width = (cc / total * 100) + "%";
    }
  }

  function renderBanner() {
    var box = $("banner");
    box.replaceChildren();
    if (dbMissing) {
      box.append(h("div", { class: "banner" }, h("p", null, connText())));
      return;
    }
    if (tasks && tasks.some(function (t) { return t.example === true; })) {
      var btn = confirmExamples
        ? h("button", { class: "linkbtn danger", type: "button", onclick: removeExamples }, "Ja, alle Beispiele löschen")
        : h("button", { class: "linkbtn", type: "button", onclick: function () { confirmExamples = true; renderBanner(); } }, "Beispiele entfernen");
      box.append(h("div", { class: "banner" }, h("p", null, "Das sind Beispielaufgaben zum Ausprobieren. Entfernt sie, sobald ihr eure eigenen eingetragen habt."), btn));
    }
  }

  function render() {
    $("today").textContent = new Date().toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
    renderSummary();
    checkAllDone();
    renderBanner();
    renderNewFollow();
    renderStats();
    renderShop();
    renderCook();
    renderMeal();
    renderSpend();
    var list = $("list");
    list.replaceChildren();
    if (tasks === null) return;
    if (!tasks.length) {
      list.append(h("div", { class: "empty" }, h("b", null, "Hier ist noch nichts eingetragen"), h("span", null, "Öffne unten „Aufgabe hinzufügen“ und lege die erste Aufgabe an, zum Beispiel „Bad putzen“ alle 7 Tage.")));
      return;
    }
    var shown = tasks.map(function (t) { var i = info(t); return { t: t, d: i.d, who: i.who }; })
      .filter(function (x) { return filter === "alle" || x.who === filter || x.who === "egal"; })
      .sort(function (a, b) { return a.d - b.d || String(a.t.name).localeCompare(String(b.t.name), "de"); });
    if (!shown.length) {
      list.append(h("p", { class: "note" }, "Für " + filter + " ist gerade nichts eingetragen."));
      return;
    }
    if (lsGet("pp-swiped") !== "1") list.append(h("p", { class: "hint swipehint" }, "Tipp: Eine Aufgabe nach rechts wischen = erledigt."));
    var groups = [
      ["Heute und überfällig", function (d) { return d <= 0; }],
      ["Nach Bedarf", function (d) { return d >= DEMAND; }],
      ["Diese Woche", function (d) { return d >= 1 && d <= 7; }],
      ["Später", function (d) { return d > 7 && d < DEMAND; }]
    ];
    groups.forEach(function (g) {
      var items = shown.filter(function (x) { return g[1](x.d, x); });
      if (!items.length) return;
      if (g[0] === "Nach Bedarf") {
        /* Häufig Erledigtes steht oben: Zählung der letzten 90 Tage, dann Gesamtzahl, dann Name */
        var since = dn(todayStr()) - 90, fq = {};
        logs.forEach(function (l) { if (l.taskId && l.date && dn(l.date) >= since) fq[l.taskId] = (fq[l.taskId] || 0) + 1; });
        var tot = function (t) { return (Number(t.countF) || 0) + (Number(t.countC) || 0); };
        items.sort(function (a, b) {
          return (fq[b.t.id] || 0) - (fq[a.t.id] || 0) || tot(b.t) - tot(a.t) || String(a.t.name).localeCompare(String(b.t.name), "de");
        });
      }
      var ul = h("ul", { class: "tasks" });
      items.forEach(function (x) { ul.append(row(x.t)); });
      var gk = "pp-fold-" + g[0], det = h("details", { class: "group fold" }, h("summary", null, h("h2", null, g[0], h("span", { class: "n" }, String(items.length))), h("span", { class: "chev", "aria-hidden": "true" })), ul);
      det.open = lsGet(gk) !== "0";
      det.addEventListener("toggle", function () { lsSet(gk, det.open ? "1" : "0"); });
      list.append(det);
    });
  }

  /* Darstellung: Statistik */

  /* Monatsabschluss: Vergleich der beiden für einen Monat ("YYYY-MM") */
  var mabYm = null, mabOpen = false, mabTimer = 0;
  function ymOf(str) { return str.slice(0, 7); }
  function ymAdd(ym, d) { var p = ym.split("-").map(Number); var n = p[0] * 12 + (p[1] - 1) + d; return Math.floor(n / 12) + "-" + pad(n % 12 + 1); }
  function ymName(ym) { var p = ym.split("-").map(Number); return MONTHS[p[1] - 1] + " " + p[0]; }
  function monthReport(ym) {
    var it = logs.filter(function (l) { return l.date && ymOf(l.date) === ym; });
    var r = { ym: ym, n: it.length, cnt: { F: 0, C: 0 }, pts: { F: 0, C: 0 }, given: { F: 0, C: 0 }, got: { F: 0, C: 0 }, byTask: {}, wait: null, together: [] };
    var byId = {};
    (tasks || []).forEach(function (t) { byId[t.id] = t; });
    it.forEach(function (l) {
      var w = l.by === "C" ? "C" : "F";
      r.cnt[w]++; r.pts[w] += ptsNet(l, w);
      var g = giftOf(l);
      if (g) { r.given[l.gift.from === "C" ? "C" : "F"] += g; r.got[w] += g; }
      var k = l.taskId || l.task;
      var e = r.byTask[k] || (r.byTask[k] = { name: l.task || "?", F: 0, C: 0, tog: 0 });
      e[w]++;
      if (l.together && w === "F") e.tog++;
    });
    r.pts.F = Math.max(0, r.pts.F); r.pts.C = Math.max(0, r.pts.C);
    /* am längsten hinausgezögert: Tage nach dem Fälligkeitstag (letzte Erledigung + Intervall) */
    it.forEach(function (l) {
      var t = byId[l.taskId];
      var iv = t ? Number(t.intervalDays) : 0;
      if (!t || !(iv > 0)) return;
      var prev = null;
      logs.forEach(function (x) {
        if (x.taskId === l.taskId && x.date && x.date < l.date && (!prev || x.date > prev)) prev = x.date;
      });
      if (!prev) return;
      var late = dn(l.date) - (dn(prev) + iv);
      if (late > 0 && (!r.wait || late > r.wait.days)) r.wait = { name: l.task, days: late, by: l.by === "C" ? "C" : "F" };
    });
    var list = Object.keys(r.byTask).map(function (k) { return r.byTask[k]; });
    r.top = list.slice().sort(function (a, b) { return (b.F + b.C) - (a.F + a.C); }).filter(function (e) { return e.F + e.C > 0; }).slice(0, 3);
    r.together = list.filter(function (e) { return e.tog > 0; }).sort(function (a, b) { return b.tog - a.tog; }).slice(0, 3);
    r.most = list.filter(function (e) { return e.F + e.C >= 2 && e.F !== e.C; }).sort(function (a, b) { return Math.abs(b.F - b.C) - Math.abs(a.F - a.C); }).slice(0, 4);
    return r;
  }
  function who2(a, b, what) { return a === b ? "Gleichstand" : (a > b ? "F" : "C") + " liegt vorn"; }
  function monthCard(ym) {
    var r = monthReport(ym), pr = monthReport(ymAdd(ym, -1));
    var c = h("div", { class: "mabcard" });
    if (!r.n) { c.append(h("p", { class: "fair" }, "In diesem Monat wurde nichts erledigt.")); return c; }
    function duo(label, a, b) {
      return h("div", { class: "mabrow" }, h("span", { class: "mablbl" }, label),
        h("span", { class: "mabF" }, "F " + a), h("span", { class: "mabC" }, "C " + b),
        h("span", { class: "mabwho" }, who2(a, b)));
    }
    c.append(duo("Punkte", r.pts.F, r.pts.C), duo("Aufgaben", r.cnt.F, r.cnt.C));
    if (pr.n) c.append(h("p", { class: "fair mabsmall" }, "Vormonat: Punkte F " + pr.pts.F + " · C " + pr.pts.C + ", Aufgaben F " + pr.cnt.F + " · C " + pr.cnt.C));
    var sw = r.given.F + r.given.C;
    c.append(h("h3", null, "🎁 Tauschbörse"));
    c.append(h("p", { class: "fair" }, sw
      ? (r.given.F === r.given.C ? "Ihr habt gleich viele Punkte verschenkt (je " + r.given.F + ")." : (r.given.F > r.given.C ? "F" : "C") + " hat mehr Punkte getauscht: verschenkt F " + r.given.F + " · C " + r.given.C + ", bekommen F " + r.got.F + " · C " + r.got.C + ".")
      : "Diesen Monat wurde nichts getauscht."));
    if (r.top.length) {
      c.append(h("h3", null, "Am häufigsten erledigt"));
      var ul = h("ul", { class: "mablist" });
      r.top.forEach(function (e) { ul.append(h("li", null, e.name + " – " + (e.F + e.C) + "× (F " + e.F + " · C " + e.C + ")")); });
      c.append(ul);
    }
    if (r.most.length) {
      c.append(h("h3", null, "Wer macht was am meisten"));
      var u2 = h("ul", { class: "mablist" });
      r.most.forEach(function (e) { u2.append(h("li", null, e.name + ": " + (e.F > e.C ? "F" : "C") + " (F " + e.F + " · C " + e.C + ")")); });
      c.append(u2);
    }
    c.append(h("h3", null, "Am längsten hinausgezögert"));
    c.append(h("p", { class: "fair" }, r.wait ? "„" + r.wait.name + "“ war " + r.wait.days + (r.wait.days === 1 ? " Tag" : " Tage") + " überfällig, bevor " + r.wait.by + " es gemacht hat." : "Nichts war überfällig. Stark!"));
    if (r.together.length) {
      c.append(h("h3", null, "Oft zusammen erledigt"));
      var u3 = h("ul", { class: "mablist" });
      r.together.forEach(function (e) { u3.append(h("li", null, e.name + " – " + e.tog + "×")); });
      c.append(u3);
    }
    return c;
  }
  function checkMonth() {
    if (mabOpen || mailOpen || advOpen || tasks === null || !logs.length || document.getElementById("newsbox")) return;
    if ($("appview").hidden) return;
    var ym = ymAdd(ymOf(todayStr()), -1);
    if (lsGet("pp-mab-" + ym) || !logs.some(function (l) { return l.date && ymOf(l.date) === ym; })) return;
    mabOpen = true;
    var ov = h("div", { class: "mailov mabov", role: "dialog", "aria-modal": "true", "aria-label": "Monatsabschluss" });
    function close() {
      lsSet("pp-mab-" + ym, "1");
      if (ov.parentNode) ov.parentNode.removeChild(ov);
      document.removeEventListener("keydown", onKey);
      mabOpen = false;
    }
    function onKey(e) { if (e.key === "Escape") close(); }
    var ok = h("button", { class: "yes", type: "button", onclick: close }, "Schließen");
    var go = h("button", { class: "no", type: "button", onclick: function () {
      close();
      mabYm = ym; mabDet = true; view = "stats";
      goSection("putz"); syncControls(); renderStats();
      var d = document.getElementById("mabdet"); if (d) setTimeout(function () { d.scrollIntoView({ block: "start", behavior: "smooth" }); }, 100);
    } }, "Zur Statistik");
    ov.append(h("div", { class: "mabbox" },
      h("div", { class: "mseal", "aria-hidden": "true" }, "✉️"),
      h("div", { class: "mto" }, "Für F & C"),
      h("h2", null, "Monatsabschluss " + ymName(ym)), monthCard(ym),
      h("div", { class: "mbtns" }, go, ok)));
    document.addEventListener("keydown", onKey);
    document.body.append(ov);
    go.focus();
  }
  var mabDet = false;
  function monthPanel() {
    var cur = ymOf(todayStr());
    if (!mabYm) mabYm = ymAdd(cur, -1);
    var det = h("details", { class: "panel mab", id: "mabdet" }, h("summary", null, "📊 Monatsabschluss"));
    det.open = mabDet;
    det.addEventListener("toggle", function () { mabDet = det.open; });
    var title = h("h2", null, ymName(mabYm));
    var prev = h("button", { class: "ghost mabnav", type: "button", "aria-label": "Vormonat", onclick: function () { mabYm = ymAdd(mabYm, -1); mabDet = true; renderStats(); } }, "‹");
    var next = h("button", { class: "ghost mabnav", type: "button", "aria-label": "Nächster Monat", onclick: function () { mabYm = ymAdd(mabYm, 1); mabDet = true; renderStats(); } }, "›");
    next.disabled = mabYm >= cur;
    det.append(h("div", { class: "mabhead" }, prev, title, next), monthCard(mabYm));
    return det;
  }
  function renderStats() {
    var box = $("stats");
    box.replaceChildren();
    var today = dn(todayStr());
    var span = period === "all" ? null : Number(period);
    var items = logs.filter(function (l) { return l.date && (span === null || dn(l.date) >= today - (span - 1)); });
    if (!items.length) {
      box.append(h("div", { class: "empty" },
        h("b", null, "Noch keine Erledigungen in diesem Zeitraum"),
        h("span", null, "Sobald ihr Aufgaben abhakt, seht ihr hier, wer wie viel übernimmt. Die Zählung beginnt mit dem ersten Abhaken.")));
      box.append(monthPanel());
      return;
    }
    var f = 0, c = 0, rooms = {}, fp = 0, cp = 0, gv = { F: 0, C: 0 }, gt = { F: 0, C: 0 };
    items.forEach(function (l) {
      var r = l.room || "Überall";
      if (!rooms[r]) rooms[r] = { F: 0, C: 0 };
      if (l.by === "C") { c++; rooms[r].C++; } else { f++; rooms[r].F++; }
      fp += ptsNet(l, "F"); cp += ptsNet(l, "C");
      var g = giftOf(l);
      if (g) { gv[l.gift.from === "C" ? "C" : "F"] += g; gt[l.by === "C" ? "C" : "F"] += g; }
    });
    fp = Math.max(0, fp); cp = Math.max(0, cp);
    var total = f + c;
    var pf = Math.round(f / total * 100), pc = 100 - pf;
    var fairText = f === c ? "Ihr teilt euch die Arbeit gleichmäßig auf."
      : (f > c ? "F" : "C") + " hat " + Math.max(pf, pc) + " % der erledigten Aufgaben übernommen.";

    box.append(h("div", { class: "panel" },
      h("h2", null, total + (total === 1 ? " Aufgabe erledigt" : " Aufgaben erledigt")),
      h("div", { class: "duo" },
        h("div", { class: "who F" }, h("span", { class: "num" }, String(f)), h("span", { class: "lbl" }, "F · " + pf + " %")),
        h("div", { class: "who C" }, h("span", { class: "num" }, String(c)), h("span", { class: "lbl" }, "C · " + pc + " %"))),
      h("div", { class: "bar", role: "img", "aria-label": "F " + pf + " Prozent, C " + pc + " Prozent" },
        h("span", { class: "bf", style: "width:" + pf + "%" }), h("span", { class: "bc", style: "width:" + pc + "%" })),
      h("p", { class: "fair" }, fairText)));

    var ptotal = fp + cp;
    var ppf = ptotal ? Math.round(fp / ptotal * 100) : 50, ppc = 100 - ppf;
    var pfair = fp === cp ? "Nach Punkten teilt ihr euch die Arbeit gleichmäßig auf."
      : (fp > cp ? "F" : "C") + " hat " + Math.max(ppf, ppc) + " % der Punkte gesammelt. Schwere Aufgaben zählen mehr.";
    box.append(h("div", { class: "panel" },
      h("h2", null, ptotal + (ptotal === 1 ? " Punkt gesammelt" : " Punkte gesammelt")),
      h("div", { class: "duo" },
        h("div", { class: "who F" }, h("span", { class: "num" }, String(fp)), h("span", { class: "lbl" }, "F · " + ppf + " %")),
        h("div", { class: "who C" }, h("span", { class: "num" }, String(cp)), h("span", { class: "lbl" }, "C · " + ppc + " %"))),
      h("div", { class: "bar", role: "img", "aria-label": "Punkte: F " + ppf + " Prozent, C " + ppc + " Prozent" },
        h("span", { class: "bf", style: "width:" + ppf + "%" }), h("span", { class: "bc", style: "width:" + ppc + "%" })),
      h("p", { class: "fair" }, pfair),
      gv.F + gv.C > 0 ? h("p", { class: "fair giftline" }, "🎁 verschenkt: F " + gv.F + " · C " + gv.C + "   |   bekommen: F " + gt.F + " · C " + gt.C) : null));

    /* letzte 8 Wochen, unabhängig vom gewählten Zeitraum */
    var w0 = weekStart(today) - 49;
    var weeks = [];
    for (var i = 0; i < 8; i++) weeks.push({ start: w0 + i * 7, F: 0, C: 0 });
    logs.forEach(function (l) {
      if (!l.date) return;
      var idx = Math.floor((weekStart(dn(l.date)) - w0) / 7);
      if (idx >= 0 && idx < 8) weeks[idx][l.by === "C" ? "C" : "F"]++;
    });
    var wmax = 1;
    weeks.forEach(function (w) { if (w.F + w.C > wmax) wmax = w.F + w.C; });
    var unit = 96 / wmax;
    var cols = h("div", { class: "weeks" });
    var labels = h("div", { class: "wklabels" });
    weeks.forEach(function (w, i) {
      var t = w.F + w.C;
      cols.append(h("div", { class: "wk", title: "Woche ab " + dayLabel(w.start) + ": F " + w.F + ", C " + w.C },
        h("span", { class: "tot" }, t ? String(t) : ""),
        h("div", { class: "stack", style: "height:" + (t * unit) + "px" },
          h("div", { class: "sc", style: "height:" + (w.C * unit) + "px" }),
          h("div", { class: "sf", style: "height:" + (w.F * unit) + "px" }))));
      labels.append(h("span", { class: i === 7 ? "cur" : "" }, dayLabel(w.start)));
    });
    box.append(h("div", { class: "panel" }, h("h2", null, "Erledigt pro Woche"), cols, labels,
      h("div", { class: "legend" },
        h("span", null, h("i", { style: "background:var(--f)" }), "F"),
        h("span", null, h("i", { style: "background:var(--c)" }), "C"),
        h("span", null, "Woche beginnt montags"))));

    var names = Object.keys(rooms).sort(function (a, b) { return (rooms[b].F + rooms[b].C) - (rooms[a].F + rooms[a].C) || a.localeCompare(b, "de"); });
    var max = rooms[names[0]].F + rooms[names[0]].C;
    var roomPanel = h("div", { class: "panel" }, h("h2", null, "Nach Bereich"));
    names.forEach(function (n) {
      var r = rooms[n];
      roomPanel.append(h("div", { class: "rrow" },
        h("span", { class: "rn" }, n),
        h("div", { class: "rbar", role: "img", "aria-label": n + ": F " + r.F + ", C " + r.C },
          h("span", { class: "bf", style: "width:" + (r.F / max * 100) + "%" }),
          h("span", { class: "bc", style: "width:" + (r.C / max * 100) + "%" })),
        h("span", { class: "rc" }, "F " + r.F + " · C " + r.C)));
    });
    box.append(roomPanel);

    var recent = items.slice().sort(function (a, b) { return (b.at || 0) - (a.at || 0) || String(b.date).localeCompare(String(a.date)); }).slice(0, 15);
    var ul = h("ul", { class: "recent" });
    recent.forEach(function (l) {
      var who = l.by === "C" ? "C" : "F";
      var del = confirmLogDel === l.id
        ? h("div", { class: "row" },
            h("button", { class: "linkbtn danger", type: "button", onclick: function () { removeLog(l); } }, "Entfernen"),
            h("button", { class: "linkbtn", type: "button", onclick: function () { confirmLogDel = null; renderStats(); } }, "Behalten"))
        : h("button", { class: "x", type: "button", "aria-label": "Erledigt-Eintrag entfernen: " + (l.task || "Aufgabe"), title: "Aus erledigt entfernen", onclick: function () { confirmLogDel = l.id; renderStats(); } }, "×");
      ul.append(h("li", null, h("span", { class: "chip " + who }, who), h("span", { class: "rt" }, (l.task || "Aufgabe") + (pointsOf(l) > 1 ? " · " + pointsOf(l) + " P." : "") + (giftOf(l) ? " · 🎁 +" + giftOf(l) + " von " + l.gift.from : "") + (lateOfLog(l) ? " · ⏰ −" + lateOfLog(l) + " für " + l.late.who : "") + (l.together ? " · zusammen" : "")), h("span", { class: "rd" }, fmt(l.date)), del));
    });
    box.append(h("div", { class: "panel" }, h("h2", null, "Zuletzt erledigt"), ul));
    box.append(monthPanel());
    box.append(h("p", { class: "foot" }, "Gezählt wird ab dem ersten Abhaken in dieser Version."));
  }

  /* Einkauf: Mengen und Gänge */
  var AISLES = ["Obst & Gemüse", "Brot & Backwaren", "Kühlregal", "Fleisch & Fisch", "Tiefkühl", "Vorrat & Konserven", "Getränke", "Süßes & Snacks", "Drogerie & Haushalt", "Sonstiges"];
  var AISLE_WORDS = [
    ["Tiefkühl", ["tiefkühl", "tk", "pommes", "fischstäbchen", "gefroren", "eiscreme", "speiseeis", "eis", "rahmspinat"]],
    ["Drogerie & Haushalt", ["zahnpasta", "zahnbürste", "shampoo", "duschgel", "seife", "spülmittel", "spülmaschinentabs", "waschmittel", "weichspüler", "klopapier", "toilettenpapier", "küchenrolle", "küchentuch", "müllbeutel", "müllsack", "taschentücher", "deo", "backpapier", "alufolie", "frischhaltefolie", "schwamm", "reiniger", "windeln", "tampons", "binden", "creme", "batterie", "glühbirne", "rasier", "wattepads", "mundwasser", "zahnseide", "gefrierbeutel", "kerzen", "streichhölzer", "tabs"]],
    ["Getränke", ["wasser", "saft", "cola", "limo", "bier", "sekt", "schorle", "kaffee", "tee", "sprudel", "getränk", "energy", "rotwein", "weißwein", "wein", "sirup", "mate", "fanta", "sprite"]],
    ["Süßes & Snacks", ["schoko", "keks", "chips", "gummi", "bonbon", "riegel", "snack", "popcorn", "salzstangen", "cracker", "nutella", "lakritz", "waffel", "praline", "kuchen"]],
    ["Vorrat & Konserven", ["passiert", "dose", "konserve", "kokosmilch", "currypaste", "kichererbsen", "bohnen", "linsen", "mais", "nudel", "spaghetti", "pasta", "penne", "fusilli", "reis", "mehl", "zucker", "salz", "pfeffer", "öl", "essig", "soße", "sauce", "gewürz", "brühe", "haferflocken", "müsli", "cornflakes", "couscous", "bulgur", "honig", "marmelade", "erdnuss", "nüsse", "backpulver", "hefe", "stärke", "senf", "ketchup", "mayo", "passata", "tomatenmark", "pizzasauce", "pesto", "oliven", "thunfisch", "sardinen", "suppe", "kartoffelpüree", "paniermehl", "vanille", "kakao", "rosinen", "semmelbrösel"]],
    ["Fleisch & Fisch", ["hack", "hähnchen", "huhn", "hühner", "pute", "rind", "schwein", "wurst", "schinken", "speck", "lachs", "fisch", "garnelen", "steak", "filet", "bratwurst", "salami", "gyros", "schnitzel", "fleisch", "leberwurst", "mett", "aufschnitt"]],
    ["Kühlregal", ["milch", "butter", "käse", "joghurt", "quark", "sahne", "ei", "eier", "mozzarella", "parmesan", "gouda", "feta", "frischkäse", "schmand", "margarine", "skyr", "crème", "pudding", "tofu", "hummus", "kefir", "buttermilch", "pizzateig", "teig", "tzatziki", "mascarpone", "ricotta", "halloumi", "creme fraiche", "frischkäse"]],
    ["Brot & Backwaren", ["brot", "brötchen", "toast", "baguette", "croissant", "brezel", "tortilla", "wrap", "fladenbrot", "laugen", "semmel", "knäcke", "zwieback", "burgerbrötchen"]],
    ["Obst & Gemüse", ["apfel", "äpfel", "banane", "birne", "orange", "zitrone", "limette", "tomate", "gurke", "paprika", "zwiebel", "knoblauch", "kartoffel", "möhre", "karotte", "salat", "spinat", "brokkoli", "zucchini", "pilz", "champignon", "beere", "trauben", "avocado", "ingwer", "lauch", "kohl", "kürbis", "aubergine", "petersilie", "basilikum", "schnittlauch", "obst", "gemüse", "kräuter", "mango", "melone", "pfirsich", "kiwi", "radieschen", "sellerie", "ananas", "erdbeer", "himbeer", "blumenkohl", "rosenkohl", "fenchel", "rucola", "koriander", "minze", "dill", "frühlingszwiebel", "süßkartoffel", "mandarine", "nektarine", "pflaume", "kirsche"]]
  ];
  function wordMatch(t, w) {
    if (w.length <= 2) return t === w;
    if (w.length === 3) return t.indexOf(w) === 0;
    return t.indexOf(w) >= 0;
  }
  function guessAisle(name) {
    var tokens = String(name).toLowerCase().split(/[^a-zäöüß]+/).filter(Boolean);
    for (var g = 0; g < AISLE_WORDS.length; g++) {
      var words = AISLE_WORDS[g][1];
      for (var i = 0; i < words.length; i++) for (var j = 0; j < tokens.length; j++) if (wordMatch(tokens[j], words[i])) return AISLE_WORDS[g][0];
    }
    return "Sonstiges";
  }
  /* Gänge gehören zum Laden (stores/<id>.aisles); ohne eigene Liste gilt die Standardliste */
  function aislesFor(sid) {
    var st = (stores || []).filter(function (x) { return x.id === sid; })[0];
    return st && Array.isArray(st.aisles) && st.aisles.length ? st.aisles : AISLES;
  }
  function normAisle(sid, a, name) {
    var L = aislesFor(sid);
    if (L.indexOf(a) >= 0) return a;
    var g = guessAisle(name);
    if (L.indexOf(g) >= 0) return g;
    return L.indexOf("Sonstiges") >= 0 ? "Sonstiges" : "Ohne Gang";
  }
  function aislesShown(sid) { var L = aislesFor(sid); return L.indexOf("Sonstiges") >= 0 ? L : L.concat(["Ohne Gang"]); }
  function aisleOf(it) { return normAisle(it.store, it.aisle, it.name); }
  var QTY_UNITS = "kg|mg|g|ml|cl|liter|l|stück|stk|st|pckg|pck|pkg|packungen|packung|pack|dosen|dose|bund|becher|flaschen|flasche|gläser|glas|tüten|tüte|rollen|rolle|kasten|x|×";
  var QTY_RE = new RegExp("^(\\d+(?:[.,]\\d+)?)\\s*(" + QTY_UNITS + ")?\\.?\\s+(\\S.*)$", "i");
  function parseItem(text) {
    var t = String(text).trim().replace(/\s+/g, " ");
    var m = QTY_RE.exec(t);
    if (!m) return { qty: "", name: t };
    var unit = (m[2] || "").toLowerCase();
    var qty = unit === "x" || unit === "×" ? m[1] + "×" : m[1] + (unit ? " " + unit : "");
    return { qty: qty, name: m[3] };
  }
  function qtySplit(q) {
    var m = /^(\d+(?:[.,]\d+)?)\s*(.*)$/.exec(String(q || "").trim());
    return m ? { n: parseFloat(m[1].replace(",", ".")), u: m[2].trim().toLowerCase() } : null;
  }
  function qtyAdd(a, b) {
    var x = qtySplit(a), y = qtySplit(b);
    if (!x || !y || x.u !== y.u) return null;
    var n = Math.round((x.n + y.n) * 100) / 100;
    var str = String(n).replace(".", ",");
    return x.u === "×" || x.u === "x" ? str + "×" : str + (x.u ? " " + x.u : "");
  }
  function bumpHist(it) {
    var st = (stores || []).filter(function (x) { return x.id === it.store; })[0];
    if (!st || !db) return;
    var hist = Array.isArray(st.hist) ? st.hist.map(function (x) { return Object.assign({}, x); }) : [];
    var key = String(it.name).toLowerCase();
    var e = hist.filter(function (x) { return String(x.n).toLowerCase() === key; })[0];
    var now = Date.now();
    var others = it.grp ? items.filter(function (i) { return i.grp === it.grp && i.store !== it.store && storeName(i.store); }).map(function (i) { return i.store; }) : [];
    if (e) { e.c = (e.c || 0) + 1; e.t = now; e.a = aisleOf(it); if (others.length) e.o = others; else delete e.o; }
    else { e = { n: String(it.name).slice(0, 60), c: 1, t: now, a: aisleOf(it) }; if (others.length) e.o = others; hist.push(e); }
    hist.sort(function (a, b) { return (b.c || 0) - (a.c || 0) || (b.t || 0) - (a.t || 0); });
    db.doc("stores/" + st.id).update({ hist: hist.slice(0, 30) }).catch(function () {});
  }
  var editItemId = null, doneEdit = false, chipEdit = null;
  var aisleEdit = null, aisleEditFor = "";   // Entwurf beim Bearbeiten der Gänge: [{ name, orig }]
  function startAisleEdit(st) { aisleEditFor = st.id; aisleEdit = aislesFor(st.id).map(function (n) { return { name: n, orig: n }; }); }
  function saveAisles(st) {
    var seen = {}, names = [], ren = {};
    aisleEdit.forEach(function (e) {
      var n = e.name.trim().slice(0, 40);
      if (!n || seen[n.toLowerCase()]) return;
      seen[n.toLowerCase()] = true; names.push(n);
      if (e.orig && e.orig !== n) ren[e.orig] = n;
    });
    if (!names.length) { toast("Es braucht mindestens einen Gang."); return; }
    var upd = { aisles: names };
    if (Array.isArray(st.hist) && Object.keys(ren).length) upd.hist = st.hist.map(function (x) { return ren[x.a] ? Object.assign({}, x, { a: ren[x.a] }) : x; });
    var mine = items.filter(function (i) { return i.store === st.id; });
    var moves = mine.filter(function (i) { return ren[aisleOf(i)]; }).map(function (i) { return [i.id, ren[aisleOf(i)]]; });
    db.doc("stores/" + st.id).update(upd).then(function () {
      moves.forEach(function (m) { db.doc("shop/" + m[0]).update({ aisle: m[1] }).catch(writeFail); });
      aisleEdit = null; renderShop(); toast("Gänge gespeichert.");
    }).catch(writeFail);
  }
  function aisleEditor(st) {
    var box = h("section", { class: "panel aisleed" }, h("h2", null, "Gänge in " + st.name),
      h("p", { class: "hint" }, "So ist der Laden aufgebaut. Die Liste folgt dieser Reihenfolge. Mit den Pfeilen verschieben, den Namen antippen zum Ändern."));
    var ul = h("ul", { class: "aislelist" });
    aisleEdit.forEach(function (e, i) {
      var inp = h("input", { type: "text", maxlength: "40", value: e.name, "aria-label": "Name des Gangs " + (i + 1) });
      inp.addEventListener("input", function () { e.name = inp.value; });
      var mv = function (d) { return function () { var j = i + d; if (j < 0 || j >= aisleEdit.length) return; var t = aisleEdit[i]; aisleEdit[i] = aisleEdit[j]; aisleEdit[j] = t; renderShop(); }; };
      ul.append(h("li", null,
        h("button", { class: "aup", type: "button", "aria-label": e.name + " nach oben", disabled: i === 0, onclick: mv(-1) }, "▲"),
        h("button", { class: "aup", type: "button", "aria-label": e.name + " nach unten", disabled: i === aisleEdit.length - 1, onclick: mv(1) }, "▼"),
        inp,
        h("button", { class: "x", type: "button", "aria-label": e.name + " entfernen", onclick: function () { aisleEdit.splice(i, 1); renderShop(); } }, "×")));
    });
    box.append(ul);
    var nw = h("input", { type: "text", maxlength: "40", placeholder: "Neuer Gang, z. B. Backzutaten", "aria-label": "Neuer Gang" });
    var add = function () { var v = nw.value.trim(); if (!v) return; aisleEdit.push({ name: v, orig: "" }); renderShop(); };
    nw.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); add(); } });
    box.append(h("div", { class: "aisleadd" }, nw, h("button", { class: "linkbtn", type: "button", onclick: add }, "+ Hinzufügen")));
    box.append(h("div", { class: "row" },
      h("button", { class: "primary", type: "button", onclick: function () { saveAisles(st); } }, "Speichern"),
      h("button", { class: "linkbtn", type: "button", onclick: function () { aisleEdit = null; renderShop(); } }, "Abbrechen"),
      h("button", { class: "linkbtn", type: "button", onclick: function () { aisleEdit = AISLES.map(function (n) { return { name: n, orig: aislesFor(st.id).indexOf(n) >= 0 ? n : "" }; }); renderShop(); } }, "Standard-Gänge")));
    return box;
  }
  function histChange(storeId, oldName, newName, aisle) {
    var st = (stores || []).filter(function (x) { return x.id === storeId; })[0];
    if (!st || !db) return;
    var key = String(oldName).toLowerCase(), nk = newName ? newName.toLowerCase() : "";
    var hist = (Array.isArray(st.hist) ? st.hist : []).map(function (x) { return Object.assign({}, x); });
    var out = [];
    hist.forEach(function (x) {
      var k = String(x.n).toLowerCase();
      if (k === key) { if (!newName) return; x.n = newName.slice(0, 60); if (aisle) x.a = aisle; }
      else if (nk && k === nk && nk !== key) return;
      out.push(x);
    });
    db.doc("stores/" + storeId).update({ hist: out }).catch(writeFail);
  }
  function stockChange(oldName, newName) {
    if (!db) return;
    var key = oldName.toLowerCase();
    (recipes || []).forEach(function (r) {
      var changed = false;
      var ings = (r.ingredients || []).map(function (g) {
        var c = Object.assign({}, g);
        if (kindOf(g) !== "stock" || parseItem(g.name).name.toLowerCase() !== key) return c;
        changed = true;
        if (!newName) { delete c.k; return c; }
        var pi = parseItem(g.name);
        c.name = (pi.qty ? pi.qty + " " : "") + newName;
        return c;
      });
      if (changed) db.doc("recipes/" + r.id).update({ ingredients: ings }).catch(writeFail);
    });
  }
  var alsoSel = {}, alsoFor = null;
  var aisleSort = lsGet("pp-aisle") !== "off";

  /* Kleine Animationen (dezent, bei „Bewegung reduzieren“ aus) */
  function reducedMotion() { try { return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; } }
  var openTimer = null;
  function openFx() {
    if (reducedMotion()) return;
    document.body.classList.add("opening");
    clearTimeout(openTimer);
    openTimer = setTimeout(function () { document.body.classList.remove("opening"); }, 1600);
  }
  function countUp(root) {
    if (reducedMotion() || !root) return;
    Array.prototype.forEach.call(root.querySelectorAll(".num"), function (el) {
      if (el.children.length) return;
      var txt = el.textContent, m = /^(\D*?)(\d[\d.]*(?:,\d+)?)(\D*)$/.exec(txt);
      if (!m) return;
      var dec = (m[2].split(",")[1] || "").length, target = parseFloat(m[2].replace(/\./g, "").replace(",", "."));
      if (!isFinite(target) || target <= 0) return;
      var t0 = null, dur = 1300;
      function step(ts) {
        if (t0 === null) t0 = ts;
        var k = Math.min(1, (ts - t0) / dur);
        if (k >= 1 || !el.isConnected) { if (el.isConnected) el.textContent = txt; return; }
        var v = target * (1 - Math.pow(1 - k, 3));
        el.textContent = m[1] + v.toLocaleString("de-DE", { minimumFractionDigits: dec, maximumFractionDigits: dec }) + m[3];
        requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    });
  }
  /* Löschen-Kreuz in Listen: Zeile klappt zu, bis die Liste neu aufgebaut wird */
  document.addEventListener("click", function (e) {
    var x = e.target.closest && e.target.closest("button.x");
    if (!x || x.getAttribute("data-go") || reducedMotion()) return;
    var li = x.closest("li");
    if (!li) return;
    e.preventDefault(); e.stopImmediatePropagation();
    li.classList.add("leaving");
    setTimeout(function () { x.setAttribute("data-go", "1"); x.click(); x.removeAttribute("data-go"); li.classList.remove("leaving"); }, 220);
  }, true);
  var shopSeen = null, shopJustDone = {};

  /* Einkauf: Aktionen */
  function setDone(it, done) {
    if (!db) return;
    var group = it.grp ? items.filter(function (i) { return i.grp === it.grp; }) : [];
    if (!group.some(function (i) { return i.id === it.id; })) group.push(it);
    if (done) {
      /* Gekauft = direkt von der Liste nehmen (der Verlauf für „Oft gekauft“ wird trotzdem gemerkt) */
      var saved = [];
      group.forEach(function (g) {
        if (g.done) return;
        bumpHist(g);
        var data = Object.assign({}, g); delete data.id;
        saved.push({ id: g.id, data: data });
        db.doc("shop/" + g.id).delete().catch(writeFail);
      });
      if (saved.length) toast("„" + it.name + "“ abgehakt.", "Rückgängig", function () { saved.forEach(function (x) { db.doc("shop/" + x.id).set(x.data).catch(writeFail); }); });
      return;
    }
    group.forEach(function (g) {
      if (!!g.done === !!done && g.id !== it.id) return;
      if (done) bumpHist(g);
      var upd = done ? { done: true, doneAt: Date.now(), by: me || "" } : { done: false, at: Date.now(), by: me || "" };
      db.doc("shop/" + g.id).update(upd).catch(writeFail);
    });
  }
  /* Einkauf fertig? Dann nachfragen, ob die Ausgabe ins Budget soll */
  var budgetAsked = {};
  function maybeAskBudget(it) {
    var sid = it.store;
    var open = items.filter(function (i) { return i.store === sid && !i.done && i.id !== it.id && !(it.grp && i.grp === it.grp); });
    if (open.length) return;
    if (budgetAsked[sid] && Date.now() - budgetAsked[sid] < 4 * 3600 * 1000) return;
    budgetAsked[sid] = Date.now();
    setTimeout(function () { askBudget(sid); }, 350);
  }
  function askBudget(sid) {
    if (document.getElementById("budgetask")) return;
    var name = storeName(sid) || "Einkauf";
    var prev = document.activeElement;
    var close = function () { var m = document.getElementById("budgetask"); if (m) m.remove(); document.removeEventListener("keydown", onKey); try { if (prev && prev.focus) prev.focus(); } catch (e) {} };
    var onKey = function (e) { if (e.key === "Escape") close(); };
    var yes = h("button", { class: "primary", type: "button", onclick: function () {
      close();
      goSection("spend", function () {
        spendOpen = true; renderSpend();
        if (!$("splace").value) $("splace").value = name;
        if (!$("swhat").value) $("swhat").value = "Einkauf";
        if (!$("scat").value) $("scat").value = "Lebensmittel";
        $("samount").focus();
      });
    } }, "Ja, Ausgabe eintragen");
    var no = h("button", { class: "linkbtn", type: "button", onclick: close }, "Nicht jetzt");
    var dlg = h("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-labelledby": "budgetask-t" },
      h("h2", { id: "budgetask-t" }, "Einkauf bei " + name + " fertig?"),
      h("p", null, "Alles abgehakt. Möchtest du die Kosten gleich ins Budget eintragen? Du kommst dann direkt zu „Ausgabe eintragen“."),
      h("div", { class: "row" }, yes, no));
    var back = h("div", { class: "modalback", id: "budgetask", onclick: function (e) { if (e.target === back) close(); } }, dlg);
    document.body.append(back);
    document.addEventListener("keydown", onKey);
    yes.focus();
  }
  /* Neuigkeiten: pro Update ein Eintrag (neueste zuerst). Beim ersten Öffnen nach einem Update erscheint ein Fenster. */
  var CHANGELOG = [
    { v: 130, t: ["Buchungen: Antippen öffnet die Buchung zum Bearbeiten (Betrag, Art, Kategorie, Datum, Ort, Notiz, Bild).", "Die Buchungen sind in Monatsabschnitte geteilt, mit der Summe des Monats."] },
    { v: 129, t: ["Finanzen neu geordnet: Das große Plus oben öffnet direkt ein Blatt für Ausgabe oder Einnahme (Betrag, Kategorie, Datum, Ort, Notiz, Bild per Kamera oder Upload, optional wiederkehrend).", "Das Budget ist nur noch ein Zähler: Es zählt alle Buchungen des Kontos im Zeitraum. Man bucht nicht mehr extra ins Budget.", "Das Feld „Ausgabe eintragen“ unter dem Budget ist weg. Buchungen und zukünftige Zahlungen stehen im Reiter „Buchungen“.", "Statistik: nur noch das Tortendiagramm. „Wiederkehrende Zahlungen“ und die lange Statistik unten sind vorerst weg."] },
    { v: 128, t: ["Kochbuch: Neues Kamera-Symbol neben „+ Gericht“. Foto einer Buchseite oder Screenshot wählen, das Bild steht als Vorlage neben dem Textfeld. Den Text fügst du ein (Texterkennung deines Handys), die App sortiert Zutaten, Zubereitung und Dauer. Das Bild wird nicht gespeichert."] },
    { v: 127, t: ["Buchungen: Der Ausgaben-Verlauf und die geplanten Zahlungen sind aus dem Budget in den Reiter „Buchungen“ gewandert. Dort kannst du Ausgaben auch löschen. Zukünftiges und die nächsten 30 Tage stehen im Fenster „Geplant“.", "Die Farbe einer Kategorie erscheint als Rand an den Buchungen.", "Statistik: „Alle wiederkehrenden Zahlungen“ und „Regelmäßige Zahlungen“ sind eine gemeinsame Liste."] },
    { v: 126, t: ["Finanzen: Die Reiter heißen jetzt Budget, Buchungen und Statistik (Budget steht wieder vorne).", "Buchungen: Vergangene Zahlungen sind normal lesbar. Die geplanten Zahlungen der nächsten 30 Tage stehen in einem kleinen Fenster zum Auf- und Zuklappen, leicht ausgegraut.", "„Regelmäßig“ ist in die Statistik gewandert."] },
    { v: 125, t: ["Finanzen sind jetzt wie ein Konto: Im neuen Tab „Konto“ stehen alle Buchungen in einer Liste (Budget-Ausgaben, Einzahlungen, Auszahlungen und regelmäßige Zahlungen).", "Ausgaben außerhalb eines Budgets gehen jetzt auch: Sie werden als Auszahlung im Konto gebucht und zählen im Kontostand und in der Statistik.", "Regelmäßige Zahlungen (Eingänge und Fixkosten zusammen) mit selbst gewähltem Abstand: alle X Tage, Wochen, Monate oder Jahre, mit Startdatum und optionalem Ende. Alte Eingänge und Fixkosten werden übernommen.", "Statistik: neue Übersicht mit allen wiederkehrenden Zahlungen und Eingängen.", "Sparziele: pro Ziel wählbar, ob es aus dem Budget-Überschuss oder aus dem Gesamt-Kontostand gefüllt wird.", "Adventskalender-Kranz bleibt bis zum 26. Dezember sichtbar."] },
    { v: 124, t: ["Adventskalender: Das Kranz-Symbol in der Ecke gibt es nur noch vom 1. bis 25. Dezember, danach verschwindet es bis zum nächsten Jahr. Die Fotos bleiben in den Einstellungen unter „Extras“. Ab 2027 hat der Kalender 25 Türen."] },
    { v: 123, t: ["Sparziele neu: Am Ende jedes Budget-Zeitraums wird verteilt, was von euren Einzahlungen übrig bleibt (Eingänge − Fixkosten − Ausgaben). Mehrere Ziele mit eigenem Prozent-Anteil, eins kann Priorität haben und wird zuerst gefüllt. Zu viel ausgegeben? Dann wird es abgezogen. Einzahlen und Auszahlen pro Ziel geht auch von Hand.", "Statistik: „Kategorien bearbeiten“ öffnet das Bearbeitungsfeld direkt unter der gewählten Kategorie."] },
    { v: 122, t: ["Finanzen: Oben steht nur noch der Kontostand. Mit dem Stift oben rechts änderst du den Stand, mit dem grünen Plus trägst du eine Ausgabe oder eine Ein-/Auszahlung ein."] },
    { v: 121, t: ["Finanzen: Oben steht jetzt der Kontostand (von Hand gesetzt, die App rechnet Eingänge, Ausgaben und Fixkosten weiter). Dazu ein Sparziel mit Ziel-Kontostand, Prognose und Monatsabschlüssen (Rest oder Überzug vom Budget), zusätzliche Ein- und Auszahlungen, ein Reiter „Statistik“ mit Tortendiagramm und ein Reiter „Fixkosten“ mit regelmäßigen Eingängen, Fixkosten und automatisch erkannten Vorschlägen. Kategorien haben jetzt Symbol, Farbe und Unterkategorien (Statistik, „Kategorien bearbeiten\").", "Kalender: In der Wochenansicht einen Termin gedrückt halten und auf einen anderen Tag oder eine andere Uhrzeit ziehen. Mit „Rückgängig“."] },
    { v: 120, t: ["Neu: Jahreszeiten-Look. Die Kopfzeile bekommt je nach Jahreszeit eine kleine Landschaft, die dem Schwung folgt (Frühling, Sommer, Herbst, Winter), und manche Rahmen sind leicht geschmückt. In den Einstellungen unter „Aussehen“ kannst du es ausschalten.", "Kalender: Tippst du einen Termin an, siehst du erst die Fakten. Oben rechts sind drei Symbole: kopieren, bearbeiten und löschen."] },
    { v: 119, t: ["Putzplan: Wer eine zugeteilte Aufgabe liegen lässt, bekommt Minuspunkte. Ab dem 4. Tag nach Fälligkeit −1 Punkt pro Tag, höchstens −10. Gebucht wird beim Erledigen: Wer sie dann macht, bekommt die normalen Punkte, die zugeteilte Person den Abzug. Nicht bei „egal wer“, „Nach Bedarf“ und wenn ein Bonus angeboten wurde. Im Aufgaben-Eintrag steht ein ⏰-Hinweis."] },
    { v: 118, t: ["Putzplan: Aufgaben „Nach Bedarf“ sortieren sich jetzt selbst. Was ihr in den letzten 90 Tagen am häufigsten erledigt habt, steht oben, Seltenes rutscht nach unten."] },
    { v: 117, t: ["Bus-Rennen: Wenn ein Bus mit Platten einen Bus sieht, wird er jetzt vor euren Augen repariert (Schraubenschlüssel und Funken). Ist der Platten weg, glänzt der Bus kurz.", "Monatsabschluss: kommt am 1. des Monats als Brief auf die Startseite, mit Knopf zur Statistik. In der Putzplan-Statistik steckt er jetzt in einem aufklappbaren Feld. Hast du den Brief einmal gesehen, kommt er nicht mehr auf die Startseite."] },
    { v: 116, t: ["Neu: Monatsabschluss im Putzplan. Am Anfang jedes Monats kommt eine Übersicht über den Vormonat: Punkte und Aufgaben im Vergleich, wer mehr getauscht hat, was am häufigsten erledigt wurde, was am längsten liegen blieb und was ihr oft zusammen macht. Ihr findet ihn auch in der Statistik (mit Pfeilen für andere Monate)."] },
    { v: 115, t: ["Adventskalender: Ein neu hochgeladenes oder ersetztes Foto wird jetzt wirklich angezeigt (vorher blieb das erste hängen).", "Hochkant- und Querformat-Fotos werden komplett und mittig gezeigt, der Rahmen passt sich dem Foto an.", "Neu: Für jedes Foto lässt sich der Rahmen aussuchen (Holz, Gold, Silber, Weiß, Tanne, Zuckerstange)."] },
    { v: 114, t: ["Kochbuch: „Rezept von einer Webseite einfügen“ steht jetzt unten im Fenster „+ Gericht“. Der extra Knopf ist weg."] },
    { v: 113, t: ["Einkauf: Abgehakte Artikel verschwinden sofort von der Liste. „Alle aufräumen“ gibt es nicht mehr. Ein Fehlklick lässt sich mit „Rückgängig“ zurücknehmen."] },
    { v: 112, t: ["Kochbuch: „📋 Von Webseite“. Rezepttext von einer Webseite kopieren, einfügen, und die App liest Namen, Zutaten, Zubereitung und Dauer heraus. Vor dem Speichern könnt ihr alles prüfen."] },
    { v: 111, t: ["Der „+“-Knopf auf Heute ist wieder entfernt."] },
    { v: 110, t: ["Essensplan neu gedacht: Abende lassen sich als „🍲 Kochabend“ markieren. An euren Reste-Tagen (einstellbar, auch jede 2. Woche) steht beim Mittag „↩ Reste“ und ihr wählt, von welchem Kochabend.", "Gerichte: neu „Passt zu: Mittag / Abend / Beides“ und „gut als Reste“. Im Kochbuch gibt es dafür die Liste „Gerichte einstufen“. Der Würfel nimmt für den Abend nur Abendgerichte und für Kochabende nur Reste-Gerichte.", "Woche würfeln: auf Wunsch sucht die App selbst Kochabende aus (Zahl einstellbar) und lässt die Reste-Mittage in Ruhe."] },
    { v: 109, t: ["Die Überblick-Karte oben auf Heute ist wieder entfernt."] },
    { v: 108, t: ["Der Umschalter „Nach Raum“ im Putzplan und der Fortschrittskreis auf Heute sind wieder entfernt."] },
    { v: 107, t: ["Neu: Gänge im Einkauf. Unter „Gänge bearbeiten“ legt ihr für jeden Laden eigene Gänge an, benennt sie um, löscht sie und ändert die Reihenfolge.", "Putzplan: Aufgaben nach rechts wischen = erledigt. Gelöschte Aufgaben und Artikel lassen sich mit „Rückgängig“ zurückholen.", "Putzplan: Umschalter „Nach Fälligkeit / Nach Raum“.", "Heute: Karte mit Fortschrittsring und Konfetti, wenn alles erledigt ist. Dazu ein „+“ zum schnellen Hinzufügen von Aufgabe, Termin, Ausgabe oder Artikel.", "Kleine Verschönerungen: Symbole in leeren Listen, weichere Karten, neue Einträge gleiten ein."] },
    { v: 106, t: ["Bus!: Wenn jemand die Ziellinie erreicht, gibt es jetzt ein kleines Feuerwerk. 🎆"] },
    { v: 105, t: ["Putzplan: Beim Aufklappen steht nach „Zuletzt erledigt“ nur noch ein Punkt statt zwei."] },
    { v: 104, t: ["Putzplan: Ein Zahnrad in der Kopfzeile jeder Aufgabe öffnet direkt Bearbeiten und Löschen, die Aufgabe muss nicht mehr aufgeklappt werden. Der Knopf „Bonus-Punkte anbieten“ im aufgeklappten Bereich ist entfernt, das 🎁 in der Kopfzeile bleibt.", "Die Aufgabenzeilen sind kompakter: Die Knöpfe stehen nebeneinander statt untereinander."] },
    { v: 103, t: ["Neue Kategorie „Extras“ in den Einstellungen. Dort liegen jetzt die Adventskalender-Einstellungen, mit Jahresauswahl und Anzeige an/aus."] },
    { v: 102, t: ["Eine kleine Überraschung für den Dezember. 🎄"] },
    { v: 101, t: ["Angebote aus der Tauschbörse kommen jetzt als Brief: Umschlag mit roter Schleife antippen, Brief lesen, annehmen, ablehnen oder auf später verschieben. Der Anbieter bekommt eine Antwort."] },
    { v: 100, t: ["Neu: Tauschbörse im Putzplan. Mit dem 🎁 kannst du bei einer eigenen Aufgabe Bonus-Punkte für den anderen anbieten: höchstens 10 % deiner selbst erarbeiteten Punkte der letzten 30 Tage, höchstens 10 pro Aufgabe. Das Angebot gilt 7 Tage. In der Statistik steht, wer wie viel verschenkt hat."] },
    { v: 99, t: ["Der Balken im Putzplan zeigt jetzt die Punkte der letzten 30 Tage. Die Gesamtpunkte stehen weiter in der Statistik."] },
    { v: 98, t: ["Neuer Look: Oben in jedem Bereich sitzt jetzt ein Wellenband (im Tagebuch in Beere). Der Titel steht darauf."] },
    { v: 97, t: ["Zahlen zählen und Balken füllen sich jetzt etwas langsamer."] },
    { v: 96, t: ["Karten auf der Startseite sinken beim Drücken leicht ein."] },
    { v: 95, t: ["Kleine Animationen: Seiten blenden sanft ein, Fortschrittsbalken füllen sich, Zahlen zählen hoch, abgehakte Einkaufsartikel werden durchgestrichen und rutschen nach unten, neue Artikel gleiten ein, gelöschte klappen zu, Tagebuch-Auswahl „poppt“, der Bus rollt herein. Alles dezent und aus, wenn am Gerät „Bewegung reduzieren“ eingestellt ist."] },
    { v: 94, t: ["Putzplan: Beim Abhaken glitzert es kurz (in der Farbe der Person, bei „zusammen“ in beiden Farben). Bei eingestellter „Animationen reduzieren“ bleibt es aus."] },
    { v: 93, t: ["Das Zahnrad bei „Settings“ hat jetzt 6 statt 8 Zähne."] },
    { v: 92, t: ["„Mehr“-Menü: Der Bereich, in dem ihr gerade seid, ist jetzt grün hinterlegt – genauso wie in der unteren Leiste."] },
    { v: 91, t: ["Neue Symbole in den Leisten: Zahnrad für Settings, der Bus von der Seite, eine Liste für den Einkauf und Glitzer-Sterne für den Putzplan.", "Startseite: Unter der Begrüßung steht jetzt ein kurzer Spruch – mal Motivation, mal Weisheit, Witz oder Zitat – statt Fragen."] },
    { v: 90, t: ["Die Farben von F und C in der Überschrift funktionieren jetzt auch in der App (in Update 89 hatte ich sie nur auf der Anmeldeseite eingebaut).", "Startseite: Abwechslungsreichere Begrüßungen passend zu Tageszeit und Wochentag, mit Anspielungen auf Putzplan, Essen, Einkauf, Bus!, Tagebuch und Finanzen."] },
    { v: 89, t: ["Überschrift jeder Seite: Das F und das C zeigen jetzt die Farben, die ihr für euch ausgesucht habt."] },
    { v: 88, t: ["Einstellungen → Aussehen: Darstellung wählbar – „System“ (folgt dem Handy), „Hell“ oder „Dunkel“."] },
    { v: 87, t: ["„Mehr“-Menü: Die Zeile steigt jetzt mit einer kleinen Animation hinter der unteren Leiste auf, und eine schmale grüne Linie trennt die beiden Zeilen, solange das Menü offen ist."] },
    { v: 86, t: ["„Ausgaben“ heißt jetzt „Finanzen“.", "Neue Reihenfolge im „Mehr“-Menü (von links nach rechts): Settings, Bus!, Tagebuch, Einkauf, Finanzen – das Häufigste liegt rechts nah am Daumen."] },
    { v: 85, t: ["Im „Mehr“-Menü heißt das Bus-Rennen jetzt kurz „Bus!“."] },
    { v: 84, t: ["Das „Mehr“-Menü öffnet sich jetzt als schmale Zeile direkt über der unteren Leiste (gleiche Höhe), statt als große Fläche. „Einstellungen“ heißt im Menü kurz „Settings“."] },
    { v: 83, t: ["Tagebuch: wieder in den Beerenfarben des ursprünglichen Symptomtagebuchs (hell und dunkel)."] },
    { v: 82, t: ["Ausgaben: Zahlungen in der Zukunft sind jetzt möglich, z. B. Nebenkosten, die erst nächstes Jahr kommen. Sie erscheinen unter „Geplante Zahlungen“ und wandern automatisch ins passende Budget, sobald es dieses gibt.", "Startseite: Ein Tipp auf einen Termin öffnet ihn direkt im Kalender."] },
    { v: 81, t: ["Neu unter „Mehr“: Tagebuch. Beschwerden täglich von 0 bis 3 eintragen, Verlauf als farbige Tabelle, Text kopieren und alte Einträge importieren.", "Das Tagebuch funktioniert wie die anderen Bereiche: Einträge sind für F und C sichtbar und auf allen Geräten gleich. Einmalige SQL-Anpassung in Supabase nötig."] },
    { v: 80, t: ["Die App lädt jetzt keine Dateien mehr von fremden Servern: Die Supabase-Bibliothek liegt nun bei euch (js/vendor). Sicherheitsregel entsprechend verschärft.", "Die App startet auch dann, wenn ein fremder Server ausfällt."] },
    { v: 79, t: ["Die tägliche Erinnerung (Push) wurde wieder entfernt, weil ihr sie nicht nutzt.", "Mehr Sicherheit: Die Seite erlaubt jetzt keine Inline-Styles mehr (strengere Inhaltsrichtlinie).", "Aufgeräumt: ungenutzte Stile entfernt; der Offline-Zwischenspeicher hält pro Datei nur noch eine Version."] },
    { v: 78, t: ["Zurück-Taste des Handys: Sie führt jetzt zum vorherigen Bereich der App (z. B. zurück zum Putzplan) und wirft dich nicht mehr aus der App.", "Ausgaben: Tipp auf ein Stück im Kreisdiagramm (oder auf eine Kategorie in der Liste) öffnet die Kategorie und zeigt, welche Posten darunter fallen. „‹ Alle Kategorien“ führt zurück."] },
    { v: 77, t: ["Startseite: „überfällig“ und „heute“ kleben nicht mehr am rechten Rand."] },
    { v: 76, t: ["Kalender: „Woche“ ist jetzt ein Wochenraster mit Zeitstrahl links und Terminen als farbige Blöcke (F blau, C magenta, gemeinsam grün). Ganztägige und mehrtägige Termine stehen oben, die aktuelle Uhrzeit ist als orange Linie markiert.", "Tipp auf einen Block öffnet den Termin, Tipp auf eine freie Stelle legt dort einen neuen an.", "Die bisherige Tagesliste gibt es weiter unter „Liste“."] },
    { v: 75, t: ["Ausgaben: Pfeile ‹ › am Budget zum Wechseln zwischen vorherigem und nächstem Budget. Die obere Zeile ist weg, „+ Ausgabe“ ist farbig hervorgehoben.", "Ausgaben: Neue Statistik mit Kategorien oder Orten über die letzten Budget-Zeiträume.", "Kalender (Woche): Ein Tipp irgendwo auf die Kopfzeile eines vergangenen Tages klappt ihn auf oder zu.", "Bus-Rennen: „Regeln“ ist kleiner und klappt mit Pfeil auf.", "Einstellungen: Alle Karten sind klappbar.", "Über die App: Vollständiger Changelog."] },
    { v: 74, t: ["Neue Navigationsleiste mit 5 großen Feldern: Heute, Putzplan, Kalender, Essen und „Mehr“.", "Unter „Mehr“ findest du Einkauf, Ausgaben, Bus-Rennen und die neue Seite „Einstellungen“ (mit Konto, Farben, Daten, Erinnerung und Version)."] },
    { v: 73, t: ["Kalender: Termine lassen sich kopieren. Termin öffnen → „Kopieren“, dann Datum, Zeit oder Ort ändern und speichern. Bei Serien entsteht ein einzelner Termin."] },
    { v: 72, t: ["Neue Navigationsleiste unten mit Symbolen statt Menü-Knopf.", "Die Erinnerung um 8:00 Uhr ist jetzt ein kleines, eingeklapptes Feld unter „Einstellungen und Daten“."] },
    { v: 71, t: ["Neu: Tägliche Erinnerung um 8:00 Uhr mit den fälligen Aufgaben. Einschalten unter „Einstellungen und Daten“ → „Erinnerung um 8:00 Uhr“. Einmalige Einrichtung in Supabase nötig (siehe Anleitung Erinnerung)."] },
    { v: 70, t: ["Einkauf offline: Artikel hinzufügen, abhaken und löschen klappt auch ohne Netz. Die Änderungen werden gemerkt und automatisch gesendet, sobald wieder Verbindung da ist.", "Oben erscheint ein Hinweis, solange du offline bist oder Änderungen warten."] },
    { v: 69, t: ["Die App ist jetzt installierbar: In Chrome ⋮ → „App installieren“ wählen. Dann hat sie ein eigenes Icon und öffnet im Vollbild.", "Ohne Internet zeigt sie die zuletzt geladenen Daten an."] },
    { v: 68, t: ["Neu: Nach jedem Update zeigt ein Fenster, was sich geändert hat."] },
    { v: 67, t: ["Fehler behoben: Im Kochbuch stand beim Aufklappen eines Gerichts „null“."] },
    { v: 66, t: ["Kochbuch: Zu jedem Gericht kannst du jetzt ein Rezept speichern.", "Das Rezept bleibt versteckt, bis du „Rezept anzeigen“ drückst."] },
    { v: 65, t: ["Die App startet immer auf der Startseite.", "Einkauf: Wenn alles bei einem Laden abgehakt ist, fragt ein Fenster, ob du die Kosten ins Budget einträgst."] }
  ];
  if ("serviceWorker" in navigator && /^https:$|^http:$/.test(location.protocol) && location.hostname !== "") {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  }
  /* Ältere Updates (1–64), nachträglich nach Bereichen zusammengefasst */
  var HISTORY = [
    ["Grundlage und Sicherheit", ["Start als reine Web-App, später Umzug auf Supabase (EU) mit Login für F und C, Live-Abgleich und Zugriffsregeln.", "Sicherheits-Check (Update 63): Zugriff nur für Mitglieder, strenge Inhaltsrichtlinie (CSP), nur öffentlicher Schlüssel im Browser, toter Code entfernt.", "Export und Import der Daten, Beispieldaten, frei wählbare Farben für F und C."]],
    ["Putzplan", ["Aufgaben mit Zimmer, Wiederholung, Zuständigkeit (F, C, abwechselnd, egal) und Fälligkeit.", "Ansichten Heute, Plan und Statistik, Verlauf mit Rückgängig, schmalere Aufgabenfelder."]],
    ["Einkauf", ["Läden mit Gängen, Schnell-Hinzufügen mit Vorschlägen, Vorrat („immer da“), Chips zum Wieder-Hinzufügen.", "Bearbeiten-Modus für einzelne Einträge und Läden, Abfrage beim Verwenden von Vorrat."]],
    ["Kochbuch und Essensplan", ["Speisekarte mit Zeit, Aufwand und Labels (grün = muss, rot = ausschließen), Suche, Beilagen mit eigenem Label.", "Essensplan: Woche planen mit Würfel, gemerkte Filter je Wochentag und Mahlzeit, Tage klappbar mit grünem Kopf, M:/A:-Zeilen, getrennte Mahlzeiten für F und C.", "Zutaten der geplanten Woche gehen auf Wunsch direkt auf die Einkaufsliste (auch alle auf einmal abhaken)."]],
    ["Kalender", ["Monats- und Wochenansicht, Termine mit Person, Zeit, Ort, Notiz und Wiederholung, Import und Export (.ics)."]],
    ["Finanzen", ["Budgets mit Zeitraum und automatischer Wiederholung, Kategorien mit Diagramm, wiederkehrende Ausgaben, klappbarer Verlauf."]],
    ["Bus-Rennen", ["Spiel zum Bus-Zählen mit Punkten und Regeln, Auspuff-Animation beim Vorrücken, Explosion bei Flaschen-Fehlern."]]
  ];
  function renderChangelogFull() {
    var box = $("chlog"); if (!box) return;
    box.replaceChildren();
    CHANGELOG.forEach(function (c) {
      var ul = h("ul", { class: "newslist" });
      c.t.forEach(function (x) { ul.append(h("li", null, x)); });
      box.append(h("p", { class: "newsver" }, "Update " + c.v), ul);
    });
    box.append(h("p", { class: "newsver" }, "Frühere Updates (1–64), zusammengefasst"));
    HISTORY.forEach(function (g) {
      var ul = h("ul", { class: "newslist" });
      g[1].forEach(function (x) { ul.append(h("li", null, x)); });
      box.append(h("p", { class: "chgrp" }, g[0]), ul);
    });
    box.append(h("p", { class: "meta" }, "Die Beschreibung der frühen Updates ist nachträglich zusammengestellt, deshalb ohne einzelne Nummern."));
  }
  function showChangelog(force) {
    var cur = CHANGELOG[0].v, seen = parseInt(lsGet("pp-seenver"), 10);
    if ((seen === cur && !force) || document.getElementById("newsbox")) return;
    var list = force ? CHANGELOG.slice(0, 5) : CHANGELOG.filter(function (c) { return isNaN(seen) ? c.v === cur : c.v > seen; });
    if (!list.length) { lsSet("pp-seenver", String(cur)); return; }
    var close = function () { lsSet("pp-seenver", String(cur)); var m = document.getElementById("newsbox"); if (m) m.remove(); document.removeEventListener("keydown", onKey); setTimeout(checkPost, 400); };
    var onKey = function (e) { if (e.key === "Escape") close(); };
    var dlg = h("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-labelledby": "newsbox-t" }, h("h2", { id: "newsbox-t" }, "Was ist neu?"));
    list.forEach(function (c) {
      var ul = h("ul", { class: "newslist" });
      c.t.forEach(function (x) { ul.append(h("li", null, x)); });
      dlg.append(h("p", { class: "newsver" }, "Update " + c.v), ul);
    });
    var ok = h("button", { class: "primary", type: "button", onclick: close }, "Verstanden");
    dlg.append(h("div", { class: "row" }, ok));
    var back = h("div", { class: "modalback", id: "newsbox", onclick: function (e) { if (e.target === back) close(); } }, dlg);
    document.body.append(back);
    document.addEventListener("keydown", onKey);
    ok.focus();
  }
  function delItem(it) {
    if (!db) return;
    var saved = Object.assign({}, it); delete saved.id;
    db.doc("shop/" + it.id).delete().then(function () {
      toast("„" + it.name + "“ entfernt.", "Rückgängig", function () { db.doc("shop/" + it.id).set(saved).catch(writeFail); });
    }).catch(writeFail);
  }
  function addItems(text) {
    if (!db || !curStore) { toast("Keine Verbindung zum Speicher. Bitte lade die Seite neu und melde dich an."); return; }
    var seen = {};
    text.replace(/(\d),(\d)/g, "$1\u0001$2").split(",").map(function (s) { return s.replace(/\u0001/g, ",").trim(); }).filter(Boolean).forEach(function (n) {
      var key = n.toLowerCase();
      if (seen[key]) return;
      seen[key] = true;
      if (putMulti(curStore, n, undefined, alsoIds()) === "dup") toast("„" + parseItem(n).name + "“ steht schon auf der Liste.");
    });
  }
  function alsoIds() {
    var ids = Object.keys(alsoSel).filter(function (k) { return alsoSel[k] && storeName(k) && k !== curStore; });
    alsoSel = {};
    return ids.length ? ids : undefined;
  }
  function addStore(name) {
    name = name.trim();
    if (!name) return;
    if (!db) { toast("Keine Verbindung zum Speicher. Bitte lade die Seite neu und melde dich an."); return; }
    var dup = (stores || []).filter(function (s) { return String(s.name).toLowerCase() === name.toLowerCase(); })[0];
    if (dup) { curStore = dup.id; lsSet("pp-store", dup.id); addingStore = false; $("newstore").value = ""; renderShop(); return; }
    db.collection("stores").add({ name: name, at: Date.now() }).then(function (ref) {
      curStore = ref.id; lsSet("pp-store", ref.id); addingStore = false; $("newstore").value = ""; renderShop();
    }).catch(writeFail);
  }
  function removeStore(st) {
    confirmStoreDel = false;
    var chain = Promise.resolve();
    items.filter(function (i) { return i.store === st.id; }).forEach(function (i) {
      chain = chain.then(function () { return db.doc("shop/" + i.id).delete(); });
    });
    chain.then(function () { return db.doc("stores/" + st.id).delete(); }).then(function () {
      curStore = null; toast("„" + st.name + "“ wurde entfernt.");
    }).catch(writeFail);
  }

  function siblings(it) { return it.grp ? items.filter(function (i) { return i.grp === it.grp && i.id !== it.id && storeName(i.store); }) : []; }
  function alsoLabel(it) {
    var names = siblings(it).filter(function (i) { return !i.done; }).map(function (i) { return storeName(i.store); });
    return names.length ? h("span", { class: "also" }, " · auch " + names.join(", ")) : null;
  }
  function editItemRow(it, chk) {
    var q = h("input", { type: "text", maxlength: "20", placeholder: "Menge", value: it.qty || "", "aria-label": "Menge" });
    var n = h("input", { type: "text", maxlength: "80", value: it.name, "aria-label": "Artikel", required: true });
    var a = h("select", { "aria-label": "Gang im Laden" });
    aislesFor(it.store).forEach(function (x) { a.append(h("option", { value: x, selected: x === aisleOf(it) }, x)); });
    var sib = siblings(it), want = {};
    sib.forEach(function (i) { want[i.store] = true; });
    var others = (stores || []).filter(function (x) { return x.id !== it.store; });
    var alsoBox = null;
    if (others.length) {
      alsoBox = h("div", { class: "bought" });
      others.forEach(function (x) {
        var b = h("button", { class: "bchip" + (want[x.id] ? " sel" : ""), type: "button", "aria-pressed": String(!!want[x.id]), onclick: function () {
          want[x.id] = !want[x.id]; b.classList.toggle("sel", !!want[x.id]); b.setAttribute("aria-pressed", String(!!want[x.id]));
        } }, x.name);
        alsoBox.append(b);
      });
    }
    var save = function () {
      var name = n.value.trim();
      if (!name) { toast("Der Artikel braucht einen Namen."); return; }
      var qty = q.value.trim(), aisle = a.value;
      var wantIds = others.filter(function (x) { return want[x.id]; }).map(function (x) { return x.id; });
      var grp = wantIds.length ? (it.grp || newGrp()) : "";
      var upd = { name: name, qty: qty, aisle: aisle, grp: grp };
      db.doc("shop/" + it.id).update(upd).then(function () {
        sib.forEach(function (i) {
          if (wantIds.indexOf(i.store) >= 0) db.doc("shop/" + i.id).update({ name: name, qty: qty, aisle: aisle, grp: grp }).catch(writeFail);
          else db.doc("shop/" + i.id).update({ grp: "" }).catch(writeFail);
        });
        wantIds.forEach(function (sid) {
          if (sib.some(function (i) { return i.store === sid; })) return;
          var ex = items.filter(function (i) { return i.store === sid && String(i.name).toLowerCase() === name.toLowerCase(); })[0];
          if (ex) db.doc("shop/" + ex.id).update({ grp: grp, done: false, at: Date.now() }).catch(writeFail);
          else db.collection("shop").add({ store: sid, name: name, qty: qty, aisle: aisle, done: false, grp: grp, by: me || "", at: Date.now() }).catch(writeFail);
        });
        var st = (stores || []).filter(function (x) { return x.id === it.store; })[0];
        if (st && Array.isArray(st.hist) && aisle !== aisleOf(it)) {
          var key = name.toLowerCase();
          var hist = st.hist.map(function (x) { return String(x.n).toLowerCase() === key ? Object.assign({}, x, { a: aisle }) : x; });
          db.doc("stores/" + st.id).update({ hist: hist }).catch(function () {});
        }
        editItemId = null; renderShop();
      }).catch(writeFail);
    };
    var li = h("li", { class: "editrow" }, chk,
      h("form", { class: "itemedit", onsubmit: function (e) { e.preventDefault(); save(); } },
        h("div", { class: "qn" }, q, n), a,
        alsoBox ? h("div", { class: "alsobox" }, h("span", { class: "hint" }, "Steht auch auf der Liste von:"), alsoBox) : null,
        h("div", { class: "row" },
          h("button", { class: "primary", type: "submit" }, "Speichern"),
          h("button", { class: "linkbtn", type: "button", onclick: function () { editItemId = null; renderShop(); } }, "Abbrechen"))));
    return li;
  }

  /* Einkauf: Darstellung */
  function shopCount(id) { var n = 0; items.forEach(function (i) { if (i.store === id && !i.done) n++; }); return n; }
  /* Suchleiste: Vorschläge bekannter Artikel; "Auch kaufbar bei" nur bei neuem Artikel */
  function updateQuick() {
    var qf = $("quickform"), ar = $("alsorow"), sg = $("quicksugg");
    ar.replaceChildren(); sg.replaceChildren();
    if (qf.hidden || !curStore) { ar.hidden = true; return; }
    var raw = $("quickname").value, cut = raw.lastIndexOf(","), prefix = cut >= 0 ? raw.slice(0, cut + 1) + " " : "";
    var q = parseItem(raw.slice(cut + 1)).name.toLowerCase();
    if (q) {
      var openKeys = {};
      items.forEach(function (i) { if (i.store === curStore && !i.done) openKeys[String(i.name).toLowerCase()] = true; });
      var res = ingCatalog().filter(function (c) { var l = c.name.toLowerCase(); return l.indexOf(q) >= 0 && !openKeys[l]; });
      res.sort(function (x, y) {
        var xs = x.name.toLowerCase().indexOf(q) === 0 ? 0 : 1, ys = y.name.toLowerCase().indexOf(q) === 0 ? 0 : 1;
        return xs - ys || y.w - x.w || x.name.localeCompare(y.name, "de");
      });
      res.slice(0, 8).forEach(function (c) {
        sg.append(h("button", { class: "bchip", type: "button", onmousedown: function (e) { e.preventDefault(); }, onclick: function () {
          addItems(prefix + c.name); $("quickname").value = ""; updateQuick();
        } }, c.name));
      });
    }
    if (alsoFor !== curStore) { alsoSel = {}; alsoFor = curStore; }
    var otherSt = sortedStores().filter(function (x) { return x.id !== curStore; });
    ar.hidden = !q || !otherSt.length;
    if (!ar.hidden) {
      ar.append(h("span", { class: "hint" }, "Neu: auch kaufbar bei:"));
      otherSt.forEach(function (x) {
        var b = h("button", { class: "bchip" + (alsoSel[x.id] ? " sel" : ""), type: "button", "aria-pressed": String(!!alsoSel[x.id]), onclick: function () {
          alsoSel[x.id] = !alsoSel[x.id]; b.classList.toggle("sel", !!alsoSel[x.id]); b.setAttribute("aria-pressed", String(!!alsoSel[x.id]));
        } }, x.name);
        ar.append(b);
      });
    }
  }
  function renderShop() {
    var prevSeen = shopSeen, nowSeen = {};
    (items || []).forEach(function (i) { nowSeen[i.id] = 1; });
    shopSeen = nowSeen;
    var head = $("shophead"), bar = $("stores"), body = $("shopbody");
    bar.replaceChildren(); body.replaceChildren();
    if (stores === null) { head.textContent = "Einkaufsliste wird geladen …"; $("quickform").hidden = true; $("storeform").hidden = true; return; }
    var list = stores.slice().sort(function (a, b) { return (a.at || 0) - (b.at || 0) || String(a.name).localeCompare(String(b.name), "de"); });
    if (!list.some(function (s) { return s.id === curStore; })) curStore = list.length ? list[0].id : null;
    var st = list.filter(function (s) { return s.id === curStore; })[0] || null;
    var openAll = items.filter(function (i) { return !i.done; }).length;
    head.textContent = !items.length ? "Noch nichts auf der Liste." : openAll === 0 ? "Alles eingekauft." : openAll === 1 ? "1 Artikel steht auf der Liste." : openAll + " Artikel stehen auf der Liste.";

    list.forEach(function (s) {
      bar.append(h("button", { class: "store", type: "button", "aria-pressed": String(s.id === curStore), onclick: function () {
        curStore = s.id; lsSet("pp-store", s.id); addingStore = false; confirmStoreDel = false; renderShop();
      } }, s.name, h("span", { class: "cnt" }, String(shopCount(s.id)))));
    });
    bar.append(h("button", { class: "store add", type: "button", onclick: function () { addingStore = true; renderShop(); $("newstore").focus(); } }, "+ Laden"));

    var showStoreForm = addingStore || !st;
    $("storeform").hidden = !showStoreForm;
    $("storecancel").hidden = !st;
    $("storetitle").textContent = st ? "Neuer Laden" : "Euren ersten Laden anlegen";
    $("quickform").hidden = !st || showStoreForm;
    $("quickname").placeholder = st ? "Artikel suchen oder neu hinzufügen …" : "Artikel hinzufügen …";

    if (alsoFor !== curStore) { alsoSel = {}; alsoFor = curStore; }
    updateQuick();

    if (dbMissing) {
      body.append(h("div", { class: "banner" }, h("p", null, connText())));
      return;
    }
    if (!st) return;

    if (aisleEdit && aisleEditFor !== st.id) aisleEdit = null;
    if (aisleEdit) { body.append(aisleEditor(st)); return; }
    var mine = items.filter(function (i) { return i.store === st.id; });
    var open = mine.filter(function (i) { return !i.done; }).sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
    var openKeys = {}; open.forEach(function (i) { openKeys[String(i.name).toLowerCase()] = true; });
    var favs = (Array.isArray(st.hist) ? st.hist : []).filter(function (x) { return x && x.n && !openKeys[String(x.n).toLowerCase()]; }).slice(0, 30);
    /* Chips nach Gang im Markt gruppieren (Apfel unter Obst & Gemüse) */
    var chipsByAisle = function (entries, cls) {
      var wrap = h("div", { class: cls || "aislechips" });
      aislesShown(st.id).forEach(function (ai) {
        var part = entries.filter(function (e) { return e.aisle === ai; });
        if (!part.length) return;
        wrap.append(h("p", { class: "slabel2" }, ai));
        var row = h("div", { class: "bought" });
        part.forEach(function (e) {
          if (!doneEdit || !e.edit) { row.append(h("button", { class: "bchip", type: "button", onclick: e.go }, e.name)); return; }
          if (chipEdit && chipEdit.key === e.key) { row.append(e.form()); return; }
          row.append(h("span", { class: "bchip editchip" },
            h("button", { class: "nmbtn", type: "button", "aria-label": "Bearbeiten: " + e.name, onclick: function () { chipEdit = { key: e.key }; renderShop(); } }, e.name),
            h("button", { class: "x", type: "button", "aria-label": e.name + " entfernen", onclick: function () { chipEdit = null; e.del(); } }, "×")));
        });
        wrap.append(row);
      });
      return wrap;
    };
    var chipForm = function (name, withAisle, aisle0, onSave) {
      var n = h("input", { type: "text", maxlength: "60", value: name, "aria-label": "Name", required: true });
      var a = null;
      if (withAisle) { a = h("select", { "aria-label": "Gang im Laden" }); aislesFor(st.id).forEach(function (x) { a.append(h("option", { value: x, selected: x === aisle0 }, x)); }); }
      var save = function () { var v = n.value.trim(); if (!v) { toast("Es braucht einen Namen."); return; } chipEdit = null; onSave(v, a ? a.value : ""); renderShop(); };
      n.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); save(); } });
      var f = h("div", { class: "chipform" }, n);
      var bt = h("div", { class: "btns" }, h("button", { class: "linkbtn", type: "button", onclick: save }, "Speichern"), h("button", { class: "linkbtn", type: "button", onclick: function () { chipEdit = null; renderShop(); } }, "Abbrechen"));
      if (a) f.append(a); else f.append(h("span"));
      f.append(bt);
      return f;
    };
    /* Vorrat: alles, was im Kochbuch als "Immer da" markiert ist; hier die Dinge dieses Ladens */
    var stockBy = {};
    (recipes || []).forEach(function (r) { (r.ingredients || []).forEach(function (g) {
      if (kindOf(g) !== "stock") return;
      var sid = resolveStore(g.store), nm0 = parseItem(g.name).name, k0 = nm0.toLowerCase();
      if (!nm0 || !sid) return;
      var m = stockBy[sid] = stockBy[sid] || { seen: {}, list: [] };
      if (!m.seen[k0]) { m.seen[k0] = true; m.list.push(nm0); }
    }); });
    var stockList = ((stockBy[st.id] || {}).list || []).slice().sort(function (p, q) { return p.localeCompare(q, "de"); });
    var stockFree = stockList.filter(function (n) { return !openKeys[n.toLowerCase()]; });
    var otherStock = Object.keys(stockBy).filter(function (sid) { return sid !== st.id && storeName(sid); }).map(function (sid) { return storeName(sid) + " (" + stockBy[sid].list.length + ")"; });
    var hasStock = stockList.length > 0 || otherStock.length > 0;
    var favEl = null, stockEl = null;
    if (favs.length) {
      favEl = chipsByAisle(favs.map(function (x) { return { name: x.n, aisle: normAisle(st.id, x.a, x.n), go: function () { putMulti(st.id, x.n, x.a); },
        key: "fav:" + x.n, edit: true,
        del: function () { histChange(st.id, x.n, ""); },
        form: function () { return chipForm(x.n, true, normAisle(st.id, x.a, x.n), function (v, ai) { histChange(st.id, x.n, v, ai); }); } }; }), "aislechips favrow");
    }
    if (hasStock) {
      stockEl = h("details", { class: "stockbox" }, h("summary", null, "Vorrat", h("span", { class: "n" }, String(stockFree.length))));
      stockEl.open = doneEdit || lsGet("pp-stockopen") === "1";
      stockEl.addEventListener("toggle", function () { if (!doneEdit) lsSet("pp-stockopen", stockEl.open ? "1" : "0"); });
      if (stockFree.length) {
        stockEl.append(chipsByAisle(stockFree.map(function (n) { return { name: n, aisle: normAisle(st.id, "", n), go: function () { putMulti(st.id, n); },
          key: "stock:" + n, edit: true,
          del: function () { stockChange(n, ""); toast("„" + n + "“ ist nicht mehr als „Immer da“ markiert."); },
          form: function () { return chipForm(n, false, "", function (v) { stockChange(n, v); }); } }; })));
      } else if (stockList.length) stockEl.append(h("p", { class: "hint" }, "Alles aus dem Vorrat steht schon auf der Liste."));
      else stockEl.append(h("p", { class: "hint" }, "Für " + st.name + " ist im Kochbuch nichts als „Immer da“ eingetragen."));
      if (otherStock.length) stockEl.append(h("p", { class: "hint" }, "Mehr Vorrat bei: " + otherStock.join(", ") + "."));
    }
    var done = mine.filter(function (i) { return i.done; }).sort(function (a, b) { return (b.doneAt || 0) - (a.doneAt || 0); });

    if (!open.length) {
      body.append(h("div", { class: "empty" },
        h("b", null, mine.length ? "Alles für " + st.name + " eingekauft" : "Noch nichts für " + st.name),
        h("span", null, mine.length ? "Tippe unten auf einen Artikel, um ihn wieder auf die Liste zu setzen." : "Schreib oben den ersten Artikel hinein. Mehrere gehen mit Komma: Milch, Brot, Butter.")));
      body.append(h("div", { class: "row" }, h("button", { class: "linkbtn", type: "button", onclick: function () { startAisleEdit(st); renderShop(); } }, "Gänge bearbeiten")));
    } else {
      var sortRow = h("div", { class: "row" }, h("button", { class: "linkbtn", type: "button", onclick: function () { aisleSort = !aisleSort; lsSet("pp-aisle", aisleSort ? "on" : "off"); renderShop(); } }, aisleSort ? "Sortiert nach Gang im Laden · ändern" : "Sortiert nach Hinzufügen · ändern"));
      sortRow.append(h("button", { class: "linkbtn", type: "button", onclick: function () { startAisleEdit(st); renderShop(); } }, "Gänge bearbeiten"));
      body.append(sortRow);
      var mkRow = function (it) {
        var chk = h("button", { class: "check", type: "button", "aria-label": "Gekauft: " + it.name, onclick: function () {
          var li = chk.parentNode;
          if (reducedMotion() || !li || li.classList.contains("ticking")) { setDone(it, true); maybeAskBudget(it); return; }
          li.classList.add("ticking"); shopJustDone[it.id] = 1;
          setTimeout(function () { setDone(it, true); maybeAskBudget(it); }, 280);
          setTimeout(function () { delete shopJustDone[it.id]; }, 2500);
        } });
        chk.innerHTML = CHECK;
        if (editItemId === it.id) return editItemRow(it, chk);
        return h("li", { class: prevSeen && !prevSeen[it.id] ? "glidein" : "" }, chk,
          h("button", { class: "nm nmbtn", type: "button", "aria-label": "Bearbeiten: " + it.name, onclick: function () { editItemId = it.id; renderShop(); } },
            it.qty ? h("b", { class: "qty" }, it.qty + " ") : null, it.name, alsoLabel(it)),
          h("button", { class: "x", type: "button", "aria-label": it.name + " von der Liste entfernen", onclick: function () { delItem(it); } }, "×"));
      };
      if (aisleSort) {
        aislesShown(st.id).forEach(function (a) {
          var part = open.filter(function (i) { return aisleOf(i) === a; });
          if (!part.length) return;
          var ul2 = h("ul", { class: "items" });
          part.forEach(function (it) { ul2.append(mkRow(it)); });
          body.append(h("section", { class: "group" }, h("h2", null, a, h("span", { class: "n" }, String(part.length))), ul2));
        });
      } else {
        var ul = h("ul", { class: "items" });
        open.forEach(function (it) { ul.append(mkRow(it)); });
        body.append(ul);
      }
    }

    if (true) {
      body.append(h("div", { class: "shopeditrow" }, h("button", { class: "linkbtn", type: "button", onclick: function () { askBudget(st.id); } }, "Ausgabe eintragen"), (favEl || stockEl) ? h("button", { class: "linkbtn", type: "button", onclick: function () { doneEdit = !doneEdit; editItemId = null; chipEdit = null; renderShop(); } }, doneEdit ? "Fertig" : "Einzelne bearbeiten") : null));
    }
    if (done.length || favEl) {
      var chips = null;
      if (!done.length) chips = null;
      else if (doneEdit) {
        chips = h("ul", { class: "items" });
        done.forEach(function (it) {
          var chk = h("button", { class: "check", type: "button", "aria-label": "Wieder auf die Liste: " + it.name, title: "Wieder auf die Liste", onclick: function () { setDone(it, false); } });
          chk.innerHTML = CHECK;
          if (editItemId === it.id) { chips.append(editItemRow(it, chk)); return; }
          chips.append(h("li", null, chk,
            h("button", { class: "nm nmbtn", type: "button", "aria-label": "Bearbeiten: " + it.name, onclick: function () { editItemId = it.id; renderShop(); } },
              it.qty ? h("b", { class: "qty" }, it.qty + " ") : null, it.name, alsoLabel(it)),
            h("button", { class: "x", type: "button", "aria-label": it.name + " löschen", onclick: function () { delItem(it); } }, "×")));
        });
      } else {
        chips = h("div", { class: "bought" });
        done.forEach(function (it) { chips.append(h("button", { class: "bchip" + (shopJustDone[it.id] ? " arrive" : ""), type: "button", onclick: function () { setDone(it, false); } }, it.name)); });
      }
      body.append(h("section", { class: "group" },
        done.length ? h("h2", null, "Schon gekauft", h("span", { class: "n" }, String(done.length))) : h("h2", null, "Oft gekauft"),
        favEl && done.length ? h("p", { class: "slabel2" }, "Oft gekauft") : null, favEl,
        favEl && done.length ? h("p", { class: "slabel2" }, "Heute gekauft") : null,
        chips));
    }
    if (stockEl) body.append(stockEl);

    var delRow = h("div", { class: "row" });
    if (confirmStoreDel) {
      delRow.append(
        h("button", { class: "linkbtn danger", type: "button", onclick: function () { removeStore(st); } }, "Ja, " + st.name + " samt Liste löschen"),
        h("button", { class: "linkbtn", type: "button", onclick: function () { confirmStoreDel = false; renderShop(); } }, "Abbrechen"));
    } else {
      delRow.append(h("button", { class: "linkbtn", type: "button", onclick: function () { confirmStoreDel = true; renderShop(); } }, "Laden entfernen"));
    }
    body.append(delRow);
  }

  /* Gemeinsame Helfer für Läden und Einkaufsliste */
  function sortedStores() { return (stores || []).slice().sort(function (a, b) { return (a.at || 0) - (b.at || 0) || String(a.name).localeCompare(String(b.name), "de"); }); }
  function storeName(id) { var s = (stores || []).filter(function (x) { return x.id === id; })[0]; return s ? s.name : ""; }
  function resolveStore(id) { if (id && storeName(id)) return id; var l = sortedStores(); return l.length ? l[0].id : ""; }
  function newGrp() { return "g" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function putMulti(storeId, rawName, aisleHint, also) {
    var name = parseItem(rawName).name, key = name.toLowerCase();
    if (!also) {
      var st = (stores || []).filter(function (x) { return x.id === storeId; })[0];
      var e = st && Array.isArray(st.hist) ? st.hist.filter(function (x) { return String(x.n).toLowerCase() === key; })[0] : null;
      also = e && Array.isArray(e.o) ? e.o : [];
    }
    var targets = [];
    also.forEach(function (id) { if (id !== storeId && storeName(id) && targets.indexOf(id) < 0) targets.push(id); });
    if (!targets.length) return putOnList(storeId, rawName, aisleHint);
    var grp = newGrp();
    var res = putOnList(storeId, rawName, aisleHint, grp);
    targets.forEach(function (id) { putOnList(id, rawName, aisleHint, grp); });
    return res;
  }
  function putOnList(storeId, rawName, aisleHint, grp) {
    var pi = parseItem(rawName), name = pi.name, qty = pi.qty;
    var key = name.toLowerCase();
    var ex = items.filter(function (i) { return i.store === storeId && String(i.name).toLowerCase() === key; })[0];
    if (ex && ex.done) {
      var upd0 = { done: false, at: Date.now(), by: me || "", qty: qty };
      if (grp) upd0.grp = grp;
      db.doc("shop/" + ex.id).update(upd0).catch(writeFail);
      return "back";
    }
    if (ex) {
      var sum = qty && ex.qty ? qtyAdd(ex.qty, qty) : null;
      var upd1 = sum ? { qty: sum } : {};
      if (grp) upd1.grp = grp;
      if (sum || grp) { db.doc("shop/" + ex.id).update(upd1).catch(writeFail); return sum ? "merged" : "dup"; }
      return "dup";
    }
    var doc = { store: storeId, name: name, qty: qty, aisle: normAisle(storeId, aisleHint, name), done: false, by: me || "", at: Date.now() };
    if (grp) doc.grp = grp;
    db.collection("shop").add(doc).catch(writeFail);
    return "added";
  }
  /* Zutaten-Katalog: gespeicherte Namen, Gerichte, Einkaufslisten und Einkaufsverlauf */
  var catalogSaved = [];
  function ingCatalog() {
    var map = {}, order = [];
    function add(name, store, w) {
      var n = parseItem(name).name; if (!n) return;
      var k = n.toLowerCase();
      if (!map[k]) { map[k] = { name: n, store: "", w: 0 }; order.push(k); }
      if (!map[k].store && store && storeName(store)) map[k].store = store;
      map[k].w += w;
    }
    catalogSaved.forEach(function (c) { add(c.n, c.s, 1); });
    (recipes || []).forEach(function (r) { (r.ingredients || []).forEach(function (g) { add(g.name, g.store, 2); }); });
    (stores || []).forEach(function (s) { (Array.isArray(s.hist) ? s.hist : []).forEach(function (x) { if (x && x.n) add(x.n, s.id, 1 + Math.min(5, x.c || 0)); }); });
    (items || []).forEach(function (i) { add(i.name, i.store, 1); });
    return order.map(function (k) { return map[k]; });
  }
  function ingSuggest(text) {
    var pi = parseItem(text), q = pi.name.toLowerCase();
    if (q.length < 1) return [];
    var res = ingCatalog().filter(function (c) { var l = c.name.toLowerCase(); return l !== q && l.indexOf(q) >= 0; });
    res.sort(function (x, y) {
      var xs = x.name.toLowerCase().indexOf(q) === 0 ? 0 : 1, ys = y.name.toLowerCase().indexOf(q) === 0 ? 0 : 1;
      return xs - ys || y.w - x.w || x.name.localeCompare(y.name, "de");
    });
    return res.slice(0, 6);
  }
  function rememberIngs(ings) {
    if (!db) return;
    var have = {}; catalogSaved.forEach(function (c) { have[String(c.n).toLowerCase()] = true; });
    var add = [];
    ings.forEach(function (g) {
      var n = parseItem(g.name).name, k = n.toLowerCase();
      if (!n || have[k]) return;
      have[k] = true; add.push({ n: n.slice(0, 60), s: g.store || "" });
    });
    if (!add.length) return;
    var list = catalogSaved.concat(add).slice(-400);
    catalogSaved = list;
    db.doc("plan/_catalog").set({ list: list, at: Date.now() }).catch(function () {});
  }
  function guessStore(name) {
    var key = String(name).trim().toLowerCase();
    if (!key) return "";
    var found = "";
    (recipes || []).forEach(function (r) { (r.ingredients || []).forEach(function (g) { if (!found && String(g.name).toLowerCase() === key && storeName(g.store)) found = g.store; }); });
    if (!found) items.forEach(function (i) { if (!found && String(i.name).toLowerCase() === key && storeName(i.store)) found = i.store; });
    return found;
  }

  /* Kochbuch: Ablauf */
  function setCookMode(m) {
    cookMode = m;
    $("cooklist").hidden = m !== "list";
    $("cookpanel").hidden = m !== "pantry";
    $("recform").hidden = m !== "edit";
    try { window.scrollTo(0, 0); } catch (e) {}
  }
  var EFFORT_NAMES = ["", "sehr leicht", "leicht", "mittel", "aufwendig", "sehr aufwendig"];
  var TIME_CATS = [
    { label: "unter 15 Min", short: "< 15 Min", rep: 10, max: 14 },
    { label: "15 bis 30 Min", short: "15–30 Min", rep: 25, max: 30 },
    { label: "30 bis 60 Min", short: "30–60 Min", rep: 45, max: 60 },
    { label: "60 bis 90 Min", short: "60–90 Min", rep: 75, max: 90 },
    { label: "über 90 Min", short: "90+ Min", rep: 120, max: 99999 }
  ];
  /* Gibt 0 für "keine Angabe" zurück, sonst 1 bis 5 */
  function timeCat(m) {
    m = Math.round(Number(m));
    if (!(m >= 1)) return 0;
    for (var i = 0; i < TIME_CATS.length; i++) if (m <= TIME_CATS[i].max) return i + 1;
    return TIME_CATS.length;
  }
  /* Zeit-Skala 1 bis 5 mit kleinen Uhren, wie beim Aufwand */
  function clockEl(m) {
    var c = timeCat(m);
    if (!c) return null;
    var scale = h("span", { class: "clocks", "aria-hidden": "true" });
    for (var i = 1; i <= TIME_CATS.length; i++) scale.append(h("span", { class: i <= c ? "on" : "off" }, "🕐"));
    return h("div", { class: "dclock", role: "img", "aria-label": "Zeit " + c + " von 5, " + TIME_CATS[c - 1].label, title: TIME_CATS[c - 1].label },
      h("span", { class: "zl" }, "Zeit"), scale);
  }
  /* Bedienbare Skala: 5 Symbole, Tippen auf n wählt n, nochmal Tippen löscht */
  function scaleInput(icon, val, aria, onpick) {
    var wrap = h("span", { class: "scale", role: "group", "aria-label": aria });
    for (var i = 1; i <= 5; i++) (function (n) {
      wrap.append(h("button", { class: "sc" + (n <= val ? " on" : ""), type: "button", "aria-pressed": String(n === val), "aria-label": aria + ": " + n + " von 5", onclick: function () { onpick(n === val ? 0 : n); } }, icon));
    })(i);
    return wrap;
  }
  function boltEl(n) {
    n = Math.round(Number(n));
    if (!(n >= 1 && n <= 5)) return null;
    var scale = h("span", { class: "clocks", "aria-hidden": "true" });
    for (var i = 1; i <= 5; i++) scale.append(h("span", { class: i <= n ? "on" : "off" }, "⚡"));
    return h("div", { class: "dclock", role: "img", "aria-label": "Aufwand " + n + " von 5, " + EFFORT_NAMES[n], title: EFFORT_NAMES[n] }, h("span", { class: "zl" }, "Aufwand"), scale);
  }
  function miniScales(r) {
    if (!r) return null;
    var e = Math.round(Number(r.effort)), c = timeCat(r.minutes);
    if (!(e >= 1 && e <= 5) && !c) return null;
    var w = h("span", { class: "mini", role: "img", "aria-label": (e >= 1 ? "Aufwand " + e + " von 5" : "") + (e >= 1 && c ? ", " : "") + (c ? "Zeit " + c + " von 5" : "") });
    if (e >= 1 && e <= 5) w.append(h("span", { "aria-hidden": "true" }, new Array(e + 1).join("⚡")));
    if (c) w.append(h("span", { "aria-hidden": "true" }, new Array(c + 1).join("🕐")));
    return w;
  }
  function labelsOf(r) { return (Array.isArray(r.labels) ? r.labels : []).map(function (id) { return labelDefs.filter(function (l) { return l.id === id; })[0]; }).filter(Boolean); }
  function labelsEl(r) {
    var ls = labelsOf(r);
    if (!ls.length) return null;
    var box = h("span", { class: "dlabels" });
    ls.forEach(function (l) { box.append(h("span", { class: "dlabel", role: "img", "aria-label": l.name, title: l.name }, l.emoji)); });
    return box;
  }
  var KIND_NAMES = { "": "Zutat", opt: "Optional (Topping, Extra)", stock: "Immer da (Gewürz, Vorrat)" };
  function kindOf(g) { return g && (g.k === "opt" || g.k === "stock") ? g.k : ""; }
  function mainIngs(r) { return (r.ingredients || []).filter(function (g) { return !kindOf(g); }); }
  function extraIngs(r) { return (r.ingredients || []).filter(function (g) { return kindOf(g); }); }
  function ingLine(r) {
    var m = mainIngs(r).map(function (g) { return g.name; }).join(" · "), x = extraIngs(r).map(function (g) { return g.name; }).join(", ");
    return (m || (x ? "" : "")) + (x ? (m ? " · " : "") + "optional/Vorrat: " + x : "");
  }
  function dishEl(r) {
    var on = !!picked[r.id], isOpen = !!openDish[r.id];
    var ings = mainIngs(r), nExtra = extraIngs(r).length;
    var pick = h("button", { class: "pick", type: "button", "aria-pressed": String(on), "aria-label": (on ? "Abwählen: " : "Auswählen: ") + r.name, onclick: function () {
      if (picked[r.id]) delete picked[r.id]; else picked[r.id] = true;
      renderCook();
    } });
    pick.innerHTML = CHECK;
    var title = h("button", { class: "dname dtitle", type: "button", "aria-expanded": String(isOpen), onclick: function () { if (openDish[r.id]) delete openDish[r.id]; else openDish[r.id] = true; renderCook(); } }, r.name);
    var body = h("div", { class: "dbody" },
      h("div", { class: "dishhead" }, title, labelsEl(r)),
      boltEl(r.effort), clockEl(r.minutes));
    if (isOpen) {
      body.append.apply(body, [
        h("div", { class: "dcount" }, ings.length + (ings.length === 1 ? " Zutat" : " Zutaten") + (nExtra ? " + " + nExtra + " Extra" + (nExtra === 1 ? "" : "s") : "")),
        h("p", { class: "dings" }, ingLine(r) || "Noch keine Zutaten eingetragen."),
        r.recipe ? h("button", { class: "linkbtn recbtn", type: "button", "aria-expanded": String(!!openRec[r.id]), onclick: function () { if (openRec[r.id]) delete openRec[r.id]; else openRec[r.id] = true; renderCook(); } }, openRec[r.id] ? "📖 Rezept ausblenden" : "📖 Rezept anzeigen") : null,
        r.recipe && openRec[r.id] ? h("p", { class: "rectext" }, r.recipe) : null,
        h("button", { class: "linkbtn dedit", type: "button", onclick: function () { openEditor(r); } }, "Bearbeiten")
      ].filter(Boolean));
    }
    return h("li", { class: "dish" + (on ? " on" : "") }, pick, body);
  }
  /* Essensplan: pro Tag Mittag- und Abendessen, jeweils Gerichte oder "Auswärts".
     Ältere Einträge (nur "dishes") gelten als Abendessen. */
  function slotsOf(doc) {
    doc = doc || {};
    return {
      lunch: Array.isArray(doc.lunch) ? doc.lunch : [],
      dinner: Array.isArray(doc.dinner) ? doc.dinner : (Array.isArray(doc.dishes) ? doc.dishes : []),
      outLunch: doc.outLunch === true, noteLunch: String(doc.noteLunch || ""),
      outDinner: doc.outDinner === true, noteDinner: String(doc.noteDinner || ""),
      listedLunch: doc.listedLunch === true, listedDinner: doc.listedDinner === true,
      kindLunch: kindOk(doc.kindLunch), kindDinner: kindOk(doc.kindDinner),
      cook: doc.cook === true, restFrom: typeof doc.restFrom === "string" ? doc.restFrom : ""
    };
  }
  var SLOTS = ["lunch", "dinner"];
  /* Passt ein Gericht zu Mittag/Abend? (meal: "lunch" | "dinner" | "both"; nicht gesetzt = beides) */
  function mealOk(r, slot) { return r.meal === "lunch" ? slot === "lunch" : r.meal === "dinner" ? slot === "dinner" : true; }
  /* Reste-Regel: pro Wochentag (0 = Mo) "", "all", "even" (gerade Kalenderwoche) oder "odd" */
  var rulesDoc = null;
  function restRule() { return rulesDoc && rulesDoc.rest && typeof rulesDoc.rest === "object" ? rulesDoc.rest : { "2": "all", "3": "even", "4": "all" }; }
  function isRestDay(ds) {
    var n = dn(ds), m = restRule()[(n + 3) % 7];
    if (!m) return false;
    if (m === "all") return true;
    var wk = isoWeek(n);
    return m === "even" ? wk % 2 === 0 : wk % 2 === 1;
  }
  function restActive(ds, st) { st = st || slotsOf(plan[ds]); return st.restFrom !== "none" && (!!st.restFrom || isRestDay(ds)); }
  function cookCandidates(ds) {
    var n = dn(ds), out = [];
    for (var k = 1; k <= 7; k++) { var d2 = dnToStr(n - k), s2 = slotsOf(plan[d2]); if (s2.cook && s2.dinner.some(function (x) { return !x.side; })) out.push(d2); }
    return out;
  }
  function dinnerNames(d2) {
    return slotsOf(plan[d2]).dinner.filter(function (x) { return !x.side; }).map(function (x) {
      var rec = (recipes || []).filter(function (r) { return r.id === x.id; })[0]; return rec ? rec.name : x.name; }).join(" + ");
  }
  function restSource(ds) {
    var st = slotsOf(plan[ds]);
    if (st.restFrom && st.restFrom !== "none" && slotsOf(plan[st.restFrom]).dinner.length) return { ds: st.restFrom, auto: false };
    var c = cookCandidates(ds);
    return { ds: c[0] || "", auto: true };
  }
  function restText(ds) { var src = restSource(ds); return src.ds ? dinnerNames(src.ds) + " (" + WD[(dn(src.ds) + 3) % 7] + ")" : ""; }
  var MARK_NAMES = { out: "Auswärts", snack: "Snack", prep: "Mealprep" };
  function kindOk(k) { return k === "snack" || k === "prep" ? k : "out"; }
  function capOf(slot) { return slot.charAt(0).toUpperCase() + slot.slice(1); }
  function allDishes(doc) { var st = slotsOf(doc); return st.lunch.concat(st.dinner); }
  function renderCookStats() {
    var box = $("cookstats");
    box.replaceChildren();
    if (recipes === null || !planLoaded) { box.append(h("p", { class: "note" }, "Statistik wird geladen …")); return; }
    var today = dn(todayStr());
    var span = cookPeriod === "all" ? null : Number(cookPeriod);
    var counts = {}, total = 0, everEaten = {}, outN = 0;
    Object.keys(plan).forEach(function (ds) {
      var n = dn(ds);
      if (isNaN(n) || n > today) return;
      var st0 = slotsOf(plan[ds]);
      if (span === null || n >= today - (span - 1)) outN += (st0.outLunch && st0.kindLunch === "out" ? 1 : 0) + (st0.outDinner && st0.kindDinner === "out" ? 1 : 0);
      allDishes(plan[ds]).forEach(function (d) {
        var rec = recipes.filter(function (r) { return r.id === d.id; })[0];
        var key = d.id || d.name;
        everEaten[key] = true;
        if (span !== null && n < today - (span - 1)) return;
        if (!counts[key]) counts[key] = { name: rec ? rec.name : d.name, n: 0, last: ds };
        counts[key].n++; total++;
        if (ds > counts[key].last) counts[key].last = ds;
      });
    });

    var seg = h("div", { class: "seg", role: "group", "aria-label": "Zeitraum" });
    [["30", "30 Tage"], ["90", "90 Tage"], ["all", "Gesamt"]].forEach(function (p) {
      seg.append(h("button", { type: "button", "aria-pressed": String(cookPeriod === p[0]), onclick: function () { cookPeriod = p[0]; renderCookStats(); } }, p[1]));
    });
    box.append(h("div", { class: "cookhead" }, h("p", { class: "headline" }, "Was ihr esst"), seg));

    var names = Object.keys(counts).sort(function (a, b) { return counts[b].n - counts[a].n || String(counts[a].name).localeCompare(String(counts[b].name), "de"); });
    if (!names.length) {
      if (outN) box.append(h("p", { class: "fair" }, "Auswärts gegessen: " + outN + (outN === 1 ? " Mahlzeit." : " Mahlzeiten.")));
      box.append(h("div", { class: "empty" }, h("b", null, "Noch nichts gegessen in diesem Zeitraum"), h("span", null, "Plane Gerichte im Essensplan ein. Gezählt werden alle Tage bis einschließlich heute.")));
    } else {
      var top = counts[names[0]];
      box.append(h("div", { class: "panel" },
        h("h2", null, "Überblick"),
        h("div", { class: "duo" },
          h("div", { class: "who K" }, h("span", { class: "num" }, String(total)), h("span", { class: "lbl" }, total === 1 ? "Mahlzeit" : "Mahlzeiten")),
          h("div", { class: "who K C" }, h("span", { class: "num" }, String(names.length)), h("span", { class: "lbl" }, names.length === 1 ? "Gericht" : "verschiedene Gerichte"))),
        h("p", { class: "fair" }, "Am häufigsten: " + top.name + " (" + top.n + "×)." + (outN ? " Auswärts gegessen: " + outN + (outN === 1 ? " Mahlzeit." : " Mahlzeiten.") : ""))));
      var max = counts[names[0]].n;
      var rank = h("div", { class: "panel" }, h("h2", null, "Rangliste"));
      names.forEach(function (k) {
        var c = counts[k];
        rank.append(h("div", { class: "rrow" },
          h("span", { class: "rn" }, c.name),
          h("div", { class: "rbar", role: "img", "aria-label": c.name + ": " + c.n + " mal" }, h("span", { class: "bk", style: "width:" + (c.n / max * 100) + "%" })),
          h("span", { class: "rc" }, c.n + "× · zuletzt " + fmt(c.last))));
      });
      box.append(rank);
    }

    var never = recipes.filter(function (r) { return !everEaten[r.id]; }).sort(function (a, b) { return String(a.name).localeCompare(String(b.name), "de"); });
    if (never.length) {
      var nl = h("div", { class: "never" });
      never.forEach(function (r) { nl.append(h("span", null, r.name)); });
      box.append(h("div", { class: "panel" }, h("h2", null, "Noch nie gegessen"), nl));
    }
  }

  function renderRate() {
    var det = $("ratebox"), box = $("raterows");
    if (!det || !box) return;
    det.hidden = cookTab === "stats" || !(recipes && recipes.length);
    if (det.hidden) return;
    var list = recipes.filter(function (r) { return !isSide(r); }).sort(function (a, b) { return String(a.name).localeCompare(String(b.name), "de"); });
    var open = list.filter(function (r) { return !r.meal; }).length;
    $("ratesum").textContent = "Gerichte einstufen" + (open ? " (" + open + " offen)" : "");
    box.replaceChildren();
    list.forEach(function (r) {
      var set = function (patch) { if (db) db.doc("recipes/" + r.id).update(patch).catch(writeFail); };
      var btns = h("span", { class: "rbtns" });
      [["lunch", "M"], ["dinner", "A"], ["both", "M+A"]].forEach(function (o) {
        btns.append(h("button", { type: "button", class: "rb", "aria-pressed": String(r.meal === o[0]), "aria-label": r.name + ": " + ({ lunch: "nur Mittag", dinner: "nur Abend", both: "Mittag und Abend" })[o[0]], onclick: function () { set({ meal: o[0] }); } }, o[1]));
      });
      btns.append(h("button", { type: "button", class: "rb", "aria-pressed": String(r.reste === true), "aria-label": r.name + ": gut als Reste", onclick: function () { set({ reste: r.reste !== true }); } }, "🍲"));
      box.append(h("div", { class: "raterow" }, h("span", { class: "rname" }, r.name), btns));
    });
  }
  function renderCook() {
    renderLabels();
    renderRate();
    var box = $("cookmain");
    box.replaceChildren();
    if (recipes === null) { $("cookhead").textContent = "Kochbuch wird geladen …"; $("pickbar").hidden = true; return; }
    var statsOn = cookTab === "stats", labelsOn = false;
    $("cookstats").hidden = !statsOn;
    $("labelsbox").hidden = statsOn || recipes === null;
    $("cookheadrow").hidden = statsOn || labelsOn;
    $("cooksearchrow").hidden = statsOn || labelsOn || !recipes.length;
    box.hidden = statsOn || labelsOn;
    Array.prototype.forEach.call($("cookseg").children, function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-v") === cookTab)); });
    if (statsOn) { $("pickbar").hidden = true; renderCookStats(); return; }
    if (labelsOn) { $("pickbar").hidden = true; renderLabels(); return; }
    Object.keys(picked).forEach(function (id) { if (!recipes.some(function (r) { return r.id === id; })) delete picked[id]; });
    $("cookhead").textContent = recipes.length ? "Speisekarte" : "Noch keine Gerichte";
    if (dbMissing) {
      box.append(h("div", { class: "banner" }, h("p", null, connText())));
    } else if (recipes.some(function (r) { return r.example === true; })) {
      var btn = confirmCookEx
        ? h("button", { class: "linkbtn danger", type: "button", onclick: removeCookExamples }, "Ja, alle Beispiele löschen")
        : h("button", { class: "linkbtn", type: "button", onclick: function () { confirmCookEx = true; renderCook(); } }, "Beispiele entfernen");
      box.append(h("div", { class: "banner" }, h("p", null, "Das sind Beispielgerichte zum Ausprobieren. Entfernt sie, sobald ihr eure eigenen eingetragen habt."), btn));
    }
    if (!recipes.length) {
      box.append(h("div", { class: "empty" }, h("b", null, "Eure Speisekarte ist noch leer"), h("span", null, "Tippe oben auf „+ Gericht“ und trag ein Gericht mit seinen Zutaten ein. Jede Zutat bekommt den Laden, in dem ihr sie kauft.")));
    } else {
      var anyTime = recipes.some(function (r) { return timeCat(r.minutes) > 0; });
      var anyEff = recipes.some(function (r) { return Number(r.effort) >= 1; });
      if (anyTime || anyEff || labelDefs.length) {
        var fr = h("div", { class: "filters" });
        if (anyTime) fr.append(h("div", { class: "scrow" }, h("span", { class: "zl" }, "Zeit"), scaleInput("🕐", cookTm, "Zeit höchstens", function (n) { cookTm = n; renderCook(); }), h("span", { class: "hint" }, cookTm ? "bis " + TIME_CATS[cookTm - 1].short : "egal")));
        if (anyEff) fr.append(h("div", { class: "scrow" }, h("span", { class: "zl" }, "Aufwand"), scaleInput("⚡", cookEm, "Aufwand höchstens", function (n) { cookEm = n; renderCook(); }), h("span", { class: "hint" }, cookEm ? "höchstens " + EFFORT_NAMES[cookEm] : "egal")));
        if (labelDefs.length) {
          var lc = h("span", { class: "lchips", role: "group", "aria-label": "Label, mindestens eines" });
          labelDefs.forEach(function (l) {
            lc.append(lblChip(l, lblState({ l: cookL, x: cookX }, l.id), function () { var f = { l: cookL, x: cookX }; lblStep(f, l.id); cookL = f.l; cookX = f.x; renderCook(); }));
          });
          fr.append(h("div", { class: "scrow" }, h("span", { class: "zl" }, "Label"), lc, h("span", { class: "hint" }, lblHint({ l: cookL, x: cookX }))));
        }
        var nF = (cookTm ? 1 : 0) + (cookEm ? 1 : 0) + cookL.length + cookX.length;
        var fdet = h("details", { class: "group fold cookfilter" }, h("summary", null, h("h2", null, "Filter", nF ? h("span", { class: "n" }, String(nF)) : null, h("span", { class: "hint" }, " Zeit · Aufwand · Label")), h("span", { class: "chev", "aria-hidden": "true" })), fr);
        fdet.open = lsGet("pp-fold-cookfilter") === "1";
        fdet.addEventListener("toggle", function () { lsSet("pp-fold-cookfilter", fdet.open ? "1" : "0"); });
        box.append(fdet);
      }
      var cl = cookL.filter(function (id) { return labelDefs.some(function (l) { return l.id === id; }); });
      var q = cookQ.trim().toLowerCase();
      var list = recipes.filter(function (r) {
        var c = timeCat(r.minutes), e = Math.round(Number(r.effort)) || 0;
        if (!((!cookTm || (c >= 1 && c <= cookTm)) && (!cookEm || (e >= 1 && e <= cookEm)))) return false;
        if (!lblOk(r, cl, cookX)) return false;
        if (!q) return true;
        var hay = [r.name].concat((r.ingredients || []).map(function (g) { return g.name; }), labelsOf(r).map(function (l) { return l.name; })).join(" ").toLowerCase();
        return q.split(/\s+/).every(function (w) { return hay.indexOf(w) >= 0; });
      });
      if (!list.length) box.append(h("div", { class: "empty" }, h("b", null, "Kein Gericht passt"), h("span", null, q ? "Zu „" + cookQ.trim() + "“ gibt es keinen Treffer. Ändere die Suche oder lockere die Filter." : "Lockere die Auswahl bei Zeit, Aufwand oder Label, oder tippe die Symbole wieder ab.")));
      var ul = h("ul", { class: "dishes" });
      list.sort(function (a, b) { return String(a.name).localeCompare(String(b.name), "de"); }).forEach(function (r) { ul.append(dishEl(r)); });
      box.append(ul);
    }
    var n = Object.keys(picked).length;
    $("pickbar").hidden = n === 0;
    $("pickcount").textContent = n === 1 ? "1 Gericht gewählt" : n + " Gerichte gewählt";
  }
  /* Labels: Emoji-Kennzeichen für Gerichte, gespeichert als besonderer Eintrag im Essensplan */
  var LABEL_IDEAS = [["🍔", "Fast Food"], ["🥗", "Healthy"], ["🌱", "Vegetarisch"], ["🥩", "Fleisch"], ["🐟", "Fisch"], ["🍝", "Pasta"], ["🍰", "Süß"], ["🌶️", "Scharf"], ["💰", "Günstig"], ["🎉", "Für Gäste"]];
  function labelDefsOwn() { return labelDefs.filter(function (l) { return l.id !== "_side"; }); }
  var SIDE_DEF = { id: "_side", emoji: "🥣", name: "Beilage" };
  function isSide(r) { return Array.isArray(r.labels) && r.labels.indexOf("_side") >= 0; }
  function saveLabels(list) {
    list = list.filter(function (l) { return l.id !== "_side"; });
    if (!db) { toast("Keine Verbindung zum Speicher. Bitte lade die Seite neu und melde dich an."); return Promise.resolve(); }
    labelDefs = list.concat([SIDE_DEF]); renderCook();
    return db.doc("plan/_labels").set({ list: list, at: Date.now() }).catch(writeFail);
  }
  function renderLabels() {
    var labelDefs = labelDefsOwn();
    var box = $("cooklabels");
    box.replaceChildren();
    var panel = h("div", { class: "panel" });
    if (!labelDefs.length) panel.append(h("p", { class: "noneyet" }, "Noch keine Labels. Tippe unten auf einen Vorschlag oder lege ein eigenes an."));
    labelDefs.forEach(function (l) {
      var nameIn = h("input", { type: "text", maxlength: "30", value: l.name, "aria-label": "Name des Labels " + l.emoji,
        onchange: function (e) { var v = e.target.value.trim(); if (!v) { e.target.value = l.name; return; } saveLabels(labelDefs.map(function (x) { return x.id === l.id ? { id: x.id, emoji: x.emoji, name: v } : x; })); } });
      var used = (recipes || []).filter(function (r) { return Array.isArray(r.labels) && r.labels.indexOf(l.id) >= 0; });
      var del = confirmLabelDel === l.id
        ? h("div", { class: "row" },
            h("button", { class: "linkbtn danger", type: "button", onclick: function () {
              confirmLabelDel = null;
              used.forEach(function (r) { db.doc("recipes/" + r.id).update({ labels: r.labels.filter(function (x) { return x !== l.id; }) }).catch(writeFail); });
              saveLabels(labelDefs.filter(function (x) { return x.id !== l.id; }));
            } }, "Ja, löschen" + (used.length ? " (bei " + used.length + (used.length === 1 ? " Gericht" : " Gerichten") + " entfernen)" : "")),
            h("button", { class: "linkbtn", type: "button", onclick: function () { confirmLabelDel = null; renderLabels(); } }, "Abbrechen"))
        : h("button", { class: "x", type: "button", "aria-label": "Label " + l.name + " löschen", onclick: function () { confirmLabelDel = l.id; renderLabels(); } }, "×");
      panel.append(h("div", { class: "labelrow" }, h("span", { class: "lemoji", "aria-hidden": "true" }, l.emoji), nameIn, del));
    });
    box.append(panel);
    if (labelDefs.length >= 20) { box.append(h("div", { class: "panel" }, h("p", { class: "hint" }, "Mehr als 20 Labels sind nicht möglich."))); return; }
    var emo = h("input", { type: "text", class: "emoin", maxlength: "8", value: newLabel.emoji, placeholder: "😀", "aria-label": "Emoji für das neue Label", oninput: function (e) { newLabel.emoji = e.target.value; } });
    var nm = h("input", { type: "text", maxlength: "30", value: newLabel.name, placeholder: "Name, z. B. Fast Food", "aria-label": "Name des neuen Labels", oninput: function (e) { newLabel.name = e.target.value; } });
    var add = function () {
      var em = newLabel.emoji.trim(), n = newLabel.name.trim();
      if (!em || !n) { toast("Ein Label braucht ein Emoji und einen Namen."); return; }
      if (labelDefs.some(function (l) { return l.emoji === em; })) { toast("Dieses Emoji ist schon vergeben."); return; }
      newLabel = { emoji: "", name: "" };
      saveLabels(labelDefs.concat([{ id: "l" + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36), emoji: em.slice(0, 8), name: n.slice(0, 30) }]));
    };
    nm.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); add(); } });
    var ideas = h("div", { class: "bought xchips" });
    LABEL_IDEAS.filter(function (x) { return !labelDefs.some(function (l) { return l.emoji === x[0]; }); }).forEach(function (x) {
      ideas.append(h("button", { class: "bchip", type: "button", onclick: function () { newLabel = { emoji: x[0], name: x[1] }; renderLabels(); } }, x[0] + " " + x[1]));
    });
    box.insertBefore(h("div", { class: "panel" }, h("h2", null, "Neues Label"),
      h("div", { class: "labelrow" }, emo, nm),
      h("div", { class: "row" }, h("button", { class: "primary", type: "button", onclick: add }, "Label anlegen")),
      ideas.children.length ? h("span", { class: "hint" }, "Vorschläge zum Antippen:") : null, ideas.children.length ? ideas : null), box.firstChild);
  }
  function removeCookExamples() {
    confirmCookEx = false;
    var chain = Promise.resolve();
    (recipes || []).filter(function (r) { return r.example === true; }).forEach(function (r) {
      chain = chain.then(function () { return db.doc("recipes/" + r.id).delete(); });
    });
    chain.then(function () { toast("Beispielgerichte entfernt."); }).catch(writeFail);
  }

  /* Kochbuch: Vorrat abfragen, dann auf die Listen setzen */
  function openPantry() {
    var map = {}, order = [];
    recipes.filter(function (r) { return picked[r.id]; }).forEach(function (r) {
      (r.ingredients || []).forEach(function (g) {
        var sid = resolveStore(g.store);
        var key = sid + "|" + String(g.name).toLowerCase(), kd = kindOf(g);
        if (!map[key]) { map[key] = { name: g.name, store: sid, dishes: [], home: !!kd, kind: kd }; order.push(key); }
        else if (map[key].kind && !kd) { map[key].kind = ""; map[key].home = false; }
        else if (map[key].kind === "stock" && kd === "opt") map[key].kind = "opt";
        if (map[key].dishes.indexOf(r.name) < 0) map[key].dishes.push(r.name);
      });
    });
    pantry = { rows: order.map(function (k) { return map[k]; }) };
    setCookMode("pantry");
    renderPantry();
  }
  function markListed() {
    if (!pantryCtx) return;
    var byDay = {};
    pantryCtx.slots.forEach(function (sp) { (byDay[sp.ds] = byDay[sp.ds] || []).push(sp.slot); });
    Object.keys(byDay).forEach(function (ds) {
      var cur = slotsOf(plan[ds]);
      byDay[ds].forEach(function (sl) { cur["listed" + capOf(sl)] = true; });
      saveDay(ds, cur);
    });
  }
  function leavePantry(finished) {
    if (finished) markListed();
    var back = !!pantryCtx;
    pantryCtx = null;
    setCookMode("list");
    if (back) { histPush("meal"); section = "meal"; lsSet("pp-section", "meal"); syncControls(); renderMeal(); }
    renderCook();
  }
  function renderPantry() {
    var box = $("cookpanel");
    box.replaceChildren();
    var allRows = pantry.rows, rows = allRows.filter(function (r) { return !r.kind; });
    var extras = allRows.filter(function (r) { return r.kind; });
    var need = allRows.filter(function (r) { return !r.home; }).length;
    var panel = h("div", { class: "panel" },
      h("h2", null, "Was ist schon zuhause?"),
      h("p", { class: "fair" }, "Hake an, was ihr noch auf Vorrat habt. Alles andere kommt auf die Einkaufslisten."));
    if (!rows.length) {
      panel.append(h("p", { class: "note" }, extras.length ? "Die gewählten Gerichte haben keine festen Zutaten." : "Die gewählten Gerichte haben noch keine Zutaten."));
    }
    if (rows.length > 1) {
      var allHome = rows.every(function (r) { return r.home; });
      panel.append(h("div", { class: "row" }, h("button", { class: "linkbtn", type: "button", onclick: function () { rows.forEach(function (r) { r.home = !allHome; }); renderPantry(); } }, allHome ? "Alle wieder abwählen" : "✓ Alle abhaken")));
    }
    var ids = sortedStores().map(function (s) { return s.id; });
    if (rows.some(function (r) { return ids.indexOf(r.store) < 0; })) ids.push("");
    ids.forEach(function (sid) {
      var mine = rows.filter(function (r) { return r.store === sid; });
      if (!mine.length) return;
      var grp = h("div", { class: "pgroup" }, h("h3", null, sid ? storeName(sid) : "Ohne Laden"));
      mine.forEach(function (r) {
        var bx = h("span", { class: "box" });
        bx.innerHTML = CHECK;
        grp.append(h("button", { class: "have", type: "button", "aria-pressed": String(r.home), onclick: function () { r.home = !r.home; renderPantry(); } },
          bx, h("span", null, h("span", { class: "pn" }, r.name), h("span", { class: "pfor" }, "für " + r.dishes.join(", ")))));
      });
      panel.append(grp);
    });
    [["opt", "Optional dazu"], ["stock", "Gewürze und Vorrat (meist da)"]].forEach(function (kk) {
      var part = extras.filter(function (r) { return r.kind === kk[0]; });
      if (!part.length) return;
      var chips = h("div", { class: "bought xchips" });
      part.forEach(function (r) {
        chips.append(h("button", { class: "bchip" + (r.home ? "" : " sel"), type: "button", "aria-pressed": String(!r.home), title: "für " + r.dishes.join(", "), onclick: function () { r.home = !r.home; renderPantry(); } },
          r.name + (ids.length > 1 && r.store ? " · " + storeName(r.store) : "")));
      });
      panel.append(h("div", { class: "pgroup" }, h("h3", null, kk[1]), h("p", { class: "fair" }, "Tippe an, was ihr dafür kaufen wollt. Sonst bleibt es weg von der Liste."), chips));
    });
    panel.append(h("div", { class: "row" },
      h("button", { class: "primary", type: "button", onclick: confirmPantry }, need ? "Auf die Listen setzen (" + need + ")" : "Nichts kaufen, alles da"),
      h("button", { class: "linkbtn", type: "button", onclick: function () { leavePantry(false); } }, "Zurück")));
    box.append(panel);
  }
  function confirmPantry() {
    var need = pantry.rows.filter(function (r) { return !r.home; });
    if (!need.length) { picked = {}; leavePantry(true); toast("Alles ist zuhause, es muss nichts gekauft werden."); return; }
    if (!db) { toast("Keine Verbindung zum Speicher. Bitte lade die Seite neu und melde dich an."); return; }
    if (!(stores || []).length) { toast("Lege zuerst im Einkauf einen Laden an."); return; }
    var counts = {};
    need.forEach(function (r) {
      var sid = resolveStore(r.store);
      if (putMulti(sid, r.name) !== "dup") counts[sid] = (counts[sid] || 0) + 1;
    });
    var ids = Object.keys(counts);
    picked = {};
    leavePantry(true);
    if (!ids.length) { toast("Alles stand schon auf euren Listen."); return; }
    var parts = ids.map(function (id) { return storeName(id) + " " + counts[id]; }).join(", ");
    toast("Auf den Listen: " + parts + ".", "Zum Einkauf", function () {
      histPush("shop"); section = "shop"; lsSet("pp-section", "shop");
      curStore = ids[0]; lsSet("pp-store", ids[0]);
      syncControls(); renderShop();
    });
  }

  /* Kochbuch: Gericht anlegen oder bearbeiten */
  function openEditor(r) {
    confirmRecDel = false;
    if (r) {
      draft = { id: r.id, labels: Array.isArray(r.labels) ? r.labels.slice() : [], name: r.name || "", at: r.at || 0, effort: Math.round(Number(r.effort)) || 0, minutes: Math.round(Number(r.minutes)) || 0, recipe: String(r.recipe || ""), ings: (r.ingredients || []).map(function (g) { return { name: g.name || "", store: resolveStore(g.store), touched: true, k: kindOf(g) }; }) };
    } else {
      draft = { id: null, labels: [], name: "", at: 0, effort: 0, minutes: 0, recipe: "", ings: [] };
    }
    if (!draft.ings.length) draft.ings.push({ name: "", store: resolveStore(curStore), touched: false });
    setCookMode("edit");
    renderEditor();
    if (!r) $("recname").focus();
  }
  function addIngRow() {
    var last = draft.ings[draft.ings.length - 1];
    draft.ings.push({ name: "", store: last ? last.store : resolveStore(curStore), touched: false });
    renderEditor();
    var inputs = $("recform").querySelectorAll(".ingname");
    if (inputs.length) inputs[inputs.length - 1].focus();
  }
  function renderEditor() {
    var box = $("recform");
    box.replaceChildren();
    var storeList = sortedStores();
    var nameIn = h("input", { id: "recname", type: "text", maxlength: "80", placeholder: "z. B. Spaghetti Bolognese", "aria-label": "Name des Gerichts", value: draft.name, oninput: function (e) { draft.name = e.target.value; } });
    var tc0 = timeCat(draft.minutes);
    var effIn = h("div", { class: "fl" }, h("span", null, "Aufwand"),
      h("div", { class: "scrow" }, scaleInput("⚡", draft.effort, "Aufwand", function (n) { draft.effort = n; renderEditor(); }), h("span", { class: "hint" }, draft.effort ? EFFORT_NAMES[draft.effort] : "keine Angabe")));
    var timeIn = h("div", { class: "fl" }, h("span", null, "Zubereitungszeit"),
      h("div", { class: "scrow" }, scaleInput("🕐", tc0, "Zeit", function (n) { draft.minutes = n ? TIME_CATS[n - 1].rep : 0; renderEditor(); }), h("span", { class: "hint" }, tc0 ? TIME_CATS[tc0 - 1].label : "keine Angabe")));
    if (draft.meal === undefined) { var r0 = (recipes || []).filter(function (x) { return x.id === draft.id; })[0]; draft.meal = r0 && r0.meal ? r0.meal : ""; draft.reste = !!(r0 && r0.reste === true); }
    var mealIn = h("div", { class: "fl" }, h("span", null, "Passt zu"),
      h("div", { class: "seg", role: "group", "aria-label": "Passt zu" }, [["lunch", "Mittag"], ["dinner", "Abend"], ["both", "Beides"]].map(function (o) {
        return h("button", { type: "button", "aria-pressed": String(draft.meal === o[0]), onclick: function () { draft.meal = o[0]; renderEditor(); } }, o[1]); })),
      h("label", { class: "chk" }, h("input", { type: "checkbox", checked: draft.reste === true, onchange: function (e) { draft.reste = e.target.checked; } }), " 🍲 Gut als Reste (zum Mitnehmen)"));
    var pasteEl = null;
    if (!draft.id) {
      var ta = h("textarea", { class: "pastebox", rows: "6", maxlength: "30000", placeholder: "Hier den kopierten Text der Rezeptseite einfügen", "aria-label": "Rezepttext von einer Webseite" });
      ta.value = draft.pasteText || "";
      ta.addEventListener("input", function () { draft.pasteText = ta.value; });
      var scanBox = h("div", { class: "scanbox" });
      var fileIn = h("input", { type: "file", accept: "image/*", class: "scanfile", "aria-label": "Foto oder Screenshot wählen" });
      fileIn.addEventListener("change", function () {
        var f = fileIn.files && fileIn.files[0]; if (!f) return;
        var fr = new FileReader();
        fr.onload = function () {
          var im = new Image();
          im.onload = function () {
            var k = Math.min(1, 1600 / Math.max(im.width, im.height)), cv = document.createElement("canvas");
            cv.width = Math.max(1, Math.round(im.width * k)); cv.height = Math.max(1, Math.round(im.height * k));
            cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height);
            draft.scanImg = cv.toDataURL("image/jpeg", 0.8); draft.scanOpen = true; renderEditor();
          };
          im.onerror = function () { toast("Dieses Bild konnte nicht geöffnet werden."); };
          im.src = String(fr.result);
        };
        fr.readAsDataURL(f);
      });
      scanBox.append(h("p", { class: "hint" }, "Foto von einer Buchseite oder Screenshot wählen. Das Bild bleibt nur auf deinem Gerät und wird nicht gespeichert. Es dient als Vorlage neben dem Textfeld."), fileIn);
      if (draft.scanImg) {
        var sw = h("div", { class: "scanwrap" + (draft.scanBig ? " big" : "") }, h("img", { class: "scanimg", src: draft.scanImg, alt: "Vorlage: gescanntes Rezept" }));
        sw.addEventListener("click", function () { draft.scanBig = !draft.scanBig; sw.classList.toggle("big", draft.scanBig); });
        scanBox.append(sw, h("p", { class: "hint" }, "Tippe auf das Bild zum Vergrößern. Hol den Text aus dem Bild mit der Texterkennung deines Handys (Text im Foto lange antippen und kopieren, oder eine Offline-Text-App) und füge ihn unten ein. Oder tippe ihn einfach ab."));
      }
      pasteEl = h("details", { class: "add pastedet" }, h("summary", null, "📷 Foto scannen oder 📋 Text einfügen"),
        scanBox,
        h("div", { class: "setbody" },
          h("p", { class: "hint" }, "Auf der Rezeptseite den ganzen Text markieren und kopieren (am Computer Strg+A, dann Strg+C; am Handy lange tippen, „Alles auswählen“, „Kopieren“). Hier einfügen und auf „Übernehmen“ tippen. Zutaten, Zubereitung und Dauer werden eingetragen, ihr prüft sie danach."),
          ta, h("div", { class: "row" }, h("button", { class: "primary", type: "button", onclick: applyPaste }, "Übernehmen"))));
      if (draft.scanOpen) pasteEl.open = true;
    }
    var panel = h("div", { class: "panel" }, h("h2", null, draft.id ? "Gericht bearbeiten" : "Neues Gericht"), nameIn, effIn, timeIn, mealIn);
    if (labelDefs.length) {
      var lc = h("div", { class: "bought xchips" });
      labelDefs.forEach(function (l) {
        var on = draft.labels.indexOf(l.id) >= 0;
        lc.append(h("button", { class: "bchip" + (on ? " sel" : ""), type: "button", "aria-pressed": String(on), onclick: function () {
          draft.labels = on ? draft.labels.filter(function (x) { return x !== l.id; }) : draft.labels.concat([l.id]); renderEditor();
        } }, l.emoji + " " + l.name));
      });
      panel.append(h("div", { class: "fl" }, h("span", null, "Labels"), lc));
    } else panel.append(h("p", { class: "hint" }, "Tipp: Unter „Labels“ im Kochbuch kannst du Emoji-Labels wie 🍔 oder 🥗 anlegen."));
    panel.append(h("div", { class: "fl" }, h("span", null, "Rezept (optional)"),
      h("textarea", { id: "recbody", class: "rectarea", rows: "6", maxlength: "4000", placeholder: "Zubereitung, Tipps, Link …", "aria-label": "Rezept", oninput: function (e) { draft.recipe = e.target.value; } }, draft.recipe || "")));
    panel.append(h("h2", null, "Zutaten und Laden"));
    draft.ings.forEach(function (g, idx) {
      var sel = h("select", { "aria-label": "Laden für Zutat " + (idx + 1), onchange: function (e) { g.store = e.target.value; g.touched = true; } });
      storeList.forEach(function (s) { sel.append(h("option", { value: s.id, selected: s.id === g.store }, s.name)); });
      var sug = h("div", { class: "sugg", role: "listbox", "aria-label": "Vorschläge" });
      var showSug = function () {
        sug.replaceChildren();
        var list = ingSuggest(g.name);
        list.forEach(function (c) {
          sug.append(h("button", { class: "bchip", type: "button", role: "option", onmousedown: function (e) { e.preventDefault(); }, onclick: function () {
            var raw = String(g.name), i = raw.toLowerCase().lastIndexOf(parseItem(raw).name.toLowerCase());
            g.name = (i > 0 ? raw.slice(0, i) : "") + c.name; nm.value = g.name;
            if (c.store && !g.touched) { g.store = resolveStore(c.store); sel.value = g.store; }
            sug.replaceChildren();
          } }, c.name));
        });
      };
      var nm = h("input", { class: "ingname", type: "text", maxlength: "80", placeholder: "z. B. 500 g Hackfleisch", "aria-label": "Zutat " + (idx + 1), value: g.name, autocomplete: "off",
        oninput: function (e) { g.name = e.target.value; showSug(); },
        onfocus: function () { showSug(); },
        onblur: function () { setTimeout(function () { sug.replaceChildren(); }, 200); },
        onchange: function () {
          if (g.touched) return;
          var gs = guessStore(g.name);
          if (gs) { g.store = gs; sel.value = gs; }
        },
        onkeydown: function (e) { if (e.key === "Enter") { e.preventDefault(); addIngRow(); } } });
      var rm = h("button", { class: "x", type: "button", "aria-label": "Zutat entfernen", onclick: function () {
        draft.ings.splice(idx, 1);
        if (!draft.ings.length) draft.ings.push({ name: "", store: resolveStore(curStore), touched: false });
        renderEditor();
      } }, "×");
      var ksel = h("select", { class: "kindsel", "aria-label": "Art von Zutat " + (idx + 1), onchange: function (e) { g.k = e.target.value; } });
      Object.keys(KIND_NAMES).forEach(function (kk) { ksel.append(h("option", { value: kk, selected: kk === (g.k || "") }, KIND_NAMES[kk])); });
      panel.append(h("div", { class: "ingwrap" }, h("div", { class: "ingrow" }, nm, sel, rm), sug, ksel));
    });
    panel.append(h("div", { class: "row" }, h("button", { class: "linkbtn", type: "button", onclick: addIngRow }, "+ Zutat")));
    var actions = h("div", { class: "row" },
      h("button", { class: "primary", type: "button", onclick: saveRecipe }, "Speichern"),
      h("button", { class: "linkbtn", type: "button", onclick: function () { setCookMode("list"); renderCook(); } }, "Abbrechen"));
    if (draft.id) {
      if (confirmRecDel) {
        actions.append(
          h("button", { class: "linkbtn danger", type: "button", onclick: deleteRecipe }, "Ja, Gericht löschen"),
          h("button", { class: "linkbtn", type: "button", onclick: function () { confirmRecDel = false; renderEditor(); } }, "Doch nicht"));
      } else {
        actions.append(h("button", { class: "linkbtn", type: "button", onclick: function () { confirmRecDel = true; renderEditor(); } }, "Gericht löschen"));
      }
    }
    if (pasteEl) panel.append(pasteEl);
    panel.append(actions);
    box.append(panel);
  }
  /* Rezepttext von einer Webseite einlesen (kopierter Text, kein Abruf von Webseiten: die App darf nur mit Supabase sprechen) */
  var UNIT_RE = "(?:g|kg|mg|ml|l|cl|dl|EL|TL|Stück\\w*|Stk\\.?|Pck\\.?|Pkt\\.?|Päckchen|Prise\\w*|Bund|Bündel|Dose\\w*|Becher|Zehe\\w*|Scheibe\\w*|Glas|Gläser|Tasse\\w*|Handvoll|Msp\\.?|Packung\\w*|Flasche\\w*|Kopf|Köpfe|Zweig\\w*|Blätter|Blatt|cm|Würfel|Stange\\w*|Knolle\\w*)";
  var NUM_RE = "(?:ca\\.?\\s*)?(?:\\d+[.,]?\\d*|[½¼¾⅓⅔]|\\d+\\s*/\\s*\\d+)(?:\\s*(?:[-–]|bis)\\s*(?:\\d+[.,]?\\d*|[½¼¾]))?";
  var STAPLES = /^(salz|pfeffer|wasser|öl|olivenöl|rapsöl|sonnenblumenöl|zucker|essig|salz und pfeffer|pfeffer und salz)$/i;
  function parseRecipeText(raw) {
    var lines = String(raw || "").replace(/\r/g, "").replace(/ /g, " ").split("\n").map(function (l) { return l.replace(/\t+/g, " ").replace(/\s+/g, " ").trim(); }).filter(function (l) { return l; });
    var res = { name: "", minutes: 0, ings: [], recipe: "", ingLines: [] };
    if (!lines.length) return res;
    var ingIdx = -1, stepIdx = -1, i;
    for (i = 0; i < lines.length; i++) if (/^zutaten\b/i.test(lines[i]) && lines[i].length < 60) { ingIdx = i; break; }
    for (i = (ingIdx < 0 ? 0 : ingIdx + 1); i < lines.length; i++) if (/^(zubereitung|zubereitungsschritte|anleitung|so geht|und so geht|so wird|so gelingt|arbeitsschritte)/i.test(lines[i]) && lines[i].length < 60) { stepIdx = i; break; }
    // Name
    var bad = /chefkoch|menü|suche|anmelden|registrieren|startseite|werbung|cookie|rezepte$|navigation|newsletter|^rezept$/i;
    var upto = ingIdx < 0 ? Math.min(lines.length, 12) : ingIdx;
    for (i = 0; i < upto && i < 15; i++) {
      var c = lines[i];
      if (c.length < 3 || c.length > 90 || bad.test(c) || /^[\d\s.,:]+$/.test(c)) continue;
      res.name = c.replace(/\s*[|–-]\s*(Rezept|Chefkoch|Lecker|EAT SMARTER).*$/i, "").replace(/\s+Rezept$/i, "").trim();
      break;
    }
    // Zutaten
    var amountOnly = new RegExp("^" + NUM_RE + "\\s*(?:" + UNIT_RE + ")?\\.?$", "i");
    var lead = new RegExp("^" + NUM_RE + "\\s*(?:" + UNIT_RE + "\\b\\.?(?:/\\w+)?\\s*)?(?:(?:große|großer|großes|kleine|kleiner|kleines|mittelgroße\\w*|m\\.-große|gehäufte\\w*|gestrichene\\w*|frische\\w*|reife\\w*)\\s+)?", "i");
    var stop = /^(zubereitung|nährwerte|kommentare|bewertung|drucken|teilen|das könnte|ähnliche|autor|rezept von|alle zutaten|zutaten für|portionen?:?)/i;
    var seen = {}, merged = [];
    var from = ingIdx < 0 ? 0 : ingIdx + 1, to = stepIdx > ingIdx && stepIdx >= 0 ? stepIdx : lines.length;
    for (i = from; i < to; i++) {
      var l = lines[i];
      if (ingIdx >= 0 && /^zutaten/i.test(l)) continue;
      if (ingIdx >= 0 && stop.test(l) && !/^zutaten/i.test(l)) { if (/^(zubereitung|nährwerte|kommentare|bewertung)/i.test(l)) break; continue; }
      if (/^(für|zum|zur|fürs)\b.{0,40}:$/i.test(l) || /:$/.test(l) && l.length < 40) continue;
      if (/^\d+\s*(portion|person|stück)\w*$/i.test(l)) continue;
      if (amountOnly.test(l) && i + 1 < to && !amountOnly.test(lines[i + 1])) { l = l + " " + lines[i + 1]; i++; }
      if (ingIdx < 0 && !new RegExp("^" + NUM_RE, "i").test(l)) continue;
      if (l.length > 80) { if (ingIdx >= 0) continue; }
      merged.push(l);
    }
    merged.slice(0, 60).forEach(function (l) {
      var nm = l.replace(lead, "").replace(/\((?:n|en|s|e)\)/g, "").replace(/^(etwas|nach belieben|evtl\.?|ggf\.?|einige|ein paar|n\. ?b\.?|einen? hauch)\s+/i, "");
      nm = nm.split(",")[0].replace(/\s*\(.*?\)\s*/g, " ").replace(/\s+/g, " ").trim();
      if (nm.length < 2 || nm.length > 60) return;
      (/^salz\s+(?:und|&)\s+pfeffer$/i.test(nm) ? ["Salz", "Pfeffer"] : /^pfeffer\s+(?:und|&)\s+salz$/i.test(nm) ? ["Pfeffer", "Salz"] : [nm]).forEach(function (n1) {
        n1 = n1.charAt(0).toUpperCase() + n1.slice(1);
        if (seen[n1.toLowerCase()]) return;
        seen[n1.toLowerCase()] = true;
        var o = { name: n1 }; if (STAPLES.test(n1)) o.k = "stock";
        res.ings.push(o);
      });
    });
    res.ingLines = merged;
    // Zubereitung
    var steps = [];
    if (stepIdx >= 0) {
      for (i = stepIdx + 1; i < lines.length; i++) {
        if (/^(nährwerte|kommentare|bewertung|drucken|teilen|das könnte|ähnliche|autor|rezept von|tipp)/i.test(lines[i]) && steps.length) break;
        steps.push(lines[i]);
      }
    }
    var txt = "";
    if (merged.length) txt += "Zutaten:\n" + merged.join("\n");
    if (steps.length) txt += (txt ? "\n\n" : "") + "Zubereitung:\n" + steps.join("\n");
    res.recipe = txt.slice(0, 4000);
    // Dauer
    var mins = 0, whole = lines.join("\n");
    ["gesamtzeit", "zubereitungszeit", "arbeitszeit", "zeit", "dauer"].some(function (key) {
      var m = new RegExp(key + "[^\\d]{0,30}(?:(\\d+)\\s*(?:std|h|stunden?)\\.?\\s*)?(?:(\\d+)\\s*(?:min|minuten)\\.?)?", "i").exec(whole);
      if (m && (m[1] || m[2])) { mins = (Number(m[1]) || 0) * 60 + (Number(m[2]) || 0); return mins > 0; }
      return false;
    });
    res.minutes = Math.max(0, Math.min(1440, mins));
    return res;
  }
  function applyPaste() {
    var r = parseRecipeText(draft.pasteText);
    if (!r.ings.length && !r.name) { toast("Ich habe nichts Brauchbares gefunden. Kopiere die ganze Seite mit Zutaten und Zubereitung."); return; }
    if (r.name) draft.name = r.name;
    if (r.minutes) draft.minutes = r.minutes;
    if (r.recipe) draft.recipe = r.recipe;
    if (r.ings.length) draft.ings = r.ings.map(function (g) { var o = { name: g.name, store: resolveStore(guessStore(g.name) || curStore), touched: false }; if (g.k) o.k = g.k; return o; });
    draft.pasteText = ""; draft.scanOpen = false;
    renderEditor();
    var nm0 = $("recname"); if (nm0 && nm0.scrollIntoView) nm0.scrollIntoView({ block: "center" });
    toast("Gelesen: " + r.ings.length + (r.ings.length === 1 ? " Zutat" : " Zutaten") + (r.minutes ? ", " + r.minutes + " Min." : "") + ". Bitte kurz prüfen, dann speichern.");
  }
  function saveRecipe() {
    var name = draft.name.trim();
    if (!name) { toast("Gib dem Gericht einen Namen."); $("recname").focus(); return; }
    if (!db) { toast("Keine Verbindung zum Speicher. Bitte lade die Seite neu und melde dich an."); return; }
    var ings = draft.ings.map(function (g) { var o = { name: g.name.trim(), store: g.store || "" }; if (g.k === "opt" || g.k === "stock") o.k = g.k; return o; }).filter(function (g) { return g.name; });
    var p;
    rememberIngs(ings);
    var mins = Math.round(Number(draft.minutes)) || 0;
    if (mins < 0 || mins > 1440) { toast("Die Dauer sollte zwischen 1 und 1440 Minuten liegen."); return; }
    var eff = Math.round(Number(draft.effort)) || 0;
    var rtxt = String(draft.recipe || "").trim().slice(0, 4000);
    var mealV = draft.meal === "lunch" || draft.meal === "dinner" || draft.meal === "both" ? draft.meal : "", resteV = draft.reste === true;
    var lbl = (draft.labels || []).filter(function (id) { return labelDefs.some(function (l) { return l.id === id; }); });
    if (draft.id) p = db.doc("recipes/" + draft.id).update({ name: name, ingredients: ings, example: false, effort: eff, minutes: mins, labels: lbl, recipe: rtxt, meal: mealV, reste: resteV });
    else p = db.collection("recipes").add({ name: name, ingredients: ings, at: Date.now(), effort: eff, minutes: mins, labels: lbl, recipe: rtxt, meal: mealV, reste: resteV });
    p.then(function () { setCookMode("list"); renderCook(); toast("„" + name + "“ ist gespeichert."); }).catch(writeFail);
  }
  function deleteRecipe() {
    if (!db || !draft.id) return;
    var nm = draft.name;
    confirmRecDel = false;
    db.doc("recipes/" + draft.id).delete().then(function () { setCookMode("list"); renderCook(); toast("„" + nm + "“ wurde gelöscht."); }).catch(writeFail);
  }

  /* Essensplan */
  var WD = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
  function dnToStr(n) { var d = new Date(n * 864e5); return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()); }
  function saveDay(ds, st) {
    if (!db) { toast("Keine Verbindung zum Speicher. Bitte lade die Seite neu und melde dich an."); return; }
    var empty = !st.lunch.length && !st.dinner.length && !st.outLunch && !st.outDinner && !st.cook && !st.restFrom;
    var p = empty ? db.doc("plan/" + ds).delete()
      : db.doc("plan/" + ds).set({ date: ds, lunch: st.lunch, dinner: st.dinner, outLunch: st.outLunch, noteLunch: st.noteLunch, outDinner: st.outDinner, noteDinner: st.noteDinner, listedLunch: st.listedLunch === true, listedDinner: st.listedDinner === true, kindLunch: st.outLunch ? st.kindLunch : "out", kindDinner: st.outDinner ? st.kindDinner : "out", cook: st.cook === true, restFrom: st.restFrom || "", at: Date.now() });
    p.catch(writeFail);
  }
  var SLOT_NAMES = { lunch: "Mittagessen", dinner: "Abendessen", snack: "Snack", prep: "Mealprep" };
  function slotEl(ds, slot) {
    var Cap = capOf(slot);
    var st = slotsOf(plan[ds]);
    var dishes = st[slot], out = st["out" + Cap];
    var key = ds + "|" + slot;
    var menuOpen = !!pickDay && String(pickDay).indexOf(key + "|") === 0;
    var box = h("div", { class: "slot" });
    var plus = h("button", { class: "slotplus" + (menuOpen ? " on" : ""), type: "button", "aria-expanded": String(menuOpen), "aria-label": SLOT_NAMES[slot] + ": Optionen zum Hinzufügen", onclick: function () { pickDay = menuOpen ? null : key + "|menu"; renderMeal(); } }, menuOpen ? "×" : "+");
    var chips = h("div", { class: "mealchips" });
    if (out) {
      var note = st["note" + Cap];
      var kn = MARK_NAMES[st["kind" + Cap]] || "Auswärts";
      chips.append(h("span", { class: "meal out" }, kn + (note ? ": " + note : ""),
        h("button", { class: "x", type: "button", "aria-label": SLOT_NAMES[slot] + ": " + kn + " entfernen", onclick: function () {
          var cur = slotsOf(plan[ds]); cur["out" + Cap] = false; cur["note" + Cap] = ""; saveDay(ds, cur);
        } }, "×")));
    }
    dishes.forEach(function (d, idx) {
      var rec = (recipes || []).filter(function (r) { return r.id === d.id; })[0];
      var nm = rec ? rec.name : d.name;
      var who = d.who === "F" || d.who === "C" ? d.who : "";
      var whoBtn = h("button", { class: "whob" + (who ? " w" + who : ""), type: "button",
        "aria-label": nm + ": " + (who ? "nur " + who : "für beide") + ". Tippen zum Ändern", title: who ? "Nur " + who : "Für beide (tippen: F, C, beide)",
        onclick: function () {
          var nx = who === "" ? "F" : who === "F" ? "C" : "";
          var cur = slotsOf(plan[ds]);
          cur[slot] = cur[slot].map(function (x, j) { if (j !== idx) return x; var y = Object.assign({}, x); if (nx) y.who = nx; else delete y.who; return y; });
          saveDay(ds, cur);
          plan[ds] = Object.assign({}, plan[ds] || {}, { lunch: cur.lunch, dinner: cur.dinner });
          renderMeal();
        } }, who || "F·C");
      chips.append(h("span", { class: "meal" + (d.side ? " side" : "") + (who ? " by" + who : "") }, whoBtn, (d.side ? "+ " : "") + nm, miniScales(rec),
        h("button", { class: "x", type: "button", "aria-label": nm + " aus dem Plan nehmen", onclick: function () {
          var cur = slotsOf(plan[ds]); cur[slot] = cur[slot].filter(function (_, j) { return j !== idx; }); saveDay(ds, cur);
        } }, "×")));
    });
    if (!chips.children.length) chips.append(h("span", { class: "noneyet" }, "Noch nichts geplant"));
    if (slot === "dinner" && st.cook) chips.prepend(h("span", { class: "cookbadge", title: "Kochabend: davon gibt es Reste" }, "🍲 Kochabend"));
    if (slot === "lunch" && restActive(ds, st)) {
      var rsrc = restSource(ds), ropen = pickDay === key + "|rest";
      box.append(h("div", { class: "restrow" }, h("span", { class: "whob wC" }, "C"),
        h("button", { class: "restbtn" + (rsrc.ds && !rsrc.auto ? " set" : ""), type: "button", "aria-expanded": String(ropen), onclick: function () { pickDay = ropen ? null : key + "|rest"; renderMeal(); } },
          "↩ Reste" + (rsrc.ds ? ": " + restText(ds) + (rsrc.auto ? " · Vorschlag" : "") : " ▸ Kochabend wählen"))));
      if (ropen) {
        var cands = cookCandidates(ds), rl = h("div", { class: "picker" });
        if (!cands.length) rl.append(h("p", { class: "noneyet" }, "In den letzten 7 Tagen gibt es noch keinen Kochabend. Markiere einen Abend mit „🍲 Kochabend“."));
        cands.forEach(function (c) {
          rl.append(h("button", { class: "bchip" + (rsrc.ds === c ? " on" : ""), type: "button", onclick: function () {
            var cur = slotsOf(plan[ds]); cur.restFrom = c; pickDay = null; saveDay(ds, cur); plan[ds] = Object.assign({}, plan[ds] || {}, { restFrom: c }); renderMeal();
          } }, WD[(dn(c) + 3) % 7] + " · " + dinnerNames(c)));
        });
        rl.append(h("button", { class: "bchip", type: "button", onclick: function () {
          var cur = slotsOf(plan[ds]); cur.restFrom = isRestDay(ds) ? "none" : ""; pickDay = null; saveDay(ds, cur); plan[ds] = Object.assign({}, plan[ds] || {}, { restFrom: cur.restFrom }); renderMeal();
        } }, isRestDay(ds) ? "Heute keine Reste" : "Reste entfernen"));
        box.append(rl);
      }
    } else if (slot === "lunch" && isRestDay(ds) && st.restFrom === "none") {
      box.append(h("div", { class: "restrow off" }, h("button", { class: "restbtn", type: "button", onclick: function () {
        var cur = slotsOf(plan[ds]); cur.restFrom = ""; saveDay(ds, cur); plan[ds] = Object.assign({}, plan[ds] || {}, { restFrom: "" }); renderMeal(); } }, "↩ Reste-Tag, heute ohne Reste · wieder einschalten")));
    }
    box.append(h("div", { class: "srow" }, h("span", { class: "slbl", title: SLOT_NAMES[slot] }, slot === "lunch" ? "M:" : "A:"), chips, plus));

    if (pickDay === key + "|dish") {
      var sf = getSF(ds, slot);
      if (!(recipes || []).length) box.append(h("p", { class: "noneyet" }, "Lege zuerst im Kochbuch ein Gericht an."));
      else {
        var qIn = h("input", { type: "search", maxlength: "60", autocomplete: "off", placeholder: "Gericht suchen …", "aria-label": "Gericht suchen", value: pickF.q });
        var pk = h("div", { class: "picker" });
        var fill = function () {
          pk.replaceChildren();
          var q = pickF.q.trim().toLowerCase(), ls = sf.l.filter(function (id) { return labelDefs.some(function (l) { return l.id === id; }); });
          var res = (recipes || []).filter(function (r) {
            var c = timeCat(r.minutes), e = Math.round(Number(r.effort)) || 0;
            if (sf.tm && !(c >= 1 && c <= sf.tm)) return false;
            if (sf.em && !(e >= 1 && e <= sf.em)) return false;
            if (isSide(r) && ls.indexOf("_side") < 0) return false;
            if (!lblOk(r, ls, sf.x)) return false;
            if (!q) return mealOk(r, slot);
            var hay = [r.name].concat((r.ingredients || []).map(function (g) { return g.name; }), labelsOf(r).map(function (l) { return l.name; })).join(" ").toLowerCase();
            return q.split(/\s+/).every(function (w) { return hay.indexOf(w) >= 0; });
          }).sort(function (x, y) { return String(x.name).localeCompare(String(y.name), "de"); });
          if (!res.length) pk.append(h("p", { class: "noneyet" }, "Kein Gericht passt. Ändere die Suche oder lockere die Filter."));
          res.forEach(function (r) {
            var em = labelsOf(r).map(function (l) { return l.emoji; }).join("");
            pk.append(h("button", { class: "bchip", type: "button", onclick: function () {
              pickDay = null;
              var cur = slotsOf(plan[ds]);
              if (cur[slot].some(function (d) { return d.id === r.id; })) { renderMeal(); return; }
              cur[slot] = cur[slot].concat([{ id: r.id, name: r.name }]);
              cur["out" + Cap] = false; cur["note" + Cap] = ""; cur["listed" + Cap] = false;
              saveDay(ds, cur);
              renderMeal();
            } }, r.name + (em ? " " + em : "")));
          });
        };
        qIn.addEventListener("input", function (e) { pickF.q = e.target.value; fill(); });
        var nAct = (sf.tm ? 1 : 0) + (sf.em ? 1 : 0) + sf.l.length + sf.x.length;
        box.append(h("div", { class: "searchrow" }, qIn,
          h("button", { class: "linkbtn fbtn" + (pickFOpen || nAct ? " on" : ""), type: "button", "aria-expanded": String(pickFOpen), "aria-label": "Filter für Zeit, Aufwand und Label", onclick: function () { pickFOpen = !pickFOpen; renderMeal(); } }, "⚙ Filter" + (nAct ? " · " + nAct : ""))));
        var fr = h("div", { class: "filters" });
        fr.append(h("div", { class: "scrow" }, h("span", { class: "zl" }, "Zeit"), scaleInput("🕐", sf.tm, "Zeit höchstens", function (n) { sf.tm = n; setSF(ds, slot, sf); renderMeal(); }), h("span", { class: "hint" }, sf.tm ? "bis " + TIME_CATS[sf.tm - 1].short : "egal")));
        fr.append(h("div", { class: "scrow" }, h("span", { class: "zl" }, "Aufwand"), scaleInput("⚡", sf.em, "Aufwand höchstens", function (n) { sf.em = n; setSF(ds, slot, sf); renderMeal(); }), h("span", { class: "hint" }, sf.em ? "höchstens " + EFFORT_NAMES[sf.em] : "egal")));
        if (labelDefs.length) {
          var lc = h("span", { class: "lchips", role: "group", "aria-label": "Label, mindestens eines" });
          labelDefs.forEach(function (l) {
            lc.append(lblChip(l, lblState(sf, l.id), function () { lblStep(sf, l.id); setSF(ds, slot, sf); renderMeal(); }));
          });
          fr.append(h("div", { class: "scrow" }, h("span", { class: "zl" }, "Label"), lc, h("span", { class: "hint" }, lblHint(sf))));
        }
        if (pickFOpen) box.append(fr);
        box.append(pk);
        fill();
      }
    }
    if (pickDay === key + "|side") {
      var sides = (recipes || []).filter(isSide);
      if (!sides.length) box.append(h("p", { class: "noneyet" }, "Noch keine Beilagen. Gib im Kochbuch einem Gericht das Label „🥣 Beilage“."));
      else {
        var sIn = h("input", { type: "search", maxlength: "60", autocomplete: "off", placeholder: "Beilage suchen …", "aria-label": "Beilage suchen", value: pickF.q });
        var sk = h("div", { class: "picker" });
        var sFill = function () {
          sk.replaceChildren();
          var q = pickF.q.trim().toLowerCase();
          var res = sides.filter(function (r) { return !q || String(r.name).toLowerCase().indexOf(q) >= 0; }).sort(function (x, y) { return String(x.name).localeCompare(String(y.name), "de"); });
          if (!res.length) sk.append(h("p", { class: "noneyet" }, "Keine Beilage passt zur Suche."));
          res.forEach(function (r) {
            sk.append(h("button", { class: "bchip", type: "button", onclick: function () {
              pickDay = null;
              var cur = slotsOf(plan[ds]);
              if (cur[slot].some(function (x) { return x.id === r.id; })) { renderMeal(); return; }
              cur[slot] = cur[slot].concat([{ id: r.id, name: r.name, side: true }]);
              cur["out" + Cap] = false; cur["note" + Cap] = ""; cur["listed" + Cap] = false;
              saveDay(ds, cur); renderMeal();
            } }, r.name));
          });
        };
        sIn.addEventListener("input", function (e) { pickF.q = e.target.value; sFill(); });
        box.append(h("div", { class: "searchrow" }, sIn), sk);
        sFill();
      }
    }
    var mk = ["out"].filter(function (k) { return pickDay === key + "|" + k; })[0];
    if (mk) {
      var ph = { out: "Wo? z. B. bei Oma (kann leer bleiben)", snack: "Was? z. B. Obst (kann leer bleiben)", prep: "Was wird vorbereitet? (kann leer bleiben)" }[mk];
      var inp = h("input", { type: "text", maxlength: "60", placeholder: ph, "aria-label": "Notiz zu " + MARK_NAMES[mk] });
      var go = function () {
        var cur = slotsOf(plan[ds]);
        cur[slot] = []; cur["out" + Cap] = true; cur["kind" + Cap] = mk; cur["note" + Cap] = inp.value.trim(); cur["listed" + Cap] = false;
        pickDay = null; saveDay(ds, cur); renderMeal();
      };
      inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); go(); } });
      box.append(h("div", { class: "outform" }, inp,
        h("button", { class: "primary", type: "button", onclick: go }, "Speichern")));
    }
    if (pickDay === key + "|dice") box.append(diceEl(ds, slot, key));
    var acts = h("div", { class: "slotact" });
    var open1 = pickDay === key + "|dish", open3 = pickDay === key + "|dice";
    acts.append(h("button", { class: "linkbtn", type: "button", onclick: function () { pickDay = open1 ? null : key + "|dish"; renderMeal(); } }, open1 ? "Schließen" : "+ Gericht"));
    var open4 = pickDay === key + "|side";
    acts.append(h("button", { class: "linkbtn", type: "button", onclick: function () { pickDay = open4 ? null : key + "|side"; renderMeal(); } }, open4 ? "Schließen" : "+ Beilage"));
    acts.append(h("button", { class: "linkbtn", type: "button", "aria-label": SLOT_NAMES[slot] + " auswürfeln", onclick: function () { pickDay = open3 ? null : key + "|dice"; renderMeal(); } }, open3 ? "Schließen" : "🎲"));
    if (!out) ["out"].forEach(function (k) {
      var o = pickDay === key + "|" + k;
      acts.append(h("button", { class: "linkbtn", type: "button", onclick: function () { pickDay = o ? null : key + "|" + k; renderMeal(); } }, o ? "Schließen" : MARK_NAMES[k]));
    });
    if (slot === "dinner") acts.append(h("button", { class: "linkbtn", type: "button", onclick: function () {
      var cur = slotsOf(plan[ds]); cur.cook = !cur.cook; saveDay(ds, cur); plan[ds] = Object.assign({}, plan[ds] || {}, { cook: cur.cook }); renderMeal();
    } }, st.cook ? "🍲 Kein Kochabend" : "🍲 Kochabend"));
    if (slot === "lunch" && !isRestDay(ds) && !restActive(ds, st)) acts.append(h("button", { class: "linkbtn", type: "button", onclick: function () {
      var cc = cookCandidates(ds);
      if (!cc.length) { toast("Markiere zuerst einen Abend davor mit „🍲 Kochabend“."); return; }
      var cur = slotsOf(plan[ds]); cur.restFrom = cc[0]; pickDay = key + "|rest"; saveDay(ds, cur); plan[ds] = Object.assign({}, plan[ds] || {}, { restFrom: cc[0] }); renderMeal();
    } }, "↩ Reste"));
    if (menuOpen) box.append(acts);
    return box;
  }
  /* Essensplan: Würfel */
  var diceState = {};
  /* Gemerkte Filter je Wochentag und Mahlzeit (gelten für alle kommenden Wochen) */
  var slotFilters = {}, weekRoll = {}, weekRollFor = null;
  function sfKey(ds, slot) { return ((dn(ds) + 3) % 7) + "|" + slot; }
  function getSF(ds, slot) {
    var f0 = slotFilters[sfKey(ds, slot)], f = f0 || {};
    return { on: !!f0 && f0.on !== false, tm: Number(f.tm) || 0, em: Number(f.em) || 0, l: Array.isArray(f.l) ? f.l.filter(function (x) { return labelDefs.some(function (l) { return l.id === x; }); }) : [], x: Array.isArray(f.x) ? f.x.filter(function (x) { return labelDefs.some(function (l) { return l.id === x; }); }) : [] };
  }
  function sfActive(f) { return !!(f.tm || f.em || f.l.length || (f.x && f.x.length)); }
  function setSF(ds, slot, f) {
    var k = sfKey(ds, slot);
    var prev = slotFilters[k], on = f.on === undefined ? (!!prev && prev.on !== false) : !!f.on;
    if (!prev && sfActive(f)) on = true;
    if (on || sfActive(f)) slotFilters[k] = { on: on, tm: f.tm, em: f.em, l: f.l.slice(), x: (f.x || []).slice() }; else delete slotFilters[k];
    if (!db) return;
    db.doc("plan/_filters").set({ map: slotFilters, at: Date.now() }).catch(writeFail);
  }
  function commitDish(ds, slot, r, cook) {
    var Cap = capOf(slot), cur = slotsOf(plan[ds]);
    if (cook && slot === "dinner") cur.cook = true;
    if (cur[slot].some(function (x) { return x.id === r.id; })) { if (cook) saveDay(ds, cur); return; }
    cur[slot] = cur[slot].concat([{ id: r.id, name: r.name }]); cur["out" + Cap] = false; cur["note" + Cap] = ""; cur["listed" + Cap] = false;
    saveDay(ds, cur);
    plan[ds] = Object.assign({}, plan[ds] || {}, { date: ds, lunch: cur.lunch, dinner: cur.dinner, outLunch: cur.outLunch, outDinner: cur.outDinner, cook: cur.cook });
  }
  /* Ganze Woche würfeln: für alle freien Mahlzeiten mit gemerkten Filtern */
  function rollTargets(mon, today) {
    var out = [];
    for (var i = 0; i < 7; i++) {
      var n = mon + i, ds = dnToStr(n);
      if (n < today) continue;
      var st = slotsOf(plan[ds]);
      SLOTS.forEach(function (sl) {
        if (sl === "lunch" && restActive(ds, st)) return;
        if (st[sl].length || st["out" + capOf(sl)]) return;
        if (getSF(ds, sl).on) out.push({ ds: ds, slot: sl, key: ds + "|" + sl });
      });
    }
    return out;
  }
  var weekCook = {};
  function cookNum() { var v = lsGet("pp-cooknum"); var n = v === null || v === "" ? 2 : Number(v); return isNaN(n) ? 2 : Math.max(0, Math.min(5, n)); }
  function pickCooks(targets) {
    Object.keys(weekCook).forEach(function (k) { if (!targets.some(function (t) { return t.key === k; })) delete weekCook[k]; });
    var dinners = targets.filter(function (t) { return t.slot === "dinner"; });
    if (!dinners.length) return;
    var mon = weekStart(dn(dinners[0].ds)), have = Object.keys(weekCook).length;
    for (var i = 0; i < 7; i++) { var s0 = slotsOf(plan[dnToStr(mon + i)]); if (s0.cook) have++; }
    var need = cookNum() - have;
    if (need <= 0) return;
    var score = function (t) {
      var n = dn(t.ds), sc = 0;
      for (var k = 1; k <= 3; k++) { var d2 = dnToStr(n + k), s2 = slotsOf(plan[d2]); if (isRestDay(d2) && s2.restFrom !== "none" && !s2.lunch.length) sc += 4 - k; }
      return sc;
    };
    var cand = dinners.filter(function (t) { return !weekCook[t.key] && !slotsOf(plan[t.ds]).cook; }).sort(function (a, b) { return score(b) - score(a) || dn(a.ds) - dn(b.ds); });
    var chosen = [];
    cand.forEach(function (t) {
      if (chosen.length >= need) return;
      if (chosen.some(function (c) { return Math.abs(dn(c.ds) - dn(t.ds)) < 1 + 0; }) ) return;
      chosen.push(t);
    });
    chosen.forEach(function (t) { weekCook[t.key] = true; });
  }
  function rollWeek(targets, keep) {
    if (!Object.keys(keep).length) weekCook = {};
    pickCooks(targets);
    var used = {};
    var mon = weekStart(dn(targets[0] ? targets[0].ds : todayStr()));
    for (var i = 0; i < 7; i++) allDishes(plan[dnToStr(mon + i)]).forEach(function (x) { used[x.id] = true; });
    Object.keys(weekRoll).forEach(function (k) { if (weekRoll[k] && weekRoll[k].id && keep[k]) used[weekRoll[k].id] = true; });
    targets.forEach(function (t) {
      if (keep[t.key]) return;
      var f = getSF(t.ds, t.slot), prev = weekRoll[t.key] && weekRoll[t.key].id;
      var all = dicePool({ tm: f.tm, e: f.em, l: f.l, x: f.x, meal: t.slot, reste: t.slot === "dinner" && (weekCook[t.key] || slotsOf(plan[t.ds]).cook === true) }, {}).all;
      var pool = all.filter(function (r) { return !used[r.id] && r.id !== prev; });
      if (!pool.length) pool = all.filter(function (r) { return !used[r.id]; });
      if (!pool.length) pool = all.filter(function (r) { return r.id !== prev; });
      var pick = pool.length ? pool[Math.floor(Math.random() * pool.length)] : (all[0] || null);
      weekRoll[t.key] = pick ? { id: pick.id } : { id: null };
      if (pick) used[pick.id] = true;
    });
  }
  var planOpen = false, planEdit = null;
  function sfSummary(f) {
    var ls = labelDefs.filter(function (l) { return f.l.indexOf(l.id) >= 0; }).map(function (l) { return l.emoji; }).join("");
    var xs = labelDefs.filter(function (l) { return (f.x || []).indexOf(l.id) >= 0; }).map(function (l) { return l.emoji; }).join("");
    var t = (f.em ? "⚡" + f.em + " " : "") + (f.tm ? "🕐" + f.tm + " " : "") + ls + (xs ? " 🚫" + xs : "");
    return t.trim() || "beliebig";
  }
  function planEditor(ds, slot) {
    var f = getSF(ds, slot), box = h("div", { class: "filters planfilters" });
    var put = function () { setSF(ds, slot, f); renderMeal(); };
    box.append(h("div", { class: "scrow" }, h("span", { class: "zl" }, "Aufwand"), scaleInput("⚡", f.em, "Aufwand höchstens", function (n) { f.em = n; put(); })));
    box.append(h("div", { class: "scrow" }, h("span", { class: "zl" }, "Zeit"), scaleInput("🕐", f.tm, "Zeit höchstens", function (n) { f.tm = n; put(); })));
    if (labelDefs.length) {
      var lc = h("span", { class: "lchips", role: "group", "aria-label": "Label, mindestens eines" });
      labelDefs.forEach(function (l) {
        lc.append(lblChip(l, lblState(f, l.id), function () { lblStep(f, l.id); put(); }));
      });
      box.append(h("div", { class: "scrow" }, h("span", { class: "zl" }, "Label"), lc, h("span", { class: "hint" }, lblHint(f))));
    }
    return box;
  }
  function restConfigEl(mon) {
    var box = h("div", { class: "restconf" }, h("b", null, "Kochabende und Reste"));
    var num = h("select", { "aria-label": "Kochabende pro Woche", onchange: function (e) { lsSet("pp-cooknum", e.target.value); } });
    [0, 1, 2, 3, 4, 5].forEach(function (n) { num.append(h("option", { value: String(n), selected: n === cookNum() }, n === 1 ? "1 Kochabend" : n + " Kochabende")); });
    box.append(h("label", { class: "rcrow" }, h("span", null, "Beim Würfeln pro Woche"), num));
    var rule = restRule();
    box.append(h("p", { class: "hint" }, "An welchen Mittagen isst C Reste? Diese Woche ist KW " + isoWeek(mon) + (isoWeek(mon) % 2 === 0 ? " (gerade)." : " (ungerade).")));
    var grid = h("div", { class: "rcgrid" });
    [0, 1, 2, 3, 4, 5, 6].forEach(function (wd) {
      var sel = h("select", { "aria-label": "Reste am " + WD[wd] + "-Mittag", onchange: function (e) {
        var nr = Object.assign({}, restRule()); if (e.target.value) nr[wd] = e.target.value; else delete nr[wd];
        rulesDoc = { rest: nr };
        if (db) db.doc("plan/_rules").set({ rest: nr, at: Date.now() }).catch(writeFail);
        renderMeal();
      } });
      [["", "keine"], ["all", "jede Woche"], ["even", "gerade Wochen"], ["odd", "ungerade Wochen"]].forEach(function (o) { sel.append(h("option", { value: o[0], selected: (rule[wd] || "") === o[0] }, o[1])); });
      grid.append(h("label", { class: "rcrow" }, h("span", null, WD[wd]), sel));
    });
    box.append(grid);
    return box;
  }
  function planConfigEl(mon, today) {
    var wrap = h("div", { class: "planconf" });
    var setDays = function (wds) {
      var ref = dnToStr(mon);
      for (var i = 0; i < 7; i++) {
        var ds = dnToStr(mon + i), on = wds.indexOf(i) >= 0;
        SLOTS.forEach(function (sl) { var f = getSF(ds, sl); f.on = on; setSF(ds, sl, f); });
      }
      renderMeal();
    };
    wrap.append(restConfigEl(mon));
    wrap.append(h("div", { class: "bought" },
      h("button", { class: "bchip", type: "button", onclick: function () { setDays([0, 1, 2, 3, 4, 5, 6]); } }, "Alle 7 Tage"),
      h("button", { class: "bchip", type: "button", onclick: function () { setDays([0, 1, 2, 3, 4]); } }, "Mo–Fr"),
      h("button", { class: "bchip", type: "button", onclick: function () { setDays([]); } }, "Keine")));
    for (var i = 0; i < 7; i++) (function (n) {
      var ds = dnToStr(n), fl = getSF(ds, "lunch"), fd = getSF(ds, "dinner"), dayOn = fl.on || fd.on;
      var card = h("div", { class: "plancard" + (dayOn ? " on" : "") + (n < today ? " past" : "") });
      var chk = h("button", { class: "pchk" + (dayOn ? " on" : ""), type: "button", role: "checkbox", "aria-checked": String(dayOn), "aria-label": WD[(n + 3) % 7] + " einplanen", onclick: function () {
        SLOTS.forEach(function (sl) { var f = getSF(ds, sl); f.on = !dayOn; setSF(ds, sl, f); }); renderMeal();
      } }, dayOn ? "✓" : "");
      var head = h("div", { class: "planhead" }, chk, h("b", null, WD[(n + 3) % 7] + " " + dayLabel(n)));
      var pills = h("span", { class: "planpills" });
      [["lunch", "Mittag", fl], ["dinner", "Abend", fd]].forEach(function (x) {
        pills.append(h("button", { class: "ppill" + (x[2].on ? " on" : ""), type: "button", "aria-pressed": String(x[2].on), onclick: function () { var f = getSF(ds, x[0]); f.on = !f.on; setSF(ds, x[0], f); renderMeal(); } }, x[1]));
      });
      head.append(pills);
      card.append(head);
      if (dayOn) {
        var crit = h("div", { class: "plancrit" });
        [["lunch", "M", fl], ["dinner", "A", fd]].forEach(function (x) {
          if (!x[2].on) return;
          var id = ds + "|" + x[0], open = planEdit === id;
          crit.append(h("button", { class: "linkbtn pcbtn" + (open ? " on" : ""), type: "button", "aria-expanded": String(open), onclick: function () { planEdit = open ? null : id; renderMeal(); } }, x[1] + ": " + sfSummary(x[2])));
        });
        card.append(crit);
        [["lunch", fl], ["dinner", fd]].forEach(function (x) { if (x[1].on && planEdit === ds + "|" + x[0]) card.append(planEditor(ds, x[0])); });
      }
      wrap.append(card);
    })(mon + i);
    return wrap;
  }
  function weekRollEl(mon, today) {
    if (mon + 6 < today) { $("mealtools").replaceChildren(); return null; }
    var targets = rollTargets(mon, today);
    if (weekRollFor !== mon) { weekRoll = {}; weekCook = {}; weekRollFor = mon; }
    Object.keys(weekRoll).forEach(function (k) { if (!targets.some(function (t) { return t.key === k; })) delete weekRoll[k]; });
    var props = targets.filter(function (t) { return weekRoll[t.key]; });
    var tools = $("mealtools"); tools.replaceChildren();
    tools.append(h("button", { class: "plantitle", type: "button", "aria-expanded": String(planOpen), onclick: function () { planOpen = !planOpen; renderMeal(); } }, "Woche planen", h("span", { class: "chev", "aria-hidden": "true" }, planOpen ? "▾" : "▸")));
    if (!props.length && targets.length) tools.append(h("button", { class: "dicebtn", type: "button", "aria-label": "Woche auswürfeln", title: "Woche auswürfeln", onclick: function () { rollWeek(targets, {}); renderMeal(); } }, "🎲"));
    var wrap = h("div", { class: "panel weekroll" });
    if (!props.length) {
      if (!planOpen) return null;
      wrap.append(planConfigEl(mon, today));
      return wrap;
    }
    var rows = h("div", { class: "wrrows" });
    props.forEach(function (t) {
      var r = (recipes || []).filter(function (x) { return x.id === weekRoll[t.key].id; })[0];
      rows.append(h("div", { class: "wrrow" },
        h("span", { class: "wrwhen" }, WD[(dn(t.ds) + 3) % 7] + " " + (t.slot === "lunch" ? "Mittag" : weekCook[t.key] ? "🍲 Abend" : "Abend")),
        h("span", { class: "wrname" }, r ? r.name : "Nichts passt", r ? labelsEl(r) : null),
        r ? h("button", { class: "linkbtn wrok", type: "button", "aria-label": "Übernehmen: " + r.name, onclick: function () { commitDish(t.ds, t.slot, r, weekCook[t.key]); delete weekRoll[t.key]; delete weekCook[t.key]; renderMeal(); } }, "✓") : null,
        h("button", { class: "linkbtn", type: "button", "aria-label": "Neu würfeln", onclick: function () { var keep = {}; targets.forEach(function (x) { if (x.key !== t.key) keep[x.key] = true; }); rollWeek(targets, keep); renderMeal(); } }, "🎲")));
    });
    wrap.append(rows, h("div", { class: "row" },
      h("button", { class: "primary", type: "button", onclick: function () {
        props.forEach(function (t) { var r = (recipes || []).filter(function (x) { return x.id === weekRoll[t.key].id; })[0]; if (r) commitDish(t.ds, t.slot, r, weekCook[t.key]); });
        weekRoll = {}; weekCook = {}; renderMeal();
      } }, "Alle übernehmen"),
      h("button", { class: "linkbtn", type: "button", onclick: function () { rollWeek(targets, {}); renderMeal(); } }, "🎲 Alle neu"),
      h("button", { class: "linkbtn", type: "button", onclick: function () { weekRoll = {}; weekCook = {}; renderMeal(); } }, "Verwerfen")));
    return wrap;
  }
  function diceInit(key, slot, ds) {
    var d = diceState[key] = diceState[key] || { cur: null, seen: [] };
    var f = getSF(ds, slot);
    d.tm = f.tm; d.e = f.em; d.l = f.l; d.x = f.x;
    d.meal = slot; d.reste = slot === "dinner" && slotsOf(plan[ds]).cook === true;
    return d;
  }
  /* Label-Filter mit drei Zuständen: aus -> muss (grün) -> ausgeschlossen (rot) */
  function lblState(f, id) { return f.l.indexOf(id) >= 0 ? 1 : (f.x || []).indexOf(id) >= 0 ? 2 : 0; }
  function lblStep(f, id) {
    var st = lblState(f, id);
    f.l = f.l.filter(function (v) { return v !== id; }); f.x = (f.x || []).filter(function (v) { return v !== id; });
    if (st === 0) f.l.push(id); else if (st === 1) f.x.push(id);
  }
  function lblOk(r, l, x) {
    var rl = Array.isArray(r.labels) ? r.labels : [];
    if (x && x.length && x.some(function (id) { return rl.indexOf(id) >= 0; })) return false;
    if (l.length && !l.some(function (id) { return rl.indexOf(id) >= 0; })) return false;
    return true;
  }
  function lblChip(l, st, onclick) {
    return h("button", { class: "lchip" + (st === 1 ? " on" : st === 2 ? " ex" : ""), type: "button", "aria-pressed": st ? "true" : "false",
      "aria-label": l.name + (st === 1 ? " (muss dabei sein)" : st === 2 ? " (ausgeschlossen)" : ""), title: l.name + (st === 2 ? " – ausgeschlossen" : ""), onclick: onclick }, l.emoji);
  }
  function lblHint(f) {
    var inc = labelDefs.filter(function (l) { return f.l.indexOf(l.id) >= 0; }).map(function (l) { return l.name; }).join(" oder ");
    var exc = labelDefs.filter(function (l) { return (f.x || []).indexOf(l.id) >= 0; }).map(function (l) { return l.name; }).join(", ");
    return (inc || exc) ? (inc + (inc && exc ? " · " : "") + (exc ? "ohne " + exc : "")) : "egal (2× tippen = ausschließen)";
  }
  function dicePool(d, plannedWeek) {
    var all = (recipes || []).filter(function (r) {
      if (d.tm && !(timeCat(r.minutes) >= 1 && timeCat(r.minutes) <= d.tm)) return false;
      if (d.e && !(Number(r.effort) >= 1 && Number(r.effort) <= d.e)) return false;
      var dl = d.l.filter(function (id) { return labelDefs.some(function (l) { return l.id === id; }); });
      if (isSide(r) && dl.indexOf("_side") < 0) return false;
      if (d.meal && !mealOk(r, d.meal)) return false;
      if (d.reste && r.reste !== true) return false;
      return lblOk(r, dl, d.x || []);
    });
    var fresh = all.filter(function (r) { return !plannedWeek[r.id]; });
    return { all: all, fresh: fresh.length ? fresh : all };
  }
  function diceRoll(ds, slot, key) {
    var d = diceInit(key, slot, ds);
    var week = {};
    var mon = weekStart(dn(ds));
    for (var i = 0; i < 7; i++) allDishes(plan[dnToStr(mon + i)]).forEach(function (x) { week[x.id] = true; });
    var pool = dicePool(d, week).fresh;
    if (!pool.length) { d.cur = null; return; }
    var cand = pool.filter(function (r) { return d.seen.indexOf(r.id) < 0; });
    if (!cand.length) { d.seen = d.cur ? [d.cur] : []; cand = pool.filter(function (r) { return d.seen.indexOf(r.id) < 0; }); if (!cand.length) cand = pool; }
    var pick = cand[Math.floor(Math.random() * cand.length)];
    d.cur = pick.id; d.seen.push(pick.id);
  }
  function diceEl(ds, slot, key) {
    var Cap = capOf(slot);
    var d = diceInit(key, slot, ds);
    var save = function () { setSF(ds, slot, { tm: d.tm, em: d.e, l: d.l, x: d.x }); d.cur = null; d.seen = []; renderMeal(); };
    var tSel = h("div", { class: "scrow" }, h("span", { class: "zl" }, "Schnell"),
      scaleInput("🕐", d.tm, "Zeit höchstens", function (n) { d.tm = n; save(); }),
      h("span", { class: "hint" }, d.tm ? "bis " + TIME_CATS[d.tm - 1].short : "egal"));
    var eSel = h("div", { class: "scrow" }, h("span", { class: "zl" }, "Aufwand"),
      scaleInput("⚡", d.e, "Aufwand höchstens", function (n) { d.e = n; save(); }),
      h("span", { class: "hint" }, d.e ? "höchstens " + EFFORT_NAMES[d.e] : "egal"));
    var lSel = null;
    if (labelDefs.length) {
      lSel = h("div", { class: "scrow" }, h("span", { class: "zl" }, "Label"));
      var lchips = h("span", { class: "lchips", role: "group", "aria-label": "Label, mindestens eines" });
      labelDefs.forEach(function (l) {
        lchips.append(lblChip(l, lblState(d, l.id), function () { lblStep(d, l.id); save(); }));
      });
      lSel.append(lchips, h("span", { class: "hint" }, lblHint(d)));
    }
    var week = {};
    var mon = weekStart(dn(ds));
    for (var j = 0; j < 7; j++) allDishes(plan[dnToStr(mon + j)]).forEach(function (x) { week[x.id] = true; });
    var info = dicePool(d, week), cur = (recipes || []).filter(function (r) { return r.id === d.cur; })[0];
    var unknown = (d.tm || d.e || d.l.length || d.x.length) ? (recipes || []).filter(function (r) { return !(Number(r.minutes) >= 1) && !(Number(r.effort) >= 1); }).length : 0;
    var box = h("div", { class: "dice" },
      tSel, eSel, lSel);
    if (!info.all.length) {
      box.append(h("p", { class: "noneyet" }, d.reste ? "Kein Gericht ist als „gut als Reste“ eingestuft. Stufe Gerichte im Kochbuch unter „Gerichte einstufen“ ein." : (d.tm || d.e || d.l.length || d.x.length) ? "Kein Gericht passt zu diesen Wünschen. Ergänze im Kochbuch Aufwand, Dauer oder Labels oder lockere die Auswahl." : "Lege zuerst im Kochbuch ein Gericht an."));
    } else {
      if (cur) {
        var taken = slotsOf(plan[ds])[slot].some(function (x) { return x.id === cur.id; });
        box.append(h("div", { class: "dicecard" },
          h("div", { class: "dname" }, cur.name, labelsEl(cur)),
          boltEl(cur.effort), clockEl(cur.minutes),
          h("p", { class: "dings" }, ingLine(cur) || "Keine Zutaten eingetragen.")));
      }
      box.append(h("div", { class: "row" },
        cur && !taken ? h("button", { class: "primary", type: "button", onclick: function () {
          var c2 = slotsOf(plan[ds]);
          c2[slot] = c2[slot].concat([{ id: cur.id, name: cur.name }]); c2["out" + Cap] = false; c2["note" + Cap] = ""; c2["listed" + Cap] = false;
          pickDay = null; saveDay(ds, c2); renderMeal();
        } }, "Nehmen") : null,
        h("button", { class: cur ? "linkbtn" : "primary", type: "button", "aria-label": cur ? "Nochmal würfeln" : "Würfeln", onclick: function () { diceRoll(ds, slot, key); renderMeal(); } }, "🎲")));
      box.append(h("p", { class: "foot" }, info.all.length + (info.all.length === 1 ? " Gericht passt" : " Gerichte passen") + (info.fresh.length < info.all.length ? "" : "") + "." + (unknown ? " " + unknown + " ohne Angaben zu Aufwand und Dauer werden bei einem Filter nicht vorgeschlagen." : "")));
    }
    return box;
  }
  var mealOpen = {};
  function dayEl(n, ds, today) {
    var open = !!mealOpen[ds];
    var cls = "day nd" + (n === today ? " today" : "") + (n < today ? " past" : "") + (open ? "" : " folded");
    var head = h("div", { class: "dayhead", onclick: function () { if (open && pickDay && String(pickDay).indexOf(ds + "|") === 0) pickDay = null; mealOpen[ds] = !open; renderMeal(); } },
      h("span", { class: "dtitle" }, h("b", null, WD[(n + 3) % 7]), h("span", null, dayLabel(n))),
      h("button", { class: "dtog", type: "button", "aria-expanded": String(open), "aria-label": WD[(n + 3) % 7] + " " + dayLabel(n) + (open ? " zuklappen" : " aufklappen"), }, open ? "▾" : "▸"));
    if (!open) {
      var st = slotsOf(plan[ds]);
      var part = function (sl, tag) {
        var c = capOf(sl), row = h("span", null, tag + " ");
        if (sl === "dinner" && st.cook) row.append("🍲 ");
        if (sl === "lunch" && restActive(ds, st)) { row.append("↩ Reste" + (restText(ds) ? " " + restText(ds) : "")); if (!st[sl].length && !st.outLunch) return row; row.append(" · "); }
        if (!st[sl].length) { row.append(st["out" + c] ? "Auswärts" : "–"); return row; }
        st[sl].forEach(function (d, i) {
          var rec = (recipes || []).filter(function (r) { return r.id === d.id; })[0];
          row.append((i ? (d.side ? " + " : ", ") : "") + (rec ? rec.name : d.name));
          if (d.who === "F" || d.who === "C") row.append(" ", h("span", { class: "whob w" + d.who + " sm" }, d.who));
          var m = miniScales(rec); if (m) row.append(" ", m);
        });
        return row;
      };
      return h("div", { class: cls }, head, h("div", { class: "dmeals dsum" }, part("lunch", "M:"), part("dinner", "A:")));
    }
    return h("div", { class: cls }, head, h("div", { class: "dmeals" }, slotEl(ds, "lunch"), slotEl(ds, "dinner")));
  }
  try { localStorage.removeItem("pp-dice-lunch"); localStorage.removeItem("pp-dice-dinner"); } catch (e) {}
  var lastDishKey = null;
  function renderMeal() {
    var dk = /\|(dish|side)$/.test(String(pickDay)) ? pickDay : null;
    if (dk !== lastDishKey) { pickF.q = ""; lastDishKey = dk; }
    var box = $("mealdays");
    box.replaceChildren(); $("mealtools").replaceChildren();
    var mon = weekStart(dn(todayStr())) + weekOffset * 7;
    var today = dn(todayStr());
    $("weeklabel").textContent = (weekOffset === 0 ? "Diese Woche · " : "") + dayLabel(mon) + " – " + dayLabel(mon + 6);
    $("weektoday").hidden = weekOffset === 0;
    if (!planLoaded || recipes === null) { $("mealhead").textContent = "Essensplan wird geladen …"; $("mealshop").hidden = true; return; }
    var wr = weekRollEl(mon, today); if (wr) box.append(wr);
    var total = 0, outN = 0, ids = {}, pendSlots = [], allSlots = [], pendIds = {};
    for (var i = 0; i < 7; i++) {
      var n = mon + i, ds = dnToStr(n);
      var st = slotsOf(plan[ds]);
      var dishes = st.lunch.concat(st.dinner);
      total += dishes.length;
      outN += (st.outLunch && st.kindLunch === "out" ? 1 : 0) + (st.outDinner && st.kindDinner === "out" ? 1 : 0);
      dishes.forEach(function (d) { ids[d.id] = true; });
      if (n >= today) SLOTS.forEach(function (s0) { var sp = [s0, capOf(s0)];
        if (!st[sp[0]].length) return;
        allSlots.push({ ds: ds, slot: sp[0] });
        if (!st["listed" + sp[1]]) { pendSlots.push({ ds: ds, slot: sp[0] }); st[sp[0]].forEach(function (d) { pendIds[d.id] = true; }); }
      });
      box.append(dayEl(n, ds, today));
    }
    var txt = total === 0 ? "Noch nichts geplant" : total === 1 ? "1 Gericht geplant" : total + " Gerichte geplant";
    if (outN) txt += " · " + outN + "× auswärts";
    if (total === 0 && outN) txt = outN + "× auswärts, sonst noch nichts geplant";
    $("mealhead").textContent = txt;
    var known = function (id) { return recipes.some(function (r) { return r.id === id; }); };
    mealIds = Object.keys(pendIds).filter(known);
    mealCtx = { slots: pendSlots, all: allSlots, allIds: Object.keys(ids).filter(known) };
    var nPend = pendSlots.reduce(function (a, sp) { return a + slotsOf(plan[sp.ds])[sp.slot].length; }, 0);
    $("mealshop").hidden = !mealIds.length;
    $("mealshop").textContent = "Woche festlegen und Zutaten prüfen (" + nPend + (nPend === 1 ? " Gericht" : " Gerichte") + ")";
    var done = !mealIds.length && allSlots.length > 0;
    $("mealshopnote").hidden = !done;
    $("mealshopagain").hidden = !done;
  }

  /* ---------- Kalender ---------- */
  var MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
  var WDLONG = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
  var WHO_NAMES = { F: "F", C: "C", B: "Gemeinsam" };
  function evWho(e) { return e.who === "F" ? "F" : e.who === "C" ? "C" : "B"; }
  function evEndStr(e) { return e.endDate && String(e.endDate) > String(e.date) ? String(e.endDate) : String(e.date); }
  function isAllDay(e) { return e.allDay === true || !e.start; }
  function repStep(e) {
    var n = Math.max(1, Math.min(999, Math.round(Number(e.repEvery)) || 1));
    return { d: e.repUnit === "d" ? n : e.repUnit === "w" ? 7 * n : 0, m: e.repUnit === "m" ? n : e.repUnit === "j" ? 12 * n : 0 };
  }
  function isRepeating(e) { return e && (e.repUnit === "d" || e.repUnit === "w" || e.repUnit === "m" || e.repUnit === "j"); }
  /* Startdatum der Wiederholung, die den Tag ds abdeckt (oder null) */
  function occCovering(e, ds) {
    var s0 = String(e.date), d0 = dn(s0), x = dn(ds), len = dn(evEndStr(e)) - d0, st = repStep(e);
    var until = e.repUntil ? String(e.repUntil) : "", skip = Array.isArray(e.repSkip) ? e.repSkip : [];
    if (x < d0) return null;
    var cands = [], j;
    if (st.d) {
      var k = Math.floor((x - d0) / st.d);
      for (j = k; j >= 0 && j >= k - Math.ceil(len / st.d) - 1; j--) cands.push(dnToStr(d0 + j * st.d));
    } else if (st.m) {
      var a = s0.split("-").map(Number), b = ds.split("-").map(Number), od = a[2];
      var md = (b[0] - a[0]) * 12 + (b[1] - a[1]), kk = Math.floor(md / st.m);
      for (j = kk; j >= 0 && j >= kk - 2; j--) cands.push(addMonthsStr(s0, j * st.m, od));
    }
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i], cn = dn(c);
      if (cn <= x && x <= cn + len && (!until || c <= until) && skip.indexOf(c) < 0) return c;
    }
    return null;
  }
  function eventsOn(ds) {
    var list = [];
    events.forEach(function (e) {
      if (!e.date) return;
      if (isRepeating(e)) {
        var s = occCovering(e, ds);
        if (s) {
          var len = dn(evEndStr(e)) - dn(String(e.date));
          list.push(Object.assign({}, e, { date: s, endDate: len > 0 ? dnToStr(dn(s) + len) : "", occDate: s, master: e }));
        }
      } else if (String(e.date) <= ds && ds <= evEndStr(e)) list.push(e);
    });
    return list.sort(function (a, b) {
      var aa = isAllDay(a), bb = isAllDay(b);
      if (aa !== bb) return aa ? -1 : 1;
      return String(a.start || "").localeCompare(String(b.start || "")) || String(a.title || "").localeCompare(String(b.title || ""), "de");
    });
  }
  function isoWeek(n) {
    var th = n - ((n + 3) % 7) + 3;
    var y = new Date(th * 864e5).getUTCFullYear();
    return Math.floor((th - Math.round(Date.UTC(y, 0, 1) / 864e5)) / 7) + 1;
  }
  function evTimeText(e) {
    var multi = evEndStr(e) !== String(e.date);
    var t = isAllDay(e) ? "ganztägig" : e.start + (e.end ? "–" + e.end : "");
    return multi ? t + " · " + fmt(String(e.date)) + "–" + fmt(evEndStr(e)) : t;
  }
  function evRow(e, onOpen) {
    var w = evWho(e);
    return h("button", { class: "evrow " + w + (e.id && isNewId("ev", e.id + (e.occDate || "")) ? " glidein" : ""), type: "button", onclick: onOpen || function () { openEv(e, null); } },
      h("span", { class: "evtop" }, h("span", { class: "evtime" }, evTimeText(e)), h("span", { class: "evwho " + w }, WHO_NAMES[w])),
      h("span", { class: "evtitle" }, e.title || "Termin"),
      e.place ? h("span", { class: "evplace" }, e.place) : null);
  }
  function calHeadline() {
    var t = todayStr(), now = eventsOn(t).length;
    var next = null;
    for (var ni = 1; ni <= 366 && !next; ni++) {
      var nds = dnToStr(dn(t) + ni);
      next = eventsOn(nds).filter(function (e) { return String(e.date) === nds; })[0] || null;
    }
    var txt = now === 0 ? "Heute keine Termine" : now === 1 ? "Heute 1 Termin" : "Heute " + now + " Termine";
    if (next) { var nn = dn(String(next.date)); txt += " · als Nächstes: " + (next.title || "Termin") + ", " + WD[(nn + 3) % 7] + " " + fmt(String(next.date)); }
    return txt;
  }
  function renderCal() {
    if (!calAnchor) { calAnchor = calSel = dn(todayStr()); }
    var head = $("calhead");
    var grid = $("calgrid"), det = $("caldet");
    grid.replaceChildren(); det.replaceChildren();
    if (dbMissing) { head.textContent = "Kalender"; grid.append(h("div", { class: "banner" }, h("p", null, connText()))); return; }
    if (!eventsLoaded) { head.textContent = "Kalender wird geladen …"; return; }
    head.textContent = calHeadline();
    Array.prototype.forEach.call($("calmode").children, function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-v") === calMode)); });
    var today = dn(todayStr());
    var d = new Date(calAnchor * 864e5), y = d.getUTCFullYear(), m = d.getUTCMonth();
    if (calMode === "month") {
      $("callabel").textContent = MONTHS[m] + " " + y;
      var first = Math.round(Date.UTC(y, m, 1) / 864e5), last = Math.round(Date.UTC(y, m + 1, 0) / 864e5);
      var from = weekStart(first), to = weekStart(last) + 6;
      var g = h("div", { class: "calgrid", role: "grid", "aria-label": MONTHS[m] + " " + y });
      WD.forEach(function (w) { g.append(h("div", { class: "calwd", role: "columnheader" }, w)); });
      for (var n = from; n <= to; n++) {
        (function (n) {
          var ds = dnToStr(n), evs = eventsOn(ds), dd = new Date(n * 864e5);
          var cls = "cell" + (dd.getUTCMonth() !== m ? " other" : "") + (n === today ? " today" : "") + (n === calSel ? " sel" : "");
          var box = h("div", { class: "evs" });
          evs.slice(0, 3).forEach(function (e) { box.append(h("span", { class: "evb " + evWho(e) }, e.title || "Termin")); });
          if (evs.length > 3) box.append(h("span", { class: "evmore" }, "+" + (evs.length - 3)));
          g.append(h("button", { class: cls, type: "button", role: "gridcell", "aria-label": WDLONG[(n + 3) % 7] + " " + dayLabel(n) + ", " + (evs.length === 0 ? "keine Termine" : evs.length === 1 ? "1 Termin" : evs.length + " Termine"),
            "aria-pressed": String(n === calSel), onclick: function () { calSel = n; renderCal(); } },
            h("span", { class: "dnum" }, String(dd.getUTCDate())), box));
        })(n);
      }
      grid.append(g);
      var sds = dnToStr(calSel), sevs = eventsOn(sds);
      var panel = h("div", { class: "panel" }, h("h2", null, WDLONG[(calSel + 3) % 7] + ", " + dayLabel(calSel) + (calSel === today ? " · heute" : "")));
      if (!sevs.length) panel.append(h("p", { class: "noneyet" }, "Keine Termine an diesem Tag."));
      else { var lst = h("div", { class: "evlist" }); sevs.forEach(function (e) { lst.append(evRow(e)); }); panel.append(lst); }
      panel.append(h("div", { class: "row" }, h("button", { class: "primary", type: "button", onclick: function () { openEv(null, sds); } }, "+ Termin eintragen")));
      det.append(panel);
    } else if (calMode === "week") {
      renderWeekGrid(grid);
    } else {
      var mon = weekStart(calAnchor);
      $("callabel").textContent = "KW " + isoWeek(mon) + " · " + dayLabel(mon) + " – " + dayLabel(mon + 6);
      for (var i = 0; i < 7; i++) {
        (function (n) {
          var ds = dnToStr(n), evs = eventsOn(ds);
          var past = n < today, folded = past && !calOpen[ds];
          var card = h("div", { class: "wday" + (n === today ? " today" : "") + (past ? " past" : "") + (folded ? " folded" : "") });
          var head = h("div", { class: "whead" });
          if (past) head.append(h("button", { class: "wtog", type: "button", "aria-expanded": String(!folded), "aria-label": WDLONG[(n + 3) % 7] + " " + dayLabel(n) + (folded ? " aufklappen" : " zuklappen") },
            h("b", null, WDLONG[(n + 3) % 7]), h("span", null, dayLabel(n)), h("span", { class: "chev", "aria-hidden": "true" }, folded ? "▸" : "▾")));
          else head.append(h("b", null, WDLONG[(n + 3) % 7]), h("span", null, dayLabel(n)));
          if (folded) head.append(h("span", { class: "wsum" }, evs.length ? evs.length + (evs.length === 1 ? " Termin" : " Termine") : "keine Termine"));
          else head.append(h("button", { class: "linkbtn", type: "button", onclick: function () { openEv(null, ds); } }, "+ Termin"));
          if (past) {   // ganze Kopfzeile klappt auf/zu (außer „+ Termin“)
            head.classList.add("tapall");
            head.addEventListener("click", function (e) {
              if (e.target.closest && e.target.closest(".linkbtn")) return;
              if (calOpen[ds]) delete calOpen[ds]; else calOpen[ds] = true;
              renderCal();
            });
          }
          card.append(head);
          if (!folded) {
            if (!evs.length) card.append(h("p", { class: "noneyet" }, "Keine Termine"));
            else { var lst = h("div", { class: "evlist" }); evs.forEach(function (e) { lst.append(evRow(e)); }); card.append(lst); }
          }
          grid.append(card);
        })(mon + i);
      }
    }
  }
  /* ---------- Kalender: .ics importieren und exportieren ---------- */
  function icsUnescape(v) { return String(v || "").replace(/\\[nN]/g, " ").replace(/\\([,;\\])/g, "$1").replace(/\s+/g, " ").trim(); }
  function icsHash(str) {
    var a = 5381, b = 52711;
    for (var i = 0; i < str.length; i++) { var c = str.charCodeAt(i); a = (Math.imul(a, 33) ^ c) >>> 0; b = (Math.imul(b, 131) + c) >>> 0; }
    return "i" + a.toString(36) + b.toString(36);
  }
  /* Zeitangabe -> { n: Tag-Nummer, min: Minuten seit Mitternacht oder -1 bei ganztägig } in Ortszeit */
  function icsTime(val, params) {
    val = String(val || "").trim();
    var m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(val);
    if (!m) return null;
    var allDay = /VALUE=DATE(?!-)/i.test(params || "") || m[4] === undefined;
    if (allDay) return { n: Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5), min: -1 };
    if (m[7]) {
      var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)));
      return { n: Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5), min: d.getHours() * 60 + d.getMinutes() };
    }
    return { n: Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5), min: +m[4] * 60 + +m[5] };
  }
  function icsDuration(v) {
    var m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/.exec(String(v || "").trim());
    if (!m) return null;
    return (+(m[1] || 0)) * 10080 + (+(m[2] || 0)) * 1440 + (+(m[3] || 0)) * 60 + (+(m[4] || 0));
  }
  var ICS_DAYS = { MO: 0, TU: 1, WE: 2, TH: 3, FR: 4, SA: 5, SU: 6 };
  function icsOccurrences(ev, winFrom, winTo) {
    var r = ev.rrule, s0 = ev.s.n, out = [];
    if (!r) return [s0];
    var f = r.FREQ, step = Math.max(1, parseInt(r.INTERVAL, 10) || 1), count = r.COUNT ? parseInt(r.COUNT, 10) : 0;
    var until = null;
    if (r.UNTIL) { var u = icsTime(r.UNTIL, ""); if (u) until = u.n; }
    var limit = Math.min(winTo, until === null ? winTo : until);
    var byday = r.BYDAY ? r.BYDAY.split(",") : [];
    var seen = 0, guard = 0;
    function take(n) { if (n < s0) return true; seen++; if (n >= winFrom && n <= limit) out.push(n); return !(count && seen >= count); }
    var dt0 = new Date(s0 * 864e5), y0 = dt0.getUTCFullYear(), m0 = dt0.getUTCMonth(), d0 = dt0.getUTCDate();
    if (f === "DAILY") {
      for (var n = s0; n <= limit && guard < 4000; n += step, guard++) if (!take(n)) break;
    } else if (f === "WEEKLY") {
      var days = byday.length ? byday.map(function (x) { return ICS_DAYS[x.slice(-2)]; }).filter(function (x) { return x !== undefined; }).sort() : [(s0 + 3) % 7];
      var w0 = weekStart(s0), stop = false;
      for (var w = 0; !stop && guard < 3000; w++, guard++) {
        var base = w0 + w * 7 * step;
        if (base > limit) break;
        for (var di = 0; di < days.length; di++) { if (!take(base + days[di])) { stop = true; break; } }
      }
    } else if (f === "MONTHLY") {
      var bmd = r.BYMONTHDAY ? r.BYMONTHDAY.split(",").map(Number) : null, stop2 = false;
      for (var k = 0; !stop2 && guard < 1500; k += step, guard++) {
        var mm = m0 + k, yy = y0 + Math.floor(mm / 12); mm = ((mm % 12) + 12) % 12;
        var first = Math.round(Date.UTC(yy, mm, 1) / 864e5), dim = daysIn(yy, mm + 1);
        if (first > limit) break;
        var cands = [];
        if (bmd) bmd.forEach(function (d) { if (d > 0 && d <= dim) cands.push(first + d - 1); else if (d < 0 && -d <= dim) cands.push(first + dim + d); });
        else if (byday.length) {
          byday.forEach(function (x) {
            var mt = /^([+-]?\d)?(MO|TU|WE|TH|FR|SA|SU)$/.exec(x); if (!mt) return;
            var wd = ICS_DAYS[mt[2]], ord = mt[1] ? parseInt(mt[1], 10) : 0, list = [];
            for (var d2 = 0; d2 < dim; d2++) if ((first + d2 + 3) % 7 === wd) list.push(first + d2);
            if (!ord) cands = cands.concat(list); else if (ord > 0 && list[ord - 1] !== undefined) cands.push(list[ord - 1]); else if (ord < 0 && list[list.length + ord] !== undefined) cands.push(list[list.length + ord]);
          });
        } else if (d0 <= dim) cands.push(first + d0 - 1);
        cands.sort(function (a, b) { return a - b; });
        for (var ci = 0; ci < cands.length; ci++) { if (!take(cands[ci])) { stop2 = true; break; } }
      }
    } else if (f === "YEARLY") {
      for (var yk = 0; guard < 300; yk += step, guard++) {
        var y2 = y0 + yk;
        if (Math.round(Date.UTC(y2, 0, 1) / 864e5) > limit) break;
        if (d0 > daysIn(y2, m0 + 1)) continue;
        if (!take(Math.round(Date.UTC(y2, m0, d0) / 864e5))) break;
      }
    } else return [s0];
    return out;
  }
  function parseIcs(text, includePast) {
    var lines = String(text).replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n");
    var vevents = [], cur = null, alarm = 0;
    lines.forEach(function (line) {
      if (/^BEGIN:VALARM/i.test(line)) { alarm++; return; }
      if (/^END:VALARM/i.test(line)) { alarm = Math.max(0, alarm - 1); return; }
      if (/^BEGIN:VEVENT/i.test(line)) { cur = { ex: [] }; return; }
      if (/^END:VEVENT/i.test(line)) { if (cur) vevents.push(cur); cur = null; return; }
      if (!cur || alarm) return;
      var i = line.indexOf(":"); if (i < 1) return;
      var head = line.slice(0, i).split(";"), name = head[0].toUpperCase(), params = head.slice(1).join(";"), val = line.slice(i + 1);
      if (name === "DTSTART") cur.s = icsTime(val, params);
      else if (name === "DTEND") cur.e = icsTime(val, params);
      else if (name === "DURATION") cur.dur = icsDuration(val);
      else if (name === "SUMMARY") cur.title = icsUnescape(val);
      else if (name === "LOCATION") cur.place = icsUnescape(val);
      else if (name === "DESCRIPTION") cur.note = icsUnescape(val);
      else if (name === "UID") cur.uid = val.trim();
      else if (name === "STATUS") cur.status = val.trim().toUpperCase();
      else if (name === "RECURRENCE-ID") cur.recId = icsTime(val, params);
      else if (name === "EXDATE") val.split(",").forEach(function (v) { var t = icsTime(v, params); if (t) cur.ex.push(t.n); });
      else if (name === "RRULE") { var o = {}; val.split(";").forEach(function (kv) { var j = kv.indexOf("="); if (j > 0) o[kv.slice(0, j).toUpperCase()] = kv.slice(j + 1).toUpperCase(); }); cur.rrule = o; }
    });
    var today = dn(todayStr()), winFrom = includePast ? today - 3650 : today - 30, winTo = today + 730;
    var overrides = {};
    vevents.forEach(function (v) { if (v.recId && v.uid) overrides[v.uid + "|" + v.recId.n] = true; });
    var res = [], recurring = 0, cancelled = 0, bad = 0;
    vevents.forEach(function (v, idx) {
      if (!v.s) { bad++; return; }
      if (v.status === "CANCELLED") { cancelled++; return; }
      var uid = v.uid || ("ohne-uid-" + idx + "-" + (v.title || ""));
      var allDay = v.s.min < 0;
      var spanMin;   // Dauer in Minuten (zeitgebunden) bzw. Tage (ganztägig)
      if (allDay) spanMin = v.e && v.e.n > v.s.n ? v.e.n - v.s.n : v.dur ? Math.max(1, Math.round(v.dur / 1440)) : 1;
      else if (v.e && v.e.min >= 0) spanMin = (v.e.n * 1440 + v.e.min) - (v.s.n * 1440 + v.s.min);
      else spanMin = v.dur || 0;
      if (spanMin < 0) spanMin = 0;
      var occ = v.rrule ? icsOccurrences(v, winFrom, winTo) : [v.s.n];
      if (v.rrule) recurring++;
      occ.forEach(function (n) {
        if (v.rrule && (v.ex.indexOf(n) >= 0 || (!v.recId && overrides[uid + "|" + n]))) return;
        var endN, st = "", en = "";
        if (allDay) endN = n + spanMin - 1;
        else {
          var total = v.s.min + spanMin; endN = n + Math.floor(total / 1440);
          st = pad(Math.floor(v.s.min / 60)) + ":" + pad(v.s.min % 60);
          if (spanMin > 0) { var em = total % 1440; en = pad(Math.floor(em / 60)) + ":" + pad(em % 60); }
        }
        if (!v.rrule && !includePast && endN < today - 30) return;
        res.push({ id: icsHash(uid + "|" + n), data: {
          title: (v.title || "Termin").slice(0, 80), date: dnToStr(n), endDate: endN > n ? dnToStr(endN) : "", allDay: allDay,
          start: st, end: en, place: (v.place || "").slice(0, 60), note: (v.note || "").slice(0, 200), imported: true
        } });
      });
    });
    var dedupe = {}; res = res.filter(function (x) { if (dedupe[x.id]) return false; dedupe[x.id] = true; return true; });
    res.sort(function (a, b) { return a.data.date.localeCompare(b.data.date) || a.data.start.localeCompare(b.data.start); });
    return { events: res, recurring: recurring, cancelled: cancelled, bad: bad };
  }
  function icsStatus(msg, isErr) { var el = $("icsstatus"); el.textContent = msg || ""; el.className = "meta" + (isErr ? " err" : ""); }
  var pendingIcs = null;
  function renderIcsConfirm() {
    var box = $("icsconfirm");
    box.replaceChildren();
    if (!pendingIcs) { box.hidden = true; return; }
    box.hidden = false;
    var n = pendingIcs.events.length;
    var sample = h("ul", { class: "icssample" });
    pendingIcs.events.slice(0, 5).forEach(function (x) { sample.append(h("li", null, fmt(x.data.date) + " · " + x.data.title)); });
    box.append(h("div", { class: "panel" },
      h("p", null, n + (n === 1 ? " Termin" : " Termine") + " gefunden" + (pendingIcs.recurring ? " (" + pendingIcs.recurring + " wiederkehrende, auf einzelne Tage bis in 2 Jahre ausgerollt)" : "") + ". Beispiele:"),
      sample,
      h("p", { class: "fair" }, "Sie gehören zu: " + WHO_NAMES[$("icswho").value] + ". Erneutes Importieren derselben Datei erzeugt keine Doppelten, sondern aktualisiert die Termine."),
      h("div", { class: "row" },
        h("button", { class: "primary", type: "button", onclick: runIcsImport }, n + " Termine importieren"),
        h("button", { class: "linkbtn", type: "button", onclick: function () { pendingIcs = null; renderIcsConfirm(); } }, "Abbrechen"))));
  }
  function readIcsFile(file) {
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) { icsStatus("Die Datei ist zu groß (mehr als 3 MB).", true); return; }
    var r = new FileReader();
    r.onload = function () {
      try {
        var text = String(r.result);
        if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error("format");
        var res = parseIcs(text, $("icspast").checked);
        if (!res.events.length) { icsStatus("Es wurden keine passenden Termine gefunden" + (res.cancelled ? " (" + res.cancelled + " abgesagte übersprungen)" : "") + ". Ältere Termine werden nur mit dem Häkchen „Auch vergangene Termine“ importiert.", true); return; }
        if (res.events.length > 2000) { icsStatus("Das sind zu viele Termine (" + res.events.length + "). Entferne das Häkchen bei „Auch vergangene Termine“ oder teile die Datei auf.", true); return; }
        pendingIcs = res; icsStatus(""); renderIcsConfirm();
      } catch (e) { icsStatus("Das ist keine gültige Kalenderdatei (.ics).", true); }
    };
    r.onerror = function () { icsStatus("Die Datei konnte nicht gelesen werden.", true); };
    r.readAsText(file);
  }
  function runIcsImport() {
    if (!db || !pendingIcs) return;
    var who = $("icswho").value, now = Date.now(), list = pendingIcs.events, n = list.length;
    var ops = list.map(function (x) { return { c: "events", id: x.id, data: Object.assign({ who: who, by: me || "", at: now }, x.data) }; });
    pendingIcs = null; renderIcsConfirm();
    icsStatus("Import läuft …");
    runBatches(ops).then(function () { icsStatus(n + " Termine importiert."); toast(n + " Termine importiert."); })
      .catch(function (e) { icsStatus("Import fehlgeschlagen" + (e && e.code ? " (" + e.code + ")" : "") + (e && e.code === "23514" ? ". Das einmalige Datenbank-Update für den Kalender fehlt noch." : "."), true); });
  }
  function icsEsc(v) { return String(v || "").replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n"); }
  function icsFold(line) {
    var out = [], bytes = 0, cur = "";
    Array.from(line).forEach(function (ch) {
      var b = new TextEncoder().encode(ch).length;
      if (bytes + b > 73) { out.push(cur); cur = " " + ch; bytes = 1 + b; } else { cur += ch; bytes += b; }
    });
    out.push(cur);
    return out.join("\r\n");
  }
  function exportIcs() {
    var f = $("icsexwho").value;
    var list = events.filter(function (e) { return f === "all" || evWho(e) === f; });
    if (!list.length) { icsStatus("Es gibt keine Termine zum Exportieren.", true); return; }
    var stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
    var L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Haushalt F und C//DE", "CALSCALE:GREGORIAN"];
    list.forEach(function (e) {
      var ds = String(e.date).replace(/-/g, ""), end = evEndStr(e).replace(/-/g, "");
      L.push("BEGIN:VEVENT", "UID:" + e.id + "@haushalt", "DTSTAMP:" + stamp);
      if (isAllDay(e)) {
        var endEx = dnToStr(dn(evEndStr(e)) + 1).replace(/-/g, "");
        L.push("DTSTART;VALUE=DATE:" + ds, "DTEND;VALUE=DATE:" + endEx);
      } else {
        L.push("DTSTART:" + ds + "T" + String(e.start).replace(":", "") + "00");
        L.push("DTEND:" + end + "T" + String(e.end || e.start).replace(":", "") + "00");
      }
      if (isRepeating(e)) {
        var fq = { d: "DAILY", w: "WEEKLY", m: "MONTHLY", j: "YEARLY" }[e.repUnit], rule = "FREQ=" + fq + ";INTERVAL=" + (Math.round(Number(e.repEvery)) || 1);
        if (e.repUntil) rule += ";UNTIL=" + String(e.repUntil).replace(/-/g, "") + (isAllDay(e) ? "" : "T235959");
        L.push("RRULE:" + rule);
        (Array.isArray(e.repSkip) ? e.repSkip : []).forEach(function (sk) {
          var sd = String(sk).replace(/-/g, "");
          L.push(isAllDay(e) ? "EXDATE;VALUE=DATE:" + sd : "EXDATE:" + sd + "T" + String(e.start).replace(":", "") + "00");
        });
      }
      L.push("SUMMARY:" + icsEsc((WHO_NAMES[evWho(e)] === "Gemeinsam" ? "" : "[" + evWho(e) + "] ") + (e.title || "Termin")));
      if (e.place) L.push("LOCATION:" + icsEsc(e.place));
      if (e.note) L.push("DESCRIPTION:" + icsEsc(e.note));
      L.push("END:VEVENT");
    });
    L.push("END:VCALENDAR");
    var blob = new Blob([L.map(icsFold).join("\r\n") + "\r\n"], { type: "text/calendar" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "haushalt-termine-" + todayStr() + ".ics";
    document.body.append(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    icsStatus(list.length + " Termine exportiert.");
  }
  var confirmIcsClear = false;
  function clearImported() {
    var imp = events.filter(function (e) { return e.imported === true; });
    if (!imp.length) { icsStatus("Es gibt keine importierten Termine."); return; }
    if (!confirmIcsClear) { confirmIcsClear = true; $("icsclear").textContent = "Ja, " + imp.length + " importierte Termine löschen"; $("icsclear").className = "linkbtn danger"; return; }
    confirmIcsClear = false; $("icsclear").textContent = "Alle importierten Termine löschen"; $("icsclear").className = "linkbtn";
    icsStatus("Löschen läuft …");
    var chain = Promise.resolve();
    for (var i = 0; i < imp.length; i += 20) (function (part) {
      chain = chain.then(function () { return Promise.all(part.map(function (e) { return db.doc("events/" + e.id).delete(); })); });
    })(imp.slice(i, i + 20));
    chain.then(function () { icsStatus(imp.length + " importierte Termine gelöscht."); }).catch(function (e) { icsStatus("Löschen fehlgeschlagen.", true); writeFail(e); });
  }

  /* Wochenraster: 7 Spalten, Zeitstrahl links, Termine als Blöcke */
  var WG_H = 44;   // Pixel pro Stunde
  function tmin(t) { var m = /^(\d{1,2}):(\d\d)/.exec(String(t || "")); return m ? +m[1] * 60 + +m[2] : null; }

  /* Termin in der Wochenansicht gedrückt halten und verschieben (Tag und Uhrzeit, in 15-Minuten-Schritten) */
  function weekMove(blk, t, ci, colEls, lo, hi, H, mon) {
    var e = t.e, tid = null, drag = null, sx = 0, sy = 0, moved = false;
    function fmtMin(m) { return pad(Math.floor(m / 60)) + ":" + pad(m % 60); }
    function target(ev) {
      var r0 = colEls[0].getBoundingClientRect(), cw = colEls[1] ? colEls[1].getBoundingClientRect().left - r0.left : r0.width;
      var idx = Math.max(0, Math.min(6, Math.floor((ev.clientX - r0.left) / cw)));
      var dur = t.b - t.a, na = t.a + Math.round((ev.clientY - sy) / H * 60 / 15) * 15;
      na = Math.max(lo, Math.min(hi - dur, na));
      return { idx: idx, a: na, cw: cw };
    }
    function stop() { clearTimeout(tid); tid = null; document.removeEventListener("touchmove", block, { passive: false }); }
    function block(ev) { if (drag) ev.preventDefault(); }
    blk.addEventListener("contextmenu", function (ev) { ev.preventDefault(); });
    blk.addEventListener("pointerdown", function (ev) {
      if (ev.button > 0) return;
      sx = ev.clientX; sy = ev.clientY; moved = false;
      stop();
      tid = setTimeout(function () {
        tid = null;
        if (e.master || isRepeating(e)) { toast("Wiederholende Termine verschiebst du über „Bearbeiten“."); return; }
        drag = { id: ev.pointerId }; blk.classList.add("moving");
        try { blk.setPointerCapture(ev.pointerId); } catch (x) {}
        document.addEventListener("touchmove", block, { passive: false });
        if (navigator.vibrate) try { navigator.vibrate(15); } catch (x) {}
      }, 450);
    });
    blk.addEventListener("pointermove", function (ev) {
      if (!drag) { if (tid && (Math.abs(ev.clientX - sx) > 8 || Math.abs(ev.clientY - sy) > 8)) stop(); return; }
      moved = true;
      var g = target(ev);
      blk.style.transform = "translate(" + ((g.idx - ci) * g.cw) + "px," + ((g.a - t.a) / 60 * H) + "px)";
    });
    function end(ev, cancel) {
      stop();
      if (!drag) return;
      var g = target(ev); drag = null; blk.classList.remove("moving"); blk.style.transform = "";
      try { blk.releasePointerCapture(ev.pointerId); } catch (x) {}
      if (cancel || !moved || (g.idx === ci && g.a === t.a) || !db) return;
      var old = { date: e.date, start: e.start || "", end: e.end || "" }, dur = t.b - t.a;
      var patch = { date: dnToStr(mon + g.idx), start: fmtMin(g.a) };
      if (e.end) patch.end = fmtMin(g.a + dur);
      var ref = db.doc("events/" + e.id);
      ref.update(patch).then(function () {
        toast("Termin verschoben: " + WD[(mon + g.idx + 3) % 7] + " " + fmt(patch.date) + ", " + patch.start + " Uhr.", "Rückgängig", function () { ref.update(old).catch(writeFail); });
      }).catch(writeFail);
    }
    blk.addEventListener("pointerup", function (ev) { var was = !!drag; end(ev, false); if (was && moved) { blk.dataset.nox = "1"; setTimeout(function () { delete blk.dataset.nox; }, 50); } });
    blk.addEventListener("pointercancel", function (ev) { end(ev, true); });
    blk.addEventListener("click", function (ev) { if (blk.dataset.nox) { ev.stopImmediatePropagation(); ev.preventDefault(); } }, true);
  }
  function renderWeekGrid(grid) {
    var mon = weekStart(calAnchor), today = dn(todayStr());
    $("callabel").textContent = "KW " + isoWeek(mon) + " · " + dayLabel(mon) + " – " + dayLabel(mon + 6);
    var cols = [], lo = 7 * 60, hi = 21 * 60, anyAllDay = false;
    for (var i = 0; i < 7; i++) {
      var ds = dnToStr(mon + i), strip = [], timed = [];
      eventsOn(ds).forEach(function (e) {
        var multi = evEndStr(e) !== String(e.date);
        if (isAllDay(e) || multi) { strip.push(e); anyAllDay = true; return; }
        var a = tmin(e.start); if (a === null) { strip.push(e); anyAllDay = true; return; }
        var b = tmin(e.end); if (b === null || b <= a) b = Math.min(a + 60, 24 * 60);
        lo = Math.min(lo, Math.floor(a / 60) * 60); hi = Math.max(hi, Math.ceil(b / 60) * 60);
        timed.push({ e: e, a: a, b: b });
      });
      /* Spuren für Überschneidungen */
      timed.sort(function (x, y) { return x.a - y.a || x.b - y.b; });
      var cluster = [], clusterEnd = -1;
      function flush() { var n = cluster.reduce(function (m, t) { return Math.max(m, t.lane + 1); }, 1); cluster.forEach(function (t) { t.lanes = n; }); cluster = []; }
      timed.forEach(function (t) {
        if (t.a >= clusterEnd) { flush(); clusterEnd = -1; }
        var used = {}; cluster.forEach(function (c) { if (c.b > t.a) used[c.lane] = true; });
        var l = 0; while (used[l]) l++;
        t.lane = l; cluster.push(t); clusterEnd = Math.max(clusterEnd, t.b);
      });
      flush();
      cols.push({ n: mon + i, ds: ds, strip: strip, timed: timed });
    }
    var H = WG_H, box = h("div", { class: "wgrid", role: "group", "aria-label": "Wochenansicht" });
    /* Kopfzeile */
    var hd = h("div", { class: "wg-head" }, h("span", { class: "wg-gut" }));
    cols.forEach(function (c) {
      hd.append(h("div", { class: "wg-dh" + (c.n === today ? " today" : "") }, h("span", null, WD[(c.n + 3) % 7]), h("b", null, String(new Date(c.n * 864e5).getUTCDate()))));
    });
    box.append(hd);
    /* ganztägige Termine */
    if (anyAllDay) {
      var st = h("div", { class: "wg-strip" }, h("span", { class: "wg-gut" }, "ganzt."));
      cols.forEach(function (c) {
        var cell = h("div", { class: "wg-sc" });
        c.strip.forEach(function (e) { cell.append(h("button", { class: "wg-chip " + evWho(e), type: "button", onclick: function () { openEv(e, null); } }, e.title || "Termin")); });
        st.append(cell);
      });
      box.append(st);
    }
    /* Raster */
    var body = h("div", { class: "wg-body", style: "height:" + ((hi - lo) / 60 * H) + "px" });
    for (var hr = lo / 60; hr < hi / 60; hr++) {
      body.append(h("span", { class: "wg-hl", style: "top:" + ((hr * 60 - lo) / 60 * H) + "px" }), h("span", { class: "wg-ht", style: "top:" + ((hr * 60 - lo) / 60 * H - 7) + "px" }, hr + ":00"));
    }
    var now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
    var colEls = [];
    cols.forEach(function (c, i) {
      var col = h("div", { class: "wg-col" + (c.n === today ? " today" : ""), style: "left:calc(var(--wg-gut) + (100% - var(--wg-gut)) * " + i + " / 7);width:calc((100% - var(--wg-gut)) / 7)" });
      col.addEventListener("click", function (ev) {
        if (ev.target !== col) return;   // nur freie Fläche
        var y = ev.clientY - col.getBoundingClientRect().top, m = lo + Math.floor(y / H) * 60;
        openEv(null, c.ds);
        $("evall").checked = false; syncEvAll();
        var p2 = function (x) { return String(Math.floor(x / 60)).padStart(2, "0") + ":00"; };
        $("evstart").value = p2(m); $("evfinish").value = p2(Math.min(m + 60, 23 * 60));
      });
      c.timed.forEach(function (t) {
        var e = t.e, w = evWho(e), hh = Math.max(20, (t.b - t.a) / 60 * H - 2);
        var blk = h("button", { class: "wg-ev " + w, type: "button", "aria-label": (e.title || "Termin") + ", " + evTimeText(e), onclick: function (ev) { ev.stopPropagation(); openEv(e, null); },
          style: "top:" + ((t.a - lo) / 60 * H) + "px;height:" + hh + "px;left:calc(" + (t.lane * 100 / t.lanes) + "% + 1px);width:calc(" + (100 / t.lanes) + "% - 2px)" },
          h("b", null, e.title || "Termin"));
        if (hh >= 44 && e.place) blk.append(h("span", null, e.place));
        col.append(blk);
        weekMove(blk, t, i, colEls, lo, hi, H, mon);
      });
      if (c.n === today && nowMin >= lo && nowMin <= hi) col.append(h("span", { class: "wg-now", style: "top:" + ((nowMin - lo) / 60 * H) + "px" }));
      body.append(col); colEls[i] = col;
    });
    box.append(body);
    box.append(h("p", { class: "meta wg-hint" }, "Tipp auf einen Block öffnet den Termin. Block gedrückt halten und ziehen verschiebt ihn auf einen anderen Tag oder eine andere Uhrzeit. Tipp auf eine freie Stelle legt einen neuen an."));
    grid.append(box);
  }

  function calStep(dir) {
    var d = new Date(calAnchor * 864e5);
    if (calMode === "month") {
      var y = d.getUTCFullYear(), m = d.getUTCMonth() + dir;
      calAnchor = Math.round(Date.UTC(y, m, 1) / 864e5);
      calSel = calAnchor;
    } else { calAnchor += dir * 7; calSel = calAnchor; }
    renderCal();
  }
  /* Termin ansehen: erst nur die Fakten, oben rechts Kopieren / Bearbeiten / Löschen */
  var EVI = {
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l4-1 11-11a2.1 2.1 0 0 0-3-3L5 16z"/><path d="M14 7l3 3"/></svg>',
    del: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>'
  };
  function repText(e) {
    var n = Math.round(Number(e.repEvery)) || 1, U = { d: ["täglich", "Tage"], w: ["wöchentlich", "Wochen"], m: ["monatlich", "Monate"], j: ["jährlich", "Jahre"] }[e.repUnit];
    return (n === 1 ? U[0] : "alle " + n + " " + U[1]) + (e.repUntil ? ", bis " + fmt(String(e.repUntil)) : "");
  }
  function closeEvView() { var v = document.getElementById("evview"); if (v) v.hidden = true; }
  function openEv(e, ds) {
    if (!e) { editEv(null, ds); return; }
    var occ = e.occDate || "", src = e.master || e, reps = isRepeating(src);
    var v = document.getElementById("evview");
    if (!v) { v = h("section", { class: "panel", id: "evview" }); $("evform").parentNode.insertBefore(v, $("evform")); }
    v.replaceChildren();
    var w = evWho(e), ico = function (cls, html, label, fn) {
      var b = h("button", { class: "evico " + cls, type: "button", "aria-label": label, title: label, onclick: fn }); b.innerHTML = html; return b;
    };
    var confirmRow = h("div", { class: "row", hidden: "" });
    var tools = h("div", { class: "evtools" },
      ico("", EVI.copy, "Termin kopieren", function () { editEv(src, null, occ); copyEv(); }),
      ico("", EVI.edit, "Termin bearbeiten", function () { editEv(e); }),
      ico("danger", EVI.del, "Termin löschen", function () { confirmRow.hidden = !confirmRow.hidden; }));
    v.append(h("div", { class: "evvhead" }, h("h2", null, e.title || "Termin"), tools));
    var fact = function (k, val) { if (val) v.append(h("div", { class: "evfact" }, h("span", { class: "k" }, k), h("span", { class: "v" }, val))); };
    var d0 = String(e.date), dd = dn(d0);
    fact("Für wen", WHO_NAMES[w]);
    fact("Wann", WD[(dd + 3) % 7] + " " + fmt(d0) + (evEndStr(e) !== d0 ? " bis " + fmt(evEndStr(e)) : "") + " · " + (isAllDay(e) ? "ganztägig" : e.start + (e.end ? "–" + e.end : "")));
    fact("Wo", e.place);
    fact("Wiederholung", reps ? repText(src) : "");
    fact("Notiz", e.note);
    confirmRow.append(
      h("button", { class: "linkbtn danger", type: "button", onclick: function () { editEv(src, null, occ); confirmEvDel = true; $("evdel").click(); } }, reps ? "Ja, ganze Serie löschen" : "Ja, Termin löschen"),
      reps && occ ? h("button", { class: "linkbtn danger", type: "button", onclick: function () { editEv(src, null, occ); $("evskip").click(); } }, "Nur den " + fmt(occ) + " überspringen") : null,
      h("button", { class: "linkbtn", type: "button", onclick: function () { confirmRow.hidden = true; } }, "Abbrechen"));
    v.append(confirmRow, h("div", { class: "row" }, h("button", { class: "linkbtn", type: "button", onclick: function () { closeEvView(); $("calmain").hidden = false; renderCal(); } }, "Zurück")));
    v.hidden = false; $("calmain").hidden = true; $("evform").hidden = true;
    try { window.scrollTo(0, 0); } catch (x) {}
  }
  function editEv(e, ds, forceOcc) {
    closeEvView();
    var occ = forceOcc !== undefined ? forceOcc : (e && e.occDate ? e.occDate : "");
    if (e && e.master) e = e.master;
    evDraft = { id: e ? e.id : null, occ: occ, rep: !!(e && isRepeating(e)), src: e || null }; confirmEvDel = false;
    var def = ds || dnToStr(calSel || dn(todayStr()));
    $("evtitle").value = e ? (e.title || "") : "";
    $("evwho").value = e ? evWho(e) : (me === "F" || me === "C" ? me : "B");
    $("evdate").value = e ? String(e.date) : def;
    $("evend").value = e && e.endDate ? String(e.endDate) : "";
    $("evall").checked = e ? isAllDay(e) : true;
    $("evstart").value = e && e.start ? e.start : "";
    $("evfinish").value = e && e.end ? e.end : "";
    $("evplace").value = e ? (e.place || "") : "";
    $("evnote").value = e ? (e.note || "") : "";
    $("evformtitle").textContent = e ? "Termin bearbeiten" : "Neuer Termin";
    var reps = !!(e && isRepeating(e));
    if (reps) {
      var en = Math.round(Number(e.repEvery)) || 1;
      $("evrep").value = en === 1 ? e.repUnit + "1" : "custom";
      $("evevery").value = String(en); $("evunit").value = e.repUnit;
    } else { $("evrep").value = ""; $("evevery").value = "2"; $("evunit").value = "w"; }
    $("evuntil").value = reps && e.repUntil ? String(e.repUntil) : "";
    $("evcopy").hidden = !e;
    $("evdel").hidden = !e; $("evdel").textContent = reps ? "Ganze Serie löschen" : "Termin löschen"; $("evdel").className = "linkbtn";
    $("evskip").hidden = !(reps && occ); $("evskip").textContent = "Nur den " + (occ ? fmt(occ) : "") + " überspringen";
    syncEvRep();
    syncEvAll();
    $("calmain").hidden = true; $("evform").hidden = false;
    try { window.scrollTo(0, 0); } catch (x) {}
    $("evtitle").focus();
  }
  /* Termin kopieren: Formular mit den Daten des Termins als NEUER Termin öffnen (als Einzeltermin) */
  function copyEv() {
    var d = evDraft, e = d && d.src;
    if (!e) return;
    var date = d.occ || String(e.date), span = e.endDate ? dn(String(e.endDate)) - dn(String(e.date)) : 0;
    openEv(null, date);
    $("evtitle").value = e.title || "";
    $("evwho").value = evWho(e);
    $("evend").value = span > 0 ? dnToStr(dn(date) + span) : "";
    $("evall").checked = isAllDay(e);
    $("evstart").value = e.start || "";
    $("evfinish").value = e.end || "";
    $("evplace").value = e.place || "";
    $("evnote").value = e.note || "";
    $("evformtitle").textContent = "Termin kopieren";
    evDraft.copySpan = span;
    syncEvAll();
    toast("Kopie: Ändere Datum, Zeit oder Ort und tippe auf Speichern.");
    $("evdate").focus();
  }
  $("evcopy").addEventListener("click", copyEv);
  $("evdate").addEventListener("change", function () {
    if (evDraft && evDraft.copySpan > 0 && $("evdate").value) $("evend").value = dnToStr(dn($("evdate").value) + evDraft.copySpan);
  });
  function closeEv() { evDraft = null; confirmEvDel = false; closeEvView(); $("evform").hidden = true; $("calmain").hidden = false; renderCal(); }
  function syncEvRep() {
    var v = $("evrep").value;
    $("evrepbox").hidden = !v;
    $("evcustom").hidden = v !== "custom"; $("evevery").disabled = v !== "custom";
  }
  function syncEvAll() {
    var all = $("evall").checked;
    $("evtimes").hidden = all;
    $("evstart").disabled = all; $("evfinish").disabled = all;
  }

  /* ---------- Startseite „Heute“ ---------- */
  /* Zurück-Taste des Handys: führt zum vorherigen Bereich statt aus der App */
  try { history.replaceState({ sec: section }, ""); } catch (e) {}
  window.addEventListener("popstate", function (e) {
    var sec = e.state && e.state.sec;
    if (!sec) return;
    var n = document.getElementById("newsbox"); if (n) n.remove();
    goSection(sec, null, true);
  });
  function histPush(name) { if (name !== section) { try { history.pushState({ sec: name }, ""); } catch (e) {} } }
  function goSection(name, after, fromPop) {
    if (!fromPop) histPush(name);
    section = name; lsSet("pp-section", name);
    syncControls();
    openFx(); shopSeen = null;
    if (name === "putz") render();
    else if (name === "shop") renderShop();
    else if (name === "meal") renderMeal();
    else if (name === "cal") renderCal();
    else if (name === "spend") renderSpend();
    else if (name === "cook") renderCook();
    else if (name === "bus") busRender();
    else if (name === "diary") diaryRender();
    if (name === "set") advRenderSet();
    var secEl = $(name + "view"); if (secEl) countUp(secEl);
    if (after) after();
    try { window.scrollTo(0, 0); } catch (e) {}
  }
  function homeCard(title, target, body, linkText) {
    var card = h("section", { class: "panel hcard" },
      h("div", { class: "hhead" }, h("h2", null, title),
        h("button", { class: "linkbtn", type: "button", onclick: function () { goSection(target); } }, linkText || "Öffnen")));
    body.forEach(function (b) { if (b) card.append(b); });
    return card;
  }
  /* Begrüßung auf der Startseite: oben die Anrede (je Tageszeit), darunter ein Spruch. Beides bleibt pro Tag, Tageszeit und Person
     stabil (kein Flackern beim Neuladen) und wechselt dann. */
  var GREET = {
    morgen: ["Guten Morgen{n}!", "Moin{n}!", "Guten Start in den Tag{n}!"],
    mittag: ["Hallo{n}!", "Hey{n}!", "Schönen Tag{n}!"],
    abend: ["Guten Abend{n}!", "Feierabend{n}!", "Schönen Abend{n}!"],
    nacht: ["Gute Nacht bald{n}!", "Hallo Nachteule{n}!", "Schlaf gut bald{n}!"]
  };
  var SAYINGS = [
    // Motivation
    "Kleine Schritte zählen.", "Ein Ding nach dem anderen.", "Heute reicht dein Bestes.", "Gut ist gut genug.", "Anfangen ist der schwerste Teil, danach läuft es.",
    "Fünf Minuten reichen oft, um loszulegen.", "Ihr seid ein gutes Team.", "Du hast schon mehr geschafft, als du denkst.", "Pausen gehören dazu.",
    "Nicht perfekt, sondern erledigt.", "Jeder Haken ist ein kleiner Sieg.", "Heute ist ein guter Tag für einen kleinen Anfang.", "Zusammen ist es nur halb so viel.",
    // Weisheiten
    "Geteilte Last ist halbe Last.", "Ordnung ist das halbe Leben.", "Übung macht den Meister.", "Gut Ding will Weile haben.", "Wer will, findet Wege; wer nicht will, findet Gründe.",
    "Was du heute kannst besorgen, das verschiebe nicht auf morgen.", "Ohne Fleiß kein Preis.", "Steter Tropfen höhlt den Stein.", "Aller Anfang ist schwer, aber auch spannend.",
    // Witze
    "Was ist grün und klopft an die Tür? – Ein Klopfsalat.", "Wie nennt man einen Bumerang, der nicht zurückkommt? – Stock.",
    "Was sagt der große Stift zum kleinen Stift? – „Wachs-mal-stift!“", "Warum können Geister so schlecht lügen? – Man sieht durch sie hindurch.",
    "Was macht ein Pirat am Computer? – Er drückt die Enter-Taste.", "Staub ist auch nur ein Haustier, das man nicht füttern muss.",
    "Die Spülmaschine ausräumen ist das Sudoku des Alltags.", "Einkaufen ohne Liste ist ein Abenteuer für Mutige.", "Aufgeschoben ist nicht aufgehoben, nur gut abgehangen.",
    // Zitate
    "„Eine Reise von tausend Meilen beginnt mit dem ersten Schritt.“ – Laozi", "„Es gibt nichts Gutes, außer man tut es.“ – Erich Kästner",
    "„Nicht weil es schwer ist, wagen wir es nicht, sondern weil wir es nicht wagen, ist es schwer.“ – Seneca",
    "„Mitten im Winter habe ich gelernt, dass in mir ein unbesiegbarer Sommer liegt.“ – Albert Camus", "„Wer nicht neugierig ist, erfährt nichts.“ – Johann Wolfgang von Goethe",
    "„Das habe ich noch nie vorher versucht, also bin ich völlig sicher, dass ich es kann.“ – Pippi Langstrumpf", "„Ein Leben ohne Mops ist möglich, aber sinnlos.“ – Loriot",
    "„Man sieht nur mit dem Herzen gut.“ – Antoine de Saint-Exupéry"
  ];
  var SAY_MORNING = ["Morgenstund hat Gold im Mund.", "Der frühe Vogel fängt den Wurm.", "Ein guter Start ist schon der halbe Tag."];
  var SAY_EVENING = ["Nach getaner Arbeit ist gut ruhn.", "Ende gut, alles gut.", "Der Tag war gut genug. Jetzt ausruhen.", "Heute reicht es. Morgen ist auch noch ein Tag."];
  function seedPick(arr, seed) {
    var hsh = 0;
    for (var i = 0; i < seed.length; i++) hsh = (hsh * 31 + seed.charCodeAt(i)) >>> 0;
    return arr[hsh % arr.length];
  }
  function dayParts() {
    var d = new Date(), hr = d.getHours();
    return { d: d, hr: hr, wd: d.getDay(), slot: hr >= 22 || hr < 5 ? "nacht" : hr < 11 ? "morgen" : hr < 18 ? "mittag" : "abend" };
  }
  function greetText() {
    var t = dayParts(), pool = GREET[t.slot].slice();
    if (t.slot === "mittag" && t.hr < 14) pool.push("Mahlzeit{n}!");
    if (t.wd === 1 && t.slot === "morgen") pool.push("Guten Wochenstart{n}!", "Neue Woche, neues Glück{n}!");
    if (t.wd === 5 && t.hr >= 14) pool.push("Endlich Freitag{n}!", "Fast Wochenende{n}!");
    if ((t.wd === 6 || t.wd === 0) && t.slot !== "nacht") pool.push("Schönes Wochenende{n}!", "Schönen " + (t.wd === 6 ? "Samstag" : "Sonntag") + "{n}!");
    return seedPick(pool, todayStr() + t.slot + (me || "")).replace("{n}", me ? ", " + me : "");
  }
  function sayingText() {
    var t = dayParts(), pool = SAYINGS.slice();
    if (t.slot === "morgen") pool = pool.concat(SAY_MORNING, SAY_MORNING);
    if (t.slot === "abend") pool = pool.concat(SAY_EVENING, SAY_EVENING);
    return seedPick(pool, "s" + todayStr() + t.slot + (me || ""));
  }
  function renderHome() {
    var box = $("homemain");
    box.replaceChildren();
    $("homehead").textContent = greetText();
    $("homesaying").textContent = dbMissing ? "" : sayingText();
    if (dbMissing) { box.append(h("div", { class: "banner" }, h("p", null, connText()))); return; }
    var today = dn(todayStr()), ts = todayStr();
    checkAllDone();

    /* Termine */
    if (eventsLoaded) {
      var evs = eventsOn(ts);
      var body = [];
      if (evs.length) { var l = h("div", { class: "evlist" }); evs.forEach(function (e) { l.append(evRow(e, function () { goSection("cal", function () { openEv(e, null); }); })); }); body.push(l); }
      else body.push(h("p", { class: "noneyet" }, "Heute keine Termine."));
      var soon = [];
      for (var i = 1; i <= 7 && soon.length < 3; i++) eventsOn(dnToStr(today + i)).forEach(function (e) { if (soon.length < 3 && !(String(e.date) < dnToStr(today + i))) soon.push({ n: today + i, e: e }); });
      if (soon.length) {
        var ul = h("ul", { class: "soon" });
        soon.forEach(function (x) { ul.append(h("li", null, h("button", { class: "soonbtn", type: "button", onclick: function () { goSection("cal", function () { openEv(x.e, null); }); } }, h("span", { class: "dot " + evWho(x.e) }), h("span", { class: "sd" }, WD[(x.n + 3) % 7] + " " + dayLabel(x.n)), h("span", null, x.e.title || "Termin")))); });
        body.push(h("p", { class: "slabel" }, "In den nächsten Tagen"), ul);
      }
      box.append(homeCard("Termine", "cal", body, "Kalender"));
    }

    /* Putzplan */
    if (tasks !== null) {
      var due = tasks.map(function (t) { var i = info(t); return { t: t, d: i.d, who: i.who, demand: i.demand }; })
        .filter(function (x) { return !x.demand && x.d <= 0; })
        .sort(function (a, b) { return a.d - b.d || String(a.t.name).localeCompare(String(b.t.name), "de"); });
      var tb = [];
      if (!due.length) tb.push(h("p", { class: "noneyet" }, "Heute ist nichts fällig. 🎉"));
      else {
        var tl = h("ul", { class: "soon tasks" });
        due.slice(0, 5).forEach(function (x) {
          tl.append(h("li", null, h("span", { class: "chip " + x.who }, x.who === "egal" ? "F·C" : x.who),
            h("span", { class: "tn" }, x.t.name), offerOf(x.t) ? h("span", { class: "giftb" }, "🎁 +" + offerOf(x.t).pts) : null, h("span", { class: "td " + (x.d < 0 ? "late" : "today") }, x.d < 0 ? "überfällig" : "heute")));
        });
        tb.push(tl);
        if (due.length > 5) tb.push(h("p", { class: "foot" }, "und " + (due.length - 5) + " weitere"));
      }
      box.append(homeCard("Putzplan", "putz", tb));
    }

    /* Bus-Rennen */
    if (busAll !== null) { try { box.append(busHomeCard()); } catch (e) {} }

    /* Essen */
    if (planLoaded && recipes !== null) {
      var st = slotsOf(plan[ts]);
      var line = function (name, dishes, out, note, kind) {
        var txt = out ? (MARK_NAMES[kind] || "Auswärts") + (note ? ": " + note : "") : dishes.length ? dishes.map(function (d) { var r = recipes.filter(function (x) { return x.id === d.id; })[0]; return r ? r.name : d.name; }).join(", ") : "noch nichts geplant";
        return h("div", { class: "mline" }, h("span", { class: "slabel" }, name), h("span", { class: dishes.length || out ? "mt" : "mt none" }, txt));
      };
      box.append(homeCard("Essen heute", "meal", [line("Mittagessen", st.lunch, st.outLunch, st.noteLunch, st.kindLunch), line("Abendessen", st.dinner, st.outDinner, st.noteDinner, st.kindDinner)], "Essensplan"));
    }

    /* Einkauf */
    if (stores !== null) {
      var sb = [];
      var withItems = sortedStores().map(function (s) { return { s: s, n: shopCount(s.id) }; }).filter(function (x) { return x.n > 0; });
      if (!withItems.length) sb.push(h("p", { class: "noneyet" }, "Nichts auf den Einkaufslisten."));
      else {
        var row = h("div", { class: "bought" });
        withItems.forEach(function (x) { row.append(h("button", { class: "store", type: "button", onclick: function () { curStore = x.s.id; lsSet("pp-store", x.s.id); goSection("shop"); } }, x.s.name, h("span", { class: "cnt" }, String(x.n)))); });
        sb.push(row);
      }
      box.append(homeCard("Einkauf", "shop", sb));
    }

    /* Budget */
    if (budgets !== null && budgets.length) {
      var b = resolveBudget();
      if (b) {
        var spent = periodOut(b);
        var left = b.amount - spent, over = left < 0;
        var ds0 = dn(b.start), de0 = dn(b.end), tot = de0 - ds0 + 1;
        var dl = today > de0 ? 0 : de0 - Math.max(today, ds0) + 1;
        var fill = Math.min(100, spent / b.amount * 100);
        box.append(homeCard("Budget", "spend", [
          h("div", { class: "budgetline" }, h("span", { class: "num" + (over ? " over" : "") }, (over ? "−" : "") + eur(Math.abs(left))), h("span", { class: "lbl" }, over ? " drüber" : " übrig")),
          h("div", { class: "pwrap" }, h("div", { class: "pbar" + (over ? " over" : ""), role: "img", "aria-label": pct(spent / b.amount * 100) + " ausgegeben" }, h("span", { style: "width:" + fill + "%" }))),
          h("p", { class: "foot" }, (b.name ? b.name + " · " : "") + (today > de0 ? "Zeitraum beendet" : "noch " + dl + (dl === 1 ? " Tag" : " Tage")) + (!over && dl > 0 ? " · " + eur(Math.floor(left / dl)) + " pro Tag" : ""))
        ]));
      }
    }
  }

  /* Ausgaben */
  var DEFAULT_CATS = ["Lebensmittel", "Drogerie", "Haushalt", "Restaurant", "Freizeit", "Mobilität", "Gesundheit", "Kleidung", "Sonstiges"];
  function parseEuro(s) {
    s = String(s).trim().replace(/[\s€]/g, "");
    if (s.indexOf(",") >= 0) s = s.replace(/\./g, "").replace(",", ".");
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
    var v = parseFloat(s);
    if (!isFinite(v) || v <= 0) return null;
    return Math.round(v * 100);
  }
  function eur(c) { return (c / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" }); }
  function toInput(c) { return (c / 100).toFixed(2).replace(".", ","); }
  function fmtY(s) { var p = String(s).split("-"); return p[2] + "." + p[1] + "." + p[0]; }
  function pct(x) { return x.toFixed(1).replace(".", ",") + " %"; }
  function budgetLabel(b) { return (b.name ? b.name + " · " : "") + fmt(b.start) + "–" + fmtY(b.end); }
  function sortedBudgets() { return (budgets || []).slice().sort(function (a, b) { return String(b.start).localeCompare(String(a.start)); }); }
  /* Zahlungen in der Zukunft: Liegt das Datum in einem vorhandenen Budget, gehört sie dorthin. Liegt es hinter allen Budgets,
     wird sie als „geplant“ gemerkt (ohne Budget) und rutscht automatisch ins passende Budget, sobald es das gibt. */
  function budgetFor(date, prefer) {
    if (prefer && prefer.start <= date && date <= prefer.end) return prefer;
    return sortedBudgets().filter(function (x) { return x.start <= date && date <= x.end; })[0] || null;
  }
  function lastBudgetEnd() { return (budgets || []).reduce(function (m, x) { return String(x.end) > m ? String(x.end) : m; }, ""); }
  function syncSdateHint() {
    var el = $("sdatehint"), d = $("sdate").value;
    if (!el) return;
    var txt = d && d > todayStr() ? "Liegt in der Zukunft: steht unter „Buchungen“ bei „Geplant“ und zählt ab diesem Tag." : "";
    el.textContent = txt; el.hidden = !txt;
  }
  function resolveBudget() {
    var list = sortedBudgets();
    var hit = list.filter(function (b) { return b.id === curBudget; })[0];
    if (hit) return hit;
    var t = todayStr();
    hit = list.filter(function (b) { return b.start <= t && t <= b.end; })[0] || list[0] || null;
    return hit;
  }
  /* Wiederholungen */
  function daysIn(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  function addMonthsStr(str, n, day) {
    var p = str.split("-").map(Number);
    var tot = p[0] * 12 + (p[1] - 1) + n;
    var y = Math.floor(tot / 12), m = tot % 12 + 1;
    var d = Math.min(day || p[2], daysIn(y, m));
    return y + "-" + pad(m) + "-" + pad(d);
  }
  function nextBudgetPeriod(b) {
    var sp = String(b.start).split("-").map(Number), ep = String(b.end).split("-").map(Number);
    if (sp.length !== 3 || ep.length !== 3 || String(b.end) < String(b.start)) return null;
    if (sp[2] === 1 && ep[2] === daysIn(ep[0], ep[1])) {            // ganze Monate: Monat für Monat weiter
      var months = (ep[0] - sp[0]) * 12 + (ep[1] - sp[1]) + 1;
      var ns = addMonthsStr(b.start, months, 1);
      var np = ns.split("-").map(Number);
      var ne = addMonthsStr(ns, months - 1, 1).split("-").map(Number);
      return { start: ns, end: ne[0] + "-" + pad(ne[1]) + "-" + pad(daysIn(ne[0], ne[1])) };
    }
    var len = dn(b.end) - dn(b.start) + 1;                           // sonst: gleich viele Tage direkt danach
    return { start: dnToStr(dn(b.end) + 1), end: dnToStr(dn(b.end) + len) };
  }
  function nextSpendDate(sp) {
    var step = sp.repeat, last = String(sp.date), origin = String(sp.origin || sp.date);
    var cnt = step === "custom" ? Math.max(1, Math.min(999, Math.round(Number(sp.every)) || 1)) : 1, un = step === "custom" ? sp.unit : "";
    if (step === "week" || un === "w" || un === "d") return dnToStr(dn(last) + (un === "d" ? cnt : un === "w" ? 7 * cnt : 7));
    var every = step === "year" ? 12 : un === "j" ? 12 * cnt : un === "m" ? cnt : 1, od = Number(origin.split("-")[2]);
    var n = 1;
    for (var guard = 0; guard < 2000; guard++, n++) {
      var cand = addMonthsStr(origin, n * every, od);
      if (cand > last) return cand;
    }
    return null;
  }
  var repPending = {}, spendsLoaded = false, repBusy = false;
  function ensureRepeats() {
    if (!db || dbMissing || budgets === null || !spendsLoaded || repBusy) return;
    var today = todayStr(), writes = [];
    var allB = budgets.slice();
    var latest = {};
    budgets.forEach(function (b) { var k = b.series || b.id; if (!latest[k] || String(b.start) > String(latest[k].start)) latest[k] = b; });
    Object.keys(latest).forEach(function (k) {
      var cur = latest[k], n = 0;
      while (cur.repeat === true && n < 36) {
        var np = nextBudgetPeriod(cur);
        if (!np || np.start > today) break;
        var id = "s" + k + "-" + np.start;
        var nb = { name: cur.name || "", start: np.start, end: np.end, amount: cur.amount, repeat: true, series: k, at: Date.now() };
        nb.id = id;
        if (!allB.some(function (x) { return x.id === id; }) && !repPending[id]) { repPending[id] = true; var d = Object.assign({}, nb); delete d.id; writes.push(["budgets/" + id, d, id]); }
        allB.push(nb);
        cur = nb; n++;
      }
    });
    var latestS = {};
    spends.forEach(function (x) { if (!x.series) return; if (!latestS[x.series] || String(x.date) > String(latestS[x.series].date)) latestS[x.series] = x; });
    Object.keys(latestS).forEach(function (k) {
      var cur = latestS[k], n = 0;
      while (cur.repeat && n < 60) {
        var nd = nextSpendDate(cur);
        if (!nd || nd > today) break;
        var id = "x" + k + "-" + nd;
        var ns = { amount: cur.amount, category: cur.category, place: cur.place || "", what: cur.what || "", date: nd, by: cur.by || "", at: Date.now(), repeat: cur.repeat, series: k, origin: cur.origin || cur.date, auto: true };
        if (cur.kind === "in") ns.kind = "in";
        if (cur.repeat === "custom") { ns.every = cur.every; ns.unit = cur.unit; }
        if (!spends.some(function (x) { return x.id === id; }) && !repPending[id]) { repPending[id] = true; writes.push(["spend/" + id, ns, id]); }
        cur = Object.assign({ id: id }, ns); n++;
      }
    });
    if (!writes.length) return;
    repBusy = true;
    var chain = Promise.resolve();
    writes.forEach(function (w) { chain = chain.then(function () { return db.doc(w[0]).set(w[1]); }).then(function () { delete repPending[w[2]]; }, function (e) { delete repPending[w[2]]; throw e; }); });
    var planN = 0, recN = writes.length;
    chain.then(function () {
      repBusy = false;
      var parts2 = [];
      if (recN) parts2.push(recN === 1 ? "Eine wiederkehrende Buchung wurde automatisch angelegt." : recN + " wiederkehrende Buchungen wurden automatisch angelegt.");
      if (planN) parts2.push(planN === 1 ? "Eine geplante Zahlung wurde ins Budget übernommen." : planN + " geplante Zahlungen wurden ins Budget übernommen.");
      toast(parts2.join(" "));
    })
      .catch(function (e) { repBusy = false; writeFail(e); });
  }
  function stopBudgetSeries(b) {
    var k = b.series || b.id;
    return Promise.all((budgets || []).filter(function (x) { return (x.series || x.id) === k && x.repeat === true; })
      .map(function (x) { return db.doc("budgets/" + x.id).update({ repeat: false }); }));
  }
  function stopSpendSeries(sp) {
    if (!sp.series) return Promise.resolve();
    return Promise.all(spends.filter(function (x) { return x.series === sp.series && x.repeat; })
      .map(function (x) { return db.doc("spend/" + x.id).update({ repeat: "" }); }));
  }
  var REPEAT_LABEL = { week: "wöchentlich", month: "monatlich", year: "jährlich" };
  var UNIT_NAMES = { d: ["Tag", "Tage"], w: ["Woche", "Wochen"], m: ["Monat", "Monate"], j: ["Jahr", "Jahre"] };
  function repeatText(o) {
    if (!o) return "";
    if (REPEAT_LABEL[o.repeat]) return REPEAT_LABEL[o.repeat];
    if (o.repeat === "custom" && UNIT_NAMES[o.unit]) {
      var n = Math.round(Number(o.every)) || 1;
      return n === 1 ? "jede" + (o.unit === "w" ? " Woche" : o.unit === "j" ? "s Jahr" : o.unit === "m" ? "n Monat" : "n Tag") : "alle " + n + " " + UNIT_NAMES[o.unit][1];
    }
    return "";
  }

  function openBudgetForm(mode, b) {
    budgetForm = mode; confirmBudgetDel = false;
    $("brepeat").checked = !!(b && b.repeat === true);
    var t = todayStr(), y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7));
    var last = new Date(y, m, 0).getDate();
    $("bname").value = b ? (b.name || "") : "";
    $("bstart").value = b ? b.start : y + "-" + pad(m) + "-01";
    $("bend").value = b ? b.end : y + "-" + pad(m) + "-" + pad(last);
    $("bamount").value = b ? toInput(b.amount) : "";
  }
  function svgEl(tag, attrs) {
    var e = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === "style") e.style.cssText = attrs[k]; else e.setAttribute(k, attrs[k]); });
    return e;
  }
  function delSpend(s) {
    if (!db) return;
    var copy = Object.assign({}, s); delete copy.id;
    var stop = s.repeat ? stopSpendSeries(s) : Promise.resolve();
    stop.then(function () { return db.doc("spend/" + s.id).delete(); }).then(function () {
      toast(s.repeat ? "Ausgabe gelöscht. Die Wiederholung ist beendet." : "Ausgabe gelöscht.", "Rückgängig", function () { db.doc("spend/" + s.id).set(copy).catch(writeFail); });
    }).catch(writeFail);
  }

  var catDrill = null;
  function renderCats(box, mine, total) {
    box.replaceChildren();
    if (!mine.length) return;
    var map = {}, order = [];
    var catOf = function (s) { return (String(s.category || "").trim() || "Sonstiges"); };
    var topOf = function (s) { return catTop(catOf(s)); };
    if (catDrill && !mine.some(function (s) { return topOf(s).toLowerCase() === catDrill; })) catDrill = null;
    var drill = catDrill, catName = "", catTotal = 0;
    if (drill) {
      mine = mine.filter(function (s) { return topOf(s).toLowerCase() === drill; });
      mine.forEach(function (s) { catName = catName || topOf(s); catTotal += s.amount || 0; });
      total = catTotal;
    }
    var multi = !drill || mine.some(function (s) { return catOf(s).toLowerCase() !== catOf(mine[0]).toLowerCase(); });
    mine.forEach(function (s) {
      var name = !drill ? topOf(s) : multi ? catOf(s) : (String(s.what || "").trim() || "Ohne Beschreibung");
      var key = name.toLowerCase();
      if (!map[key]) { map[key] = { name: name, key: key, cents: 0, n: 0, places: [] }; order.push(key); }
      map[key].cents += s.amount || 0; map[key].n++;
      var pl = String(s.place || "").trim();
      if (pl && map[key].places.indexOf(pl) < 0) map[key].places.push(pl);
    });
    var rows = order.map(function (k) { return map[k]; }).sort(function (a, b) { return b.cents - a.cents || a.name.localeCompare(b.name, "de"); });
    if (rows.length > 8) {
      var rest = rows.slice(7);
      rows = rows.slice(0, 7).concat([{ name: "Weitere (" + rest.length + ")", cents: rest.reduce(function (a, r) { return a + r.cents; }, 0), n: rest.reduce(function (a, r) { return a + r.n; }, 0) }]);
    }
    var pick = function (r) { if (!drill && r.key) { catDrill = r.key; renderSpend(); } };
    var svg = svgEl("svg", { class: "donut" + (drill ? "" : " pickable"), viewBox: "0 0 42 42", role: "img", "aria-label": "Ausgaben nach Kategorie: " + rows.map(function (r) { return r.name + " " + pct(r.cents / total * 100); }).join(", ") });
    svg.append(svgEl("circle", { class: "ring", cx: "21", cy: "21", r: "15.9155", "stroke-width": "6" }));
    var cum = 0;
    var look = function (r, i) { return multi && r.key !== undefined ? { c: catInfo(r.name).c, e: catInfo(r.name).e } : { c: r.key === undefined ? "var(--line-strong)" : "var(--k" + (i + 1) + ")", e: "" }; };
    rows.forEach(function (r, i) {
      var p = r.cents / total * 100;
      if (p <= 0) return;
      var seg = svgEl("circle", { cx: "21", cy: "21", r: "15.9155", "stroke-width": "6",
        "stroke-dasharray": Math.max(p - 0.4, 0.2) + " " + (100 - Math.max(p - 0.4, 0.2)),
        "stroke-dashoffset": String(25 - cum), style: "stroke:" + look(r, i).c });
      if (!drill && r.key) {
        seg.setAttribute("class", "seg-pick"); seg.setAttribute("tabindex", "0"); seg.setAttribute("role", "button");
        seg.setAttribute("aria-label", r.name + " " + eur(r.cents) + ": Details anzeigen");
        seg.addEventListener("click", function () { pick(r); });
        seg.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(r); } });
      }
      svg.append(seg);
      cum += p;
    });
    var t1 = svgEl("text", { x: "21", y: "21.6", "font-size": "4.6" }); t1.textContent = eur(total);
    var t2 = svgEl("text", { class: "sub", x: "21", y: "26.4", "font-size": "2.8" }); t2.textContent = drill ? (catName.length > 14 ? catName.slice(0, 13) + "…" : catName) : "ausgegeben";
    svg.append(t1, t2);

    var table = h("table", { class: "cattable" });
    table.append(h("thead", null, h("tr", null, h("th", null, drill ? "Posten" : "Kategorie"), h("th", { class: "r" }, "Betrag"), h("th", { class: "r" }, "Anteil"))));
    var tb = h("tbody");
    rows.forEach(function (r, i) {
      tb.append(h("tr", null,
        h("td", null, h("div", { class: "cn-in" }, h("span", { class: "sw-dot", style: "background:" + look(r, i).c }),
          !drill && r.key ? h("button", { class: "cn-btn", type: "button", onclick: function () { pick(r); } }, look(r, i).e + " " + r.name, h("span", { class: "cn-go", "aria-hidden": "true" }, "›"))
            : h("span", null, (look(r, i).e ? look(r, i).e + " " : "") + r.name, r.n > 1 ? h("span", { class: "cn-sub" }, " ×" + r.n) : null, drill && r.places && r.places.length ? h("span", { class: "cn-sub cn-pl" }, r.places.slice(0, 2).join(", ")) : null))),
        h("td", { class: "r" }, eur(r.cents)),
        h("td", { class: "r" }, pct(r.cents / total * 100))));
    });
    table.append(tb);
    var ph = drill
      ? h("div", { class: "cathead" }, h("button", { class: "linkbtn", type: "button", onclick: function () { catDrill = null; renderSpend(); } }, "‹ Alle Kategorien"), h("h2", null, catName))
      : h("h2", null, "Nach Kategorie");
    box.append(h("div", { class: "panel" }, ph, drill ? h("p", { class: "meta" }, mine.length + (mine.length === 1 ? " Ausgabe" : " Ausgaben") + " in dieser Kategorie") : h("p", { class: "meta" }, "Tippe auf ein Stück oder eine Kategorie für Details."), h("div", { class: "catwrap" }, svg, table)));
  }

  var spendOpen = false;

  /* ---------- Konto, Sparziel und Fixkosten (Update 121) ----------
     Alles liegt in einem Sonderdokument plan/_money (kein SQL nötig):
     acct {bal (Cent), date, at}, goal {name, target}, incomes [{id,who,day,amt,name}], extras [{id,date,amt,note,by,at}],
     fixed [{id,name,amt,day,auto}], ignore [Schlüssel] */
  var moneyDoc = {}, moneyExists = false, moneyTab = (function () { var t = lsGet("pp-moneytab"); return t === "stat" || t === "fix" ? "stat" : t === "konto" ? "konto" : "budget"; })();
  var moneyMenu = false, moneyEdit = null;   // "acct" | "extra" | "goal" | "income" | "fixed:<id|new>" | null
  function mUid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function moneyArr(k, max) { var a = moneyDoc[k]; return Array.isArray(a) ? a.filter(function (x) { return x && typeof x === "object"; }).slice(0, max) : []; }
  function moneySave(patch) {
    moneyDoc = Object.assign({}, moneyDoc, patch);
    var ref = db.doc("plan/_money"), body = Object.assign({}, patch, { at: Date.now() });
    var p = moneyExists ? ref.update(body).catch(function () { return ref.set(Object.assign({}, moneyDoc, { at: Date.now() })); }) : ref.set(Object.assign({}, moneyDoc, { at: Date.now() }));
    moneyExists = true;
    return p.catch(writeFail);
  }
  function parseSigned(s) {
    s = String(s).trim().replace(/[\s€]/g, "");
    var neg = s.charAt(0) === "-"; if (neg) s = s.slice(1);
    var v = parseEuro(s); if (v === null) return null;
    return neg ? -v : v;
  }
  function mNorm(t) { return String(t || "").toLowerCase().replace(/[^a-z0-9äöüß ]/g, " ").replace(/\s+/g, " ").trim(); }
  function daysIn(y, m) { return new Date(y, m, 0).getDate(); }   // m = 1..12
  function monthDates(day, fromStr, toStr) {
    var out = [], f = fromStr.split("-").map(Number), t = toStr.split("-").map(Number), y = f[0], m = f[1];
    var d = Math.max(1, Math.min(31, Math.round(Number(day)) || 1));
    for (var guard = 0; guard < 600 && (y < t[0] || (y === t[0] && m <= t[1])); guard++) {
      var ds = y + "-" + pad(m) + "-" + pad(Math.min(d, daysIn(y, m)));
      if (ds > fromStr && ds <= toStr) out.push(ds);
      m++; if (m > 12) { m = 1; y++; }
    }
    return out;
  }
  function spendText(x) { return mNorm((x.place || "") + " " + (x.what || "")); }
  function fixedHits(f) {
    var k = mNorm(f.name); if (!k) return [];
    return spends.filter(function (x) { return x.date && (x.amount || 0) > 0 && spendText(x).indexOf(k) >= 0; }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
  }
  /* ---------- Wiederkehrende Zahlungen (Update 125): recur [{id,name,amt (+ Einzahlung / − Auszahlung, Cent),start,every,unit d|w|m|j,day,end,auto}] ---------- */
  function recurAll() {
    if (Array.isArray(moneyDoc.recur)) return moneyArr("recur", 40);
    var out = [];
    moneyArr("incomes", 10).forEach(function (i) { out.push({ id: i.id || mUid(), name: i.name || (i.who ? "Eingang " + i.who : "Eingang"), amt: Math.abs(Number(i.amt) || 0), start: "2020-01-01", every: 1, unit: "m", day: Number(i.day) || 1 }); });
    moneyArr("fixed", 30).forEach(function (f) { out.push({ id: f.id || mUid(), name: f.name, amt: -Math.abs(Number(f.amt) || 0), start: "2020-01-01", every: 1, unit: "m", day: Number(f.day) || 1, auto: !!f.auto }); });
    return out;
  }
  function recurSave(list) { return moneySave({ recur: list.slice(0, 40), incomes: [], fixed: [] }); }
  function recurAmt(r) {
    var a = Math.round(Number(r.amt) || 0);
    if (r.auto && a < 0) {
      var hits = fixedHits(r).slice(0, 3);
      if (hits.length) return { amt: -Math.round(hits.reduce(function (t, x) { return t + x.amount; }, 0) / hits.length), last: hits.map(function (x) { return x.amount; }), est: true };
    }
    return { amt: a, last: [], est: false };
  }
  function recurDates(r, from, to) {
    var out = [], st = String(r.start || "2020-01-01"), ev = Math.max(1, Math.round(Number(r.every)) || 1), u = r.unit, k, g;
    if (to < st) return out;
    if (u === "d" || u === "w") {
      var step = ev * (u === "w" ? 7 : 1), s0 = dn(st), lo = Math.max(dn(from) + 1, s0), t1 = dn(to);
      k = Math.ceil((lo - s0) / step);
      for (var d = s0 + k * step, g2 = 0; d <= t1 && g2 < 2000; d += step, g2++) { var ds0 = dnToStr(d); if (!r.end || ds0 <= r.end) out.push(ds0); }
      return out;
    }
    var sp = st.split("-").map(Number), f = from.split("-").map(Number), tt = to.split("-").map(Number);
    var base = sp[0] * 12 + sp[1] - 1, idx = Math.max(base, f[0] * 12 + f[1] - 1), last = tt[0] * 12 + tt[1] - 1, step2 = ev * (u === "j" ? 12 : 1);
    idx += (step2 - ((idx - base) % step2)) % step2;
    var day = Number(r.day) || sp[2];
    for (g = 0; idx <= last && g < 1500; idx += step2, g++) {
      var y = Math.floor(idx / 12), m = idx % 12 + 1, ds = y + "-" + pad(m) + "-" + pad(Math.min(day, daysIn(y, m)));
      if (ds > from && ds <= to && ds >= st && (!r.end || ds <= r.end)) out.push(ds);
    }
    return out;
  }
  /* Alle Fälligkeiten im Zeitraum (von exklusive, bis inklusive). paid = es gibt schon eine passende Ausgabe */
  function recurEvents(from, to) {
    var out = [];
    recurAll().forEach(function (r) {
      var amt = recurAmt(r).amt, k = mNorm(r.name);
      recurDates(r, from, to).forEach(function (d) {
        var paid = false;
        if (amt < 0 && k) paid = spends.some(function (x) {
          if (!x.date || !((x.amount || 0) > 0) || spendText(x).indexOf(k) < 0) return false;
          return (r.unit === "m" || r.unit === "j") ? x.date.slice(0, 7) === d.slice(0, 7) : Math.abs(dn(x.date) - dn(d)) <= 3;
        });
        out.push({ r: r, date: d, amt: amt, paid: paid });
      });
    });
    return out;
  }
  function perMonth(amt, every, unit) {
    var e = Math.max(1, Math.round(Number(every)) || 1);
    return Math.round(amt * (unit === "d" ? 30.4375 / e : unit === "w" ? 52 / 12 / e : unit === "j" ? 1 / (12 * e) : 1 / e));
  }
  function recurText(r) { return repeatText({ repeat: "custom", every: r.every, unit: r.unit }); }
  /* Betrag einer Fixkost: bei „auto“ der Durchschnitt der letzten 3 passenden Ausgaben, sonst der eingetragene Betrag */
  function fixedAmt(f) {
    if (f.auto) {
      var hits = fixedHits(f).slice(0, 3);
      if (hits.length) return { amt: Math.round(hits.reduce(function (a, x) { return a + x.amount; }, 0) / hits.length), last: hits.map(function (x) { return x.amount; }), est: true };
    }
    return { amt: Math.round(Number(f.amt) || 0), last: [], est: false };
  }
  /* Geschätzter Kontostand von heute: Stand + Eingänge + Zusatzbuchungen − Ausgaben − Auszahlungen seit dem Stand */
  function moneyEst() {
    var a = moneyDoc.acct;
    if (!a || typeof a.bal !== "number" || !a.date) return null;
    var today = todayStr(), parts = { inc: 0, extra: 0, spend: 0, fixed: 0 };
    recurEvents(a.date, today).forEach(function (e) { if (e.amt > 0) parts.inc += e.amt; else if (!e.paid) parts.fixed += -e.amt; });
    moneyArr("extras", 100).forEach(function (e) { if ((e.at || 0) > (a.at || 0) && e.date <= today) parts.extra += Number(e.amt) || 0; });
    spends.forEach(function (x) {
      if (!x.date || x.date > today) return;
      if (x.date > a.date || (x.date === a.date && (x.at || 0) > (a.at || 0))) parts.spend += isIn(x) ? -(x.amount || 0) : (x.amount || 0);
    });
    return { est: a.bal + parts.inc + parts.extra - parts.spend - parts.fixed, parts: parts };
  }
  function monthlyIncome() { return recurAll().reduce(function (a, r) { var v = recurAmt(r).amt; return v > 0 ? a + perMonth(v, r.every, r.unit) : a; }, 0); }
  function monthlyFixed() { return recurAll().reduce(function (a, r) { var v = recurAmt(r).amt; return v < 0 ? a + perMonth(-v, r.every, r.unit) : a; }, 0); }
  /* Update 129: Das Budget bucht nicht mehr selbst. Es zählt alle Buchungen des Kontos im Zeitraum. */
  function isIn(x) { return !!x && x.kind === "in"; }
  function periodOut(b, upTo) {
    var end = upTo && upTo < b.end ? upTo : b.end, t = 0;
    spends.forEach(function (x) { if (!isIn(x) && x.date >= b.start && x.date <= end) t += x.amount || 0; });
    moneyArr("extras", 100).forEach(function (e) { if (e.amt < 0 && e.date >= b.start && e.date <= end) t += -e.amt; });
    return t;
  }
  function periodIn(b, upTo) {
    var end = upTo && upTo < b.end ? upTo : b.end, t = 0;
    spends.forEach(function (x) { if (isIn(x) && x.date >= b.start && x.date <= end) t += x.amount || 0; });
    moneyArr("extras", 100).forEach(function (e) { if (e.amt > 0 && e.date >= b.start && e.date <= end) t += Number(e.amt) || 0; });
    return t;
  }
  /* Abgelaufene Budgets: Rest (oder Überzug) = Budget − Ausgaben */
  function closedBudgets() {
    var t = todayStr();
    return sortedBudgets().filter(function (b) { return b.end < t; }).map(function (b) {
      return { b: b, rest: b.amount - periodOut(b) };
    });
  }
  function mBtn(label, fn, cls) { return h("button", { class: cls || "linkbtn", type: "button", onclick: fn }, label); }
  function mField(label, input) { return h("label", { class: "fl" }, label, input); }
  function mInput(val, ph, mode) { var i = h("input", { type: "text", inputmode: mode || "decimal", placeholder: ph || "", maxlength: "40" }); i.value = val == null ? "" : val; return i; }
  function mClose() { moneyEdit = null; renderMoney(); }
  function moneyForm(title, fields, onSave, extraBtns) {
    var f = h("form", { class: "mform", autocomplete: "off" }, h("h3", null, title));
    fields.forEach(function (x) { f.append(x); });
    f.append(h("div", { class: "row" }, h("button", { class: "primary", type: "submit" }, "Speichern"), mBtn("Abbrechen", mClose), extraBtns || null));
    f.addEventListener("submit", function (e) { e.preventDefault(); onSave(); });
    return f;
  }


  /* ---------- Kategorien mit Symbol, Farbe und Unterkategorien (plan/_cats) ---------- */
  var CAT_COLORS = ["#1f7a6b", "#d98a1f", "#3f6797", "#b4682a", "#8c5a80", "#6a9a3a", "#c2441b", "#2aa1b3", "#d6457a", "#7a7a7a"];
  var CAT_EMOJIS = ["🛒", "🧴", "🏠", "🍽️", "🎉", "🚗", "💊", "👕", "📦", "🍎", "☕", "🍕", "🥦", "🎬", "✈️", "🎁", "📱", "💡", "🐶", "👶", "🏋️", "📚", "🧹", "🔧", "🎮", "💇"];
  var CAT_DEF = { "lebensmittel": ["🛒", 0], "drogerie": ["🧴", 1], "haushalt": ["🏠", 2], "restaurant": ["🍽️", 3], "freizeit": ["🎉", 4], "mobilität": ["🚗", 5], "gesundheit": ["💊", 6], "kleidung": ["👕", 7], "sonstiges": ["📦", 9] };
  var catDefs = [], catEdit = null, catOpen = false;
  function catInfo(name) {
    name = String(name || "").trim() || "Sonstiges";
    var k = mNorm(name), d = catDefs.filter(function (x) { return mNorm(x.n) === k; })[0], df = CAT_DEF[name.toLowerCase()], hash = 0;
    for (var i = 0; i < k.length; i++) hash = (hash * 31 + k.charCodeAt(i)) % 997;
    return { name: name, e: (d && d.e) || (df ? df[0] : "🏷️"), c: (d && d.c) || CAT_COLORS[df ? df[1] : hash % 9], p: d && d.p && mNorm(d.p) !== k ? String(d.p) : "" };
  }
  function catTop(name) { var i = catInfo(name); return i.p || i.name; }
  function catSave(list) { catEdit = null; return db.doc("plan/_cats").set({ list: list.slice(0, 60), at: Date.now() }).catch(writeFail); }
  function allCatNames() {
    var seen = {}, out = [];
    DEFAULT_CATS.concat(catDefs.map(function (d) { return d.n; }), spends.map(function (x) { return x.category; })).forEach(function (c) {
      c = String(c || "").trim(); var k = c.toLowerCase(); if (!c || seen[k]) return; seen[k] = 1; out.push(c);
    });
    return out;
  }
  function renderCatEditor() {
    var box = $("moneycats"); box.replaceChildren();
    var names = allCatNames(), infos = names.map(catInfo), tops = infos.filter(function (i) { return !i.p; });
    var det = h("details", { class: "panel mclose" }, h("summary", null, "Kategorien bearbeiten"));
    det.open = catOpen || !!catEdit; det.addEventListener("toggle", function () { catOpen = det.open; });
    det.append(h("p", { class: "meta" }, "Jede Kategorie bekommt ein Symbol und eine Farbe. Unterkategorien gehören zu einer Hauptkategorie und werden im Diagramm zusammengefasst."));
    function catForm(isNew, cur) {
      var st = { e: cur.e, c: cur.c };
      var nm = mInput(cur.name, "z. B. Café", "text"); if (!isNew) nm.disabled = true;
      var em = mInput(st.e, "", "text"); em.maxLength = 4;
      var picks = h("div", { class: "cpicks" }), cols = h("div", { class: "cpicks" });
      function paint() {
        picks.replaceChildren(); cols.replaceChildren();
        CAT_EMOJIS.forEach(function (e) { picks.append(h("button", { type: "button", class: "cpick", "aria-pressed": String(st.e === e), "aria-label": "Symbol " + e, onclick: function () { st.e = e; em.value = e; paint(); } }, e)); });
        CAT_COLORS.forEach(function (c) { var b = h("button", { type: "button", class: "cpick ccol", "aria-pressed": String(st.c === c), "aria-label": "Farbe " + c, onclick: function () { st.c = c; paint(); } }); b.style.background = c; cols.append(b); });
      }
      paint();
      var par = h("select", null, h("option", { value: "" }, "— Hauptkategorie —"));
      var hasKids = !isNew && infos.some(function (i) { return i.p && mNorm(i.p) === mNorm(cur.name); });
      tops.forEach(function (t) { if (mNorm(t.name) !== mNorm(cur.name)) par.append(h("option", { value: t.name }, "Unterkategorie von: " + t.name)); });
      par.value = cur.p || ""; if (hasKids) par.disabled = true;
      return moneyForm(isNew ? "Neue Kategorie" : "Kategorie: " + cur.name, [mField("Name", nm), mField("Symbol (eigenes eintippen oder wählen)", em), picks, h("span", { class: "meta" }, "Farbe"), cols, mField("Einordnung", par)], function () {
        var name = String(nm.value).trim().slice(0, 30);
        if (!name) { toast("Bitte einen Namen eingeben."); return; }
        if (isNew && names.some(function (x) { return mNorm(x) === mNorm(name); })) { toast("Diese Kategorie gibt es schon."); return; }
        var rec = { n: name, e: (String(em.value).trim() || st.e).slice(0, 8), c: st.c };
        if (par.value) rec.p = par.value;
        catSave(catDefs.filter(function (x) { return mNorm(x.n) !== mNorm(name); }).concat([rec])).then(renderMoney);
      }, !isNew && catDefs.some(function (x) { return mNorm(x.n) === mNorm(cur.name); }) ? mBtn("Auf Standard zurücksetzen", function () { catSave(catDefs.filter(function (x) { return mNorm(x.n) !== mNorm(cur.name); })).then(renderMoney); }, "linkbtn danger") : null);
    }
    var ul = h("ul", { class: "mlist" }), formLi = null;
    function row(i, sub) {
      var sw = h("span", { class: "sw" }); sw.style.background = i.c;
      var open = catEdit && catEdit !== "__new" && mNorm(catEdit) === mNorm(i.name);
      ul.append(h("li", { class: sub ? "msub" : "" }, h("span", null, sw, " " + i.e + " " + i.name), h("button", { class: "xedit", type: "button", "aria-label": i.name + " bearbeiten", "aria-expanded": String(!!open), onclick: function () { catEdit = open ? null : i.name; renderMoney(); } }, "✎")));
      if (open) { formLi = h("li", { class: "mformli" }, catForm(false, i)); ul.append(formLi); }
    }
    tops.forEach(function (t) {
      row(t, false);
      infos.filter(function (i) { return i.p && mNorm(i.p) === mNorm(t.name); }).forEach(function (i) { row(i, true); });
    });
    infos.filter(function (i) { return i.p && !tops.some(function (t) { return mNorm(t.name) === mNorm(i.p); }); }).forEach(function (i) { row(i, true); });
    det.append(ul);
    if (catEdit === "__new") det.append(catForm(true, { name: "", e: "🏷️", c: CAT_COLORS[0], p: "" }));
    else det.append(h("div", { class: "row" }, mBtn("+ Kategorie", function () { catEdit = "__new"; renderMoney(); })));
    box.append(det);
    if (formLi) { try { formLi.scrollIntoView({ block: "nearest" }); } catch (x) {} }
  }

  /* ---------- Sparziele (plan/_goals): Monatsüberschuss wird auf die Ziele verteilt ----------
     Überschuss eines abgelaufenen Budget-Zeitraums = Eingänge − Fixkosten − Budget-Ausgaben (+/− Zusatzbuchungen).
     Plus: erst das Prioritäts-Ziel bis es voll ist, der Rest nach Prozent. Minus: von den anderen Zielen nach Prozent, den Rest vom Prioritäts-Ziel. */
  var goalsDoc = [], goalEdit = null, goalMove = null;
  function goalsList() { return goalsDoc.filter(function (g) { return g && typeof g.id === "string" && Number(g.target) > 0; }).slice(0, 6); }
  function goalsSave(list) { goalEdit = null; goalMove = null; goalsDoc = list; return db.doc("plan/_goals").set({ list: list, at: Date.now() }).catch(writeFail); }
  function periodResult(b, upTo) {
    var end = upTo && upTo < b.end ? upTo : b.end, before = dnToStr(dn(b.start) - 1), inc = periodIn(b, upTo), fixed = 0;
    recurEvents(before, end).forEach(function (e) { if (e.amt > 0) inc += e.amt; else if (!e.paid) fixed += -e.amt; });
    var spent = periodOut(b, upTo);
    return { inc: inc, ext: 0, fixed: fixed, spent: spent, R: inc - fixed - spent };
  }
  function calcGoals() {
    var gl = goalsList(), pots = {}, hist = [], hasInc = recurAll().some(function (r) { return recurAmt(r).amt > 0; }) || spends.some(isIn) || moneyArr("extras", 100).some(function (e) { return e.amt > 0; }), est = moneyEst();
    gl.forEach(function (g) { pots[g.id] = g.src === "bal" ? Math.max(0, est ? est.est : 0) : Math.round(Number(g.start) || 0) + (Array.isArray(g.moves) ? g.moves : []).reduce(function (a, m) { return a + (Number(m.a) || 0); }, 0); });
    if (hasInc) closedBudgets().slice().reverse().forEach(function (c) {
      var parts = gl.filter(function (g) { return g.src !== "bal" && c.b.start >= (g.from || "0000-00-00"); });
      if (!parts.length) return;
      var pr = periodResult(c.b), R = pr.R, d = {};
      parts.forEach(function (g) { d[g.id] = 0; });
      var prio = parts.filter(function (g) { return g.prio; })[0] || null, others = parts.filter(function (g) { return !g.prio; });
      if (R >= 0) {
        var rem = R;
        if (prio) { var t = Math.max(0, Math.min(rem, Math.round(prio.target) - pots[prio.id])); d[prio.id] += t; pots[prio.id] += t; rem -= t; }
        others.forEach(function (g) { var add = Math.min(Math.round(rem * (Number(g.pct) || 0) / 100), Math.max(0, Math.round(g.target) - pots[g.id])); d[g.id] += add; pots[g.id] += add; });
      } else {
        var def = -R, taken = 0;
        others.forEach(function (g) { var sub = Math.min(pots[g.id], Math.round(def * (Number(g.pct) || 0) / 100)); d[g.id] -= sub; pots[g.id] -= sub; taken += Math.round(def * (Number(g.pct) || 0) / 100); });
        if (prio && def - taken > 0) { var sb = Math.min(pots[prio.id], def - taken); d[prio.id] -= sb; pots[prio.id] -= sb; }
      }
      hist.push({ b: c.b, R: R, d: d });
    });
    return { pots: pots, hist: hist, hasInc: hasInc };
  }
  function renderGoals() {
    var wrap = h("section", { class: "panel mgoal" }, h("h2", null, "Sparziele")), gl = goalsList(), cg = calcGoals();
    if (!gl.length) wrap.append(h("p", { class: "fair" }, "Legt Ziele an, zum Beispiel Urlaub. Am Ende jedes Budget-Zeitraums wird verteilt, was von euren Einzahlungen übrig bleibt. Wird zu viel ausgegeben, wird es abgezogen."));
    else if (!cg.hasInc) wrap.append(h("p", { class: "mwarn" }, "Trag unter „Statistik“ bei den regelmäßigen Zahlungen die Einzahlungen ein (zum Beispiel F am 25., C am 28.). Erst dann kann der Überschuss berechnet werden."));
    var recent = cg.hist.slice(-3).map(function (x) { return x.R; }), avg = recent.length ? recent.reduce(function (a, v) { return a + v; }, 0) / recent.length : 0;
    gl.forEach(function (g) {
      var pot = cg.pots[g.id], tgt = Math.round(g.target), prog = Math.max(0, Math.min(100, pot / tgt * 100)), left = tgt - pot;
      var card = h("div", { class: "goalcard" }), pen = h("button", { class: "evico gpen", type: "button", "aria-label": g.name + " bearbeiten", onclick: function () { goalMove = null; goalEdit = goalEdit === g.id ? null : g.id; renderMoney(); } });
      pen.innerHTML = EVI.edit;
      var bar = h("div", { class: "pbar" }, (function () { var sp = h("span"); sp.style.width = prog + "%"; return sp; })());
      card.append(pen, h("div", { class: "gname" }, (g.prio ? "⭐ " : "🎯 ") + (g.name || "Sparziel")), h("div", { class: "pwrap" }, bar),
        h("p", { class: "fair" }, left <= 0 ? "Ziel erreicht! 🎉 " + eur(pot) + " von " + eur(tgt) : (g.src === "bal" ? "Kontostand " : "") + eur(pot) + " von " + eur(tgt) + " (" + pct(prog) + "). Noch " + eur(left) + "."));
      if (g.src === "bal") {
        card.append(h("p", { class: "meta" }, "Wird aus dem Gesamt-Kontostand gefüllt" + (moneyEst() ? "" : " · trag oben den Kontostand ein")));
        if (goalEdit === g.id) card.append(goalForm(g));
        wrap.append(card); return;
      }
      var share = g.prio ? avg : avg * (Number(g.pct) || 0) / 100;
      var meta = g.prio ? "Priorität: wird zuerst gefüllt" : "Anteil: " + (Number(g.pct) || 0) + " % vom Überschuss";
      if (left > 0 && cg.hasInc && share > 0) { var mo = Math.ceil(left / share); meta += " · bei etwa " + eur(Math.round(share)) + " im Monat in ca. " + mo + (mo === 1 ? " Monat" : " Monaten"); }
      card.append(h("p", { class: "meta" }, meta));
      if (goalEdit === g.id) card.append(goalForm(g));
      else if (goalMove === g.id) card.append(moveForm(g));
      else card.append(h("div", { class: "row" }, mBtn("Einzahlen / Auszahlen", function () { goalEdit = null; goalMove = g.id; renderMoney(); })));
      wrap.append(card);
    });
    if (goalEdit === "new") wrap.append(goalForm(null));
    else if (gl.length < 6) wrap.append(h("div", { class: "row" }, mBtn("+ Sparziel", function () { goalMove = null; goalEdit = "new"; renderMoney(); }, gl.length ? "linkbtn" : "primary")));
    /* Zwischenstand des laufenden Zeitraums */
    var cur = resolveBudget(), t0 = todayStr();
    if (gl.length && cg.hasInc && cur && cur.start <= t0 && t0 <= cur.end) {
      var pr = periodResult(cur, t0);
      wrap.append(h("p", { class: "meta" }, "Läuft gerade (bis " + fmtY(cur.end) + "): bisher " + signed(pr.R) + " von den Eingängen übrig. Verteilt wird am Ende des Zeitraums."));
    }
    if (cg.hist.length) {
      var ul = h("ul", { class: "mlist" });
      cg.hist.slice(-6).reverse().forEach(function (x) {
        var txt = gl.filter(function (g) { return x.d[g.id]; }).map(function (g) { return g.name + " " + signed(x.d[g.id]); }).join(", ");
        ul.append(h("li", null, h("span", null, budgetLabel(x.b), h("small", null, txt || "nichts verteilt")), h("b", { class: x.R < 0 ? "neg" : "pos" }, signed(x.R))));
      });
      wrap.append(h("details", { class: "mclose" }, h("summary", null, "Monatsabschlüsse (übrig von den Eingängen)"), ul,
        h("p", { class: "meta" }, "Übrig = Eingänge − Fixkosten − Budget-Ausgaben (plus Zusatzbuchungen).")));
    }
    return wrap;
  }
  function goalForm(g) {
    var nm = mInput(g ? g.name : "", "z. B. Urlaub", "text"), tg = mInput(g ? toInput(g.target) : "", "z. B. 1000"), st = mInput(g && g.start ? toInput(g.start) : "", "z. B. 0"), pc = mInput(g ? String(g.pct || 0) : "50", "z. B. 50", "numeric");
    var pr = h("input", { type: "checkbox" }); pr.checked = !!(g && g.prio);
    var src = h("select", null, h("option", { value: "sur" }, "Überschuss des Budgets (am Ende jedes Zeitraums)"), h("option", { value: "bal" }, "Gesamt-Kontostand (zählt, was auf dem Konto liegt)"));
    src.value = g && g.src === "bal" ? "bal" : "sur";
    var fSt = mField("Schon gespart (Startbetrag, optional)", st), fPc = mField("Anteil vom Überschuss in % (0–100)", pc), fPr = h("label", { class: "chk" }, pr, " Priorität: wird zuerst gefüllt, bevor die anderen etwas bekommen");
    function sync() { var b = src.value === "bal"; fSt.hidden = b; fPc.hidden = b; fPr.hidden = b; }
    src.addEventListener("change", sync); sync();
    var list = goalsList();
    return moneyForm(g ? "Sparziel bearbeiten" : "Neues Sparziel", [mField("Name", nm), mField("Zielbetrag in Euro", tg), mField("Wird gefüllt aus", src), fSt, fPc, fPr], function () {
      var bal = src.value === "bal";
      var t = parseEuro(tg.value), sv = String(st.value).trim() ? parseEuro(st.value) : 0, pp = Math.round(Number(String(pc.value).replace(",", ".")));
      if (t === null || sv === null || (!bal && !(pp >= 0 && pp <= 100))) { toast("Bitte Zielbetrag, Startbetrag und einen Anteil von 0 bis 100 eingeben."); return; }
      var rec = { id: g ? g.id : mUid(), name: String(nm.value).trim().slice(0, 30), target: t, start: bal ? 0 : sv, pct: bal ? 0 : pp, prio: bal ? false : pr.checked, src: bal ? "bal" : "sur", from: g ? g.from : todayStr(), moves: g && Array.isArray(g.moves) ? g.moves : [] };
      var next = (g ? list.map(function (x) { return x.id === g.id ? rec : x; }) : list.concat([rec])).map(function (x) { return rec.prio && x.id !== rec.id ? Object.assign({}, x, { prio: false }) : x; });
      var sum = next.filter(function (x) { return !x.prio && x.src !== "bal"; }).reduce(function (a, x) { return a + (Number(x.pct) || 0); }, 0);
      if (sum > 100) { toast("Die Anteile ergeben zusammen " + sum + " %. Mehr als 100 % geht nicht."); return; }
      goalsSave(next).then(renderMoney);
    }, g ? mBtn("Ziel löschen", function () { goalsSave(list.filter(function (x) { return x.id !== g.id; })).then(renderMoney); }, "linkbtn danger") : null);
  }
  function moveForm(g) {
    var kind = h("select", null, h("option", { value: "in" }, "Einzahlen"), h("option", { value: "out" }, "Auszahlen")), am = mInput("", "z. B. 100"), nt = mInput("", "Wofür (optional)", "text");
    var mv = Array.isArray(g.moves) ? g.moves : [];
    var f = moneyForm("Einzahlen / Auszahlen: " + g.name, [mField("Art", kind), mField("Betrag in Euro", am), mField("Notiz", nt)], function () {
      var v = parseEuro(am.value); if (v === null) { toast("Bitte einen Betrag eingeben."); return; }
      var rec = Object.assign({}, g, { moves: mv.concat([{ d: todayStr(), a: kind.value === "out" ? -v : v, n: String(nt.value).trim().slice(0, 30) }]).slice(-15) });
      goalsSave(goalsList().map(function (x) { return x.id === g.id ? rec : x; })).then(renderMoney);
    });
    return f;
  }
  function renderMoney() {
    if (!$("moneyhead")) return;
    var box = $("moneyhead"), goal = $("moneygoal"), extra = $("moneyextra"), fix = $("moneyfix"), tabs = $("moneytabs");
    if (!box) return;
    box.replaceChildren(); goal.replaceChildren(); extra.replaceChildren(); fix.replaceChildren(); $("moneyrec").replaceChildren();
    if (dbMissing || budgets === null || !db) { box.hidden = true; goal.hidden = true; extra.hidden = true; fix.hidden = true; tabs.hidden = true; return; }
    box.hidden = false; tabs.hidden = false;
    Array.prototype.forEach.call(tabs.querySelectorAll("button"), function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-v") === moneyTab)); });
    var est = moneyEst(), a = moneyDoc.acct, t = todayStr();

    /* --- Kopf: Kontostand --- */
    var head = h("section", { class: "panel mhead" });
    var pen = h("button", { class: "evico mpen", type: "button", "aria-label": "Kontostand bearbeiten", title: "Kontostand bearbeiten", onclick: function () { moneyMenu = false; moneyEdit = moneyEdit === "acct" ? null : "acct"; renderMoney(); } });
    pen.innerHTML = EVI.edit;
    var plus = h("button", { class: "mplus", type: "button", "aria-label": "Neue Buchung", onclick: function () { openSheet(); } }, "+");
    head.append(pen, h("div", { class: "mtop" }, h("div", { class: "mamt" }, h("span", { class: "mlbl" }, "Kontostand"),
      h("div", { class: "mbig" + (est && est.est < 0 ? " neg" : "") }, est ? eur(est.est) : "–")), plus));
    if (!est && !moneyEdit) head.append(h("p", { class: "meta" }, "Tippe auf den Stift und trag den echten Stand ein."));
    if (moneyMenu) head.append(h("div", { class: "mmenu" },
      sortedBudgets().length ? mBtn("Ausgabe im Budget", function () { moneyMenu = false; moneyTab = "budget"; lsSet("pp-moneytab", "budget"); spendOpen = true; renderSpend(); try { $("spendform").scrollIntoView({ block: "center" }); $("samount").focus(); } catch (x) {} }) : null,
      mBtn("Auszahlung", function () { moneyMenu = false; moneyEdit = "extra:out"; renderMoney(); }),
      mBtn("Einzahlung", function () { moneyMenu = false; moneyEdit = "extra:in"; renderMoney(); }),
      mBtn("Regelmäßige Zahlung", function () { moneyMenu = false; moneyTab = "stat"; lsSet("pp-moneytab", "stat"); moneyEdit = "fixed:new"; renderSpend(); })));
    if (moneyEdit === "acct" && est) head.append(h("p", { class: "meta" }, "Letzter echter Stand: " + eur(a.bal) + " am " + fmtY(a.date) + ". Seitdem: Eingänge " + signed(est.parts.inc + est.parts.extra) + ", Ausgaben " + signed(-est.parts.spend) + ", Fixkosten " + signed(-est.parts.fixed) + "."),
      h("p", { class: "mwarn" }, "Der Stand ist eine Schätzung, nicht live von der Bank. Setz ihn ab und zu auf den echten Wert."));
    if (moneyEdit === "acct") {
      var bi = mInput(a ? toInput(Math.abs(a.bal)) : "", "z. B. 2340,18"); if (a && a.bal < 0) bi.value = "-" + bi.value;
      head.append(moneyForm("Echter Kontostand heute", [mField("Betrag in Euro (Minus mit -)", bi)], function () {
        var v = parseSigned(bi.value); if (v === null && String(bi.value).replace(/[\s€,.0]/g, "") !== "") { toast("Bitte einen Betrag eingeben, z. B. 2340,18"); return; }
        if (v === null) v = 0;
        moneyEdit = null; moneySave({ acct: { bal: v, date: t, at: Date.now() } }).then(renderMoney);
      }));
    }
    var xm = /^extra:(in|out)$/.exec(moneyEdit || "");
    if (xm) {
      var isOut = xm[1] === "out", ea = mInput("", "z. B. 150"), en = mInput("", isOut ? "z. B. Miete, Reparatur, Bargeld" : "z. B. Nebenkosten-Gutschrift", "text"), ed = h("input", { type: "date" }); ed.value = t;
      var ec = h("select", null, h("option", { value: "" }, "– keine –")); allCatNames().forEach(function (c) { ec.append(h("option", { value: c }, c)); });
      head.append(moneyForm(isOut ? "Auszahlung (Geld geht vom Konto)" : "Einzahlung (Geld kommt aufs Konto)", [mField("Betrag in Euro", ea), mField("Wofür", en)].concat(isOut ? [mField("Kategorie (für die Statistik)", ec)] : []).concat([mField("Datum", ed)]), function () {
        var v = parseEuro(ea.value); if (v === null) { toast("Bitte einen Betrag eingeben, z. B. 150"); return; }
        var list = moneyArr("extras", 100), rec = { id: mUid(), date: ed.value || t, amt: isOut ? -v : v, note: String(en.value).trim().slice(0, 40), by: me === "F" || me === "C" ? me : "", at: Date.now() };
        if (isOut && ec.value) rec.cat = ec.value.slice(0, 30);
        list.unshift(rec);
        moneyEdit = null; moneyTab = "konto"; lsSet("pp-moneytab", "konto");
        moneySave({ extras: list.slice(0, 80) }).then(renderSpend);
      }));
    }
    box.append(head);

    goal.append(renderGoals());

    /* --- Konto: alle Buchungen --- */
    extra.append(renderLedger());
    renderCatEditor();
    var onBudget = moneyTab === "budget";
    goal.hidden = !onBudget; extra.hidden = moneyTab !== "konto"; fix.hidden = moneyTab !== "stat"; $("moneyrec").hidden = moneyTab !== "stat";
  }
  /* Alle Buchungen in einer Liste: Budget-Ausgaben, Ein-/Auszahlungen und wiederkehrende Zahlungen */
  var ledgerMax = 30;
  function showReceipt(path) {
    if (!db || !db.imgGet) return;
    db.imgGet(path).then(function (blob) {
      var fr = new FileReader();
      fr.onload = function () {
        var ov = h("div", { class: "mailov rcpt", role: "dialog", "aria-label": "Beleg" }, h("img", { class: "rcptimg", src: String(fr.result), alt: "Beleg" }));
        ov.addEventListener("click", function () { ov.remove(); });
        document.body.append(ov);
      };
      fr.readAsDataURL(blob);
    }).catch(function () { toast("Das Bild konnte nicht geladen werden."); });
  }
  function ledgerItems(future) {
    var a = moneyDoc.acct, t = todayStr(), out = [], d90 = dnToStr(dn(t) - 90);
    function old(date, at) { return !!a && (date < a.date || (date === a.date && (at || 0) <= (a.at || 0))); }
    function ok(d) { return future ? d > t : d <= t; }
    spends.forEach(function (x) {
      if (!x.date || !ok(x.date)) return;
      var cat = String(x.category || "").trim() || "Sonstiges", rt = repeatText(x);
      out.push({ date: x.date, at: x.at || 0, amt: isIn(x) ? (x.amount || 0) : -(x.amount || 0), label: (isIn(x) ? "💶" : catInfo(cat).e) + " " + (x.what || x.place || cat), sub: [cat, x.place && x.what ? x.place : "", rt ? "↻ " + rt : ""].filter(Boolean).join(" · "), old: !future && old(x.date, x.at), color: isIn(x) ? "" : catInfo(cat).c, sp: x, img: x.img });
    });
    moneyArr("extras", 100).forEach(function (e) {
      if (!e.date || !ok(e.date)) return;
      out.push({ date: e.date, at: e.at || 0, amt: Number(e.amt) || 0, label: (e.cat ? catInfo(e.cat).e + " " : "") + (e.note || (e.amt < 0 ? "Auszahlung" : "Einzahlung")), sub: (e.cat ? e.cat + " · " : "") + (e.by ? e.by : "Buchung"), old: !future && !!a && (e.at || 0) <= (a.at || 0), id: e.id, ex: e, color: e.cat ? catInfo(e.cat).c : "" });
    });
    if (future) recurEvents(t, dnToStr(dn(t) + 30)).forEach(function (e) { if (!e.paid) out.push({ date: e.date, at: 0, amt: e.amt, label: e.r.name, sub: "regelmäßig · " + recurText(e.r), old: false, rid: e.r.id }); });
    else recurEvents(a && a.date > d90 ? a.date : d90, t).forEach(function (e) { if (!e.paid) out.push({ date: e.date, at: 0, amt: e.amt, label: e.r.name, sub: "regelmäßig · " + recurText(e.r), old: false }); });
    return out.sort(function (x, y) { return future ? x.date.localeCompare(y.date) || x.at - y.at : y.date.localeCompare(x.date) || y.at - x.at; });
  }
  function ledgerRow(e, faded) {
    var li = h("li", { class: faded ? "mold" : "" }, h("span", null, e.label, h("small", null, fmtY(e.date) + " · " + e.sub + (e.old ? " · vor dem Kontostand" : ""))), h("b", { class: e.amt < 0 ? "neg" : "pos" }, signed(e.amt)));
    if (e.color) { li.classList.add("macc"); li.style.borderLeftColor = e.color; }
    if ((e.sp || e.ex) && !e.rid) {
      li.classList.add("mtap"); li.tabIndex = 0; li.setAttribute("role", "button"); li.setAttribute("aria-label", e.label + " bearbeiten");
      li.addEventListener("click", function (ev) { if (ev.target.closest && ev.target.closest("button")) return; openSheetEdit(e); });
      li.addEventListener("keydown", function (ev) { if ((ev.key === "Enter" || ev.key === " ") && ev.target === li) { ev.preventDefault(); openSheetEdit(e); } });
    }
    if (e.img) li.querySelector("small").append(" ", h("button", { class: "xedit", type: "button", "aria-label": "Beleg ansehen", onclick: function () { showReceipt(e.img); } }, "📎"));
    if (e.rid) li.append(h("button", { class: "x", type: "button", "aria-label": "Regelmäßige Zahlung beenden", onclick: function () { var all = recurAll(); recurSave(all.filter(function (x) { return x.id !== e.rid; })).then(function () { toast("Regelmäßige Zahlung beendet.", "Rückgängig", function () { recurSave(all); }); renderSpend(); }); } }, "×"));
    else if (e.id) li.append(h("button", { class: "x", type: "button", "aria-label": "Buchung löschen", onclick: function () { moneySave({ extras: moneyArr("extras", 100).filter(function (x) { return x.id !== e.id; }) }).then(renderSpend); } }, "×"));
    else if (e.sp) li.append(h("button", { class: "x", type: "button", "aria-label": "Ausgabe löschen", onclick: function () { delSpend(e.sp); } }, "×"));
    return li;
  }
  function renderLedger() {
    var wrap = h("section", { class: "panel" }, h("h2", null, "Buchungen")), items = ledgerItems(false), up = ledgerItems(true);
    if (!moneyDoc.acct) wrap.append(h("p", { class: "mwarn" }, "Setz oben mit dem Stift den echten Kontostand. Danach rechnet die App alles mit."));
    if (up.length) {
      var ul = h("ul", { class: "mlist" });
      up.forEach(function (e) { ul.append(ledgerRow(e, true)); });
      var ud = h("details", { class: "mclose" }, h("summary", null, "Geplant (" + up.length + ")"), ul);
      ud.open = lsGet("pp-fold-upc") === "1";
      ud.addEventListener("toggle", function () { lsSet("pp-fold-upc", ud.open ? "1" : "0"); });
      wrap.append(ud);
    }
    if (!items.length) wrap.append(h("p", { class: "fair" }, "Noch keine Buchungen. Mit dem grünen Plus oben trägst du Ausgaben, Einzahlungen und Auszahlungen ein."));
    var ls = h("ul", { class: "mlist" });
    var shown = items.slice(0, ledgerMax), curM = "", curUl = null;
    shown.forEach(function (e) {
      var ym = e.date.slice(0, 7);
      if (ym !== curM) {
        curM = ym;
        var tot = items.filter(function (x) { return x.date.slice(0, 7) === ym; }).reduce(function (a, x) { return a + x.amt; }, 0);
        wrap.append(h("div", { class: "mmonth" }, h("span", null, MONTHS[Number(ym.slice(5, 7)) - 1] + " " + ym.slice(0, 4)), h("b", { class: tot < 0 ? "neg" : "pos" }, signed(tot))));
        curUl = h("ul", { class: "mlist" }); wrap.append(curUl);
      }
      curUl.append(ledgerRow(e, false));
    });
    if (items.length > ledgerMax) wrap.append(h("div", { class: "row" }, mBtn("Mehr anzeigen", function () { ledgerMax += 30; renderMoney(); })));
    wrap.append(h("p", { class: "meta" }, "Geplant: Zahlungen in der Zukunft und regelmäßige Zahlungen der nächsten 30 Tage. Der farbige Rand zeigt die Kategorie."));
    return wrap;
  }
  function signed(c) { return (c > 0 ? "+" : c < 0 ? "−" : "") + eur(Math.abs(c)); }

  /* Vorschläge: Ausgaben, die in mindestens 3 verschiedenen Monaten mit ähnlichem Betrag vorkommen */
  function fixedSuggestions() {
    var groups = {}, ign = Array.isArray(moneyDoc.ignore) ? moneyDoc.ignore : [], have = recurAll().map(function (f) { return mNorm(f.name); }).filter(Boolean);
    spends.forEach(function (x) {
      if (!x.date || !((x.amount || 0) > 0)) return;
      var k = mNorm(x.place) || mNorm(x.what); if (!k || k.length < 3) return;
      (groups[k] = groups[k] || []).push(x);
    });
    var out = [];
    Object.keys(groups).forEach(function (k) {
      if (ign.indexOf(k) >= 0 || have.some(function (hv) { return k.indexOf(hv) >= 0 || hv.indexOf(k) >= 0; })) return;
      var list = groups[k].sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
      var byMonth = {}; list.forEach(function (x) { var m = x.date.slice(0, 7); if (!byMonth[m]) byMonth[m] = x; });
      var months = Object.keys(byMonth).sort().reverse(); if (months.length < 3) return;
      var recent = months.slice(0, 4).map(function (m) { return byMonth[m]; });
      var amts = recent.map(function (x) { return x.amount; }).sort(function (a, b) { return a - b; });
      var med = amts[Math.floor(amts.length / 2)];
      if (recent.filter(function (x) { return Math.abs(x.amount - med) <= med * 0.3; }).length < 3) return;
      var days = recent.map(function (x) { return Number(x.date.slice(8, 10)); }).sort(function (a, b) { return a - b; });
      out.push({ key: k, name: String(list[0].place || list[0].what || k).trim().slice(0, 40), amt: Math.round(amts.reduce(function (a, v) { return a + v; }, 0) / amts.length), day: days[Math.floor(days.length / 2)], n: months.length });
    });
    return out.sort(function (a, b) { return b.amt - a.amt; }).slice(0, 8);
  }
  function renderFixed(box) {
    var all = recurAll(), t = todayStr();
    var fp = h("section", { class: "panel" }, h("h2", null, "Wiederkehrende Zahlungen"));
    if (!all.length) fp.append(h("p", { class: "fair" }, "Noch nichts eingetragen. Trag Einzahlungen (z. B. Gehalt am 25.) und Auszahlungen (Miete, Strom, Handy, Abos) ein. Du bestimmst den Abstand selbst, zum Beispiel alle 2 Wochen oder alle 3 Monate."));
    var rowsL = [], seenS = {};
    all.forEach(function (f) {
      var r = recurAmt(f), up = r.est && Number(f.amt) < 0 && r.last[0] > -Number(f.amt) * 1.1, nx = recurDates(f, dnToStr(dn(t) - 1), dnToStr(dn(t) + 800))[0];
      rowsL.push({ amt: r.amt, pm: perMonth(r.amt, f.every, f.unit), li: h("li", { class: "mfix" }, h("span", null, f.name + " · " + recurText(f), h("small", null, (nx ? "nächste am " + fmtY(nx) : "keine weitere Zahlung") + (r.est ? " · ca. aus den letzten Ausgaben (" + r.last.map(function (v) { return eur(v); }).join(", ") + ")" + (up ? " · ⚠️ teurer geworden" : "") : ""))),
        h("b", { class: r.amt < 0 ? "neg" : "pos" }, (r.est ? "ca. " : "") + signed(r.amt)),
        h("button", { class: "xedit", type: "button", "aria-label": f.name + " bearbeiten", onclick: function () { moneyEdit = "fixed:" + f.id; renderMoney(); } }, "✎")) });
    });
    spends.slice().sort(function (x, y) { return String(y.date).localeCompare(String(x.date)); }).forEach(function (x) {
      if (!x.repeat || !x.series || seenS[x.series]) return; seenS[x.series] = 1;
      var ev = x.repeat === "custom" ? x.every : 1, un = x.repeat === "week" ? "w" : x.repeat === "year" ? "j" : x.repeat === "custom" ? x.unit : "m", v = -(x.amount || 0);
      rowsL.push({ amt: v, pm: perMonth(v, ev, un), li: h("li", null, h("span", null, x.place || x.what || x.category || "Ausgabe", h("small", null, repeatText(x) + " · aus dem Budget (löschen unter „Buchungen“)")), h("b", { class: "neg" }, signed(v))) });
    });
    rowsL.sort(function (x, y) { return (y.amt > 0) - (x.amt > 0) || Math.abs(y.amt) - Math.abs(x.amt); });
    var fl = h("ul", { class: "mlist" }); rowsL.forEach(function (r) { fl.append(r.li); });
    if (rowsL.length) {
      fp.append(fl);
      var sI = rowsL.reduce(function (a, r) { return r.pm > 0 ? a + r.pm : a; }, 0), sO = rowsL.reduce(function (a, r) { return r.pm < 0 ? a - r.pm : a; }, 0);
      fp.append(h("div", { class: "mrow" }, h("span", null, "Eingänge pro Monat"), h("b", { class: "pos" }, signed(sI))),
        h("div", { class: "mrow" }, h("span", null, "Ausgaben pro Monat"), h("b", { class: "neg" }, signed(-sO))),
        h("div", { class: "mrow tot" }, h("span", null, "Bleibt"), h("b", { class: sI - sO < 0 ? "neg" : "pos" }, signed(sI - sO))),
        h("p", { class: "meta" }, "Monatswerte sind umgerechnet."));
    }
    var m = /^fixed:(.+)$/.exec(moneyEdit || "");
    if (m) {
      var cur = all.filter(function (x) { return x.id === m[1]; })[0] || null, cv = cur ? recurAmt(cur).amt : 0;
      var fn = mInput(cur ? cur.name : "", "z. B. Miete oder Gehalt F", "text"), fa = mInput(cur ? toInput(Math.abs(cur.amt)) : "", "z. B. 900"), fs = h("input", { type: "date" }), fe = h("input", { type: "date" });
      fs.value = cur ? cur.start : t; fe.value = cur && cur.end ? cur.end : "";
      var kd = h("select", null, h("option", { value: "out" }, "Auszahlung (Geld geht vom Konto)"), h("option", { value: "in" }, "Einzahlung (Geld kommt aufs Konto)")); kd.value = cur && Number(cur.amt) > 0 ? "in" : "out";
      var ev = mInput(cur ? String(cur.every || 1) : "1", "1", "numeric"), un = h("select", null, h("option", { value: "d" }, "Tage"), h("option", { value: "w" }, "Wochen"), h("option", { value: "m" }, "Monate"), h("option", { value: "j" }, "Jahre")); un.value = cur ? cur.unit : "m";
      var auto = h("input", { type: "checkbox" }); auto.checked = cur ? !!cur.auto : false;
      var fAuto = h("label", { class: "chk" }, auto, " Betrag automatisch aus den letzten Ausgaben schätzen (nur Auszahlungen)");
      fp.append(moneyForm(cur ? "Regelmäßige Zahlung bearbeiten" : "Neue regelmäßige Zahlung", [mField("Name (bei Auszahlungen so wie bei den Ausgaben, z. B. Telekom)", fn), mField("Art", kd), mField("Betrag in Euro", fa), mField("Erste Zahlung am", fs),
        h("div", { class: "fl" }, "Wiederholt sich alle", h("div", { class: "row" }, ev, un)), mField("Bis (leer lassen = unbegrenzt)", fe), fAuto], function () {
        var v = parseEuro(fa.value), n = Math.round(Number(ev.value)), nm = String(fn.value).trim().slice(0, 40);
        if (!nm || v === null || !fs.value) { toast("Bitte Name, Betrag und Startdatum eingeben."); return; }
        if (!(n >= 1 && n <= 99)) { toast("Bitte beim Abstand eine Zahl von 1 bis 99 eingeben."); return; }
        var rec = { id: cur ? cur.id : mUid(), name: nm, amt: kd.value === "in" ? v : -v, start: fs.value, every: n, unit: un.value, auto: kd.value === "out" && auto.checked };
        if (fe.value) rec.end = fe.value;
        if (!cur && all.length >= 40) { toast("Mehr als 40 regelmäßige Zahlungen gehen nicht."); return; }
        moneyEdit = null; recurSave(cur ? all.map(function (x) { return x.id === cur.id ? rec : x; }) : all.concat([rec])).then(renderMoney);
      }, cur ? mBtn("Löschen", function () { moneyEdit = null; recurSave(all.filter(function (x) { return x.id !== cur.id; })).then(renderMoney); }, "linkbtn danger") : null));
    } else fp.append(h("div", { class: "row" }, mBtn("+ Regelmäßige Zahlung", function () { moneyEdit = "fixed:new"; renderMoney(); })));
    box.append(fp);
    var sg = fixedSuggestions();
    if (sg.length) {
      var sp = h("section", { class: "panel" }, h("h2", null, "Erkannt in euren Ausgaben"), h("p", { class: "meta" }, "Diese Ausgaben kamen in mehreren Monaten ähnlich vor. Sind sie regelmäßig?"));
      sg.forEach(function (x) {
        sp.append(h("div", { class: "msug" }, h("span", null, h("b", null, x.name), " · ca. " + eur(x.amt) + " um den " + x.day + ". (" + x.n + " Monate)"),
          h("span", { class: "row" },
            mBtn("Übernehmen", function () { if (all.length >= 40) { toast("Mehr als 40 regelmäßige Zahlungen gehen nicht."); return; } recurSave(all.concat([{ id: mUid(), name: x.name, amt: -x.amt, start: "2020-01-01", every: 1, unit: "m", day: x.day, auto: true }])).then(renderMoney); }),
            mBtn("Ignorieren", function () { moneySave({ ignore: (Array.isArray(moneyDoc.ignore) ? moneyDoc.ignore : []).concat([x.key]).slice(-30) }).then(renderMoney); }))));
      });
      box.append(sp);
    }
  }

  function applyMoneyTabs() {
    var onB = moneyTab === "budget";
    ["budgetbar", "budgetform", "spendlist"].forEach(function (id) { if (!onB) $(id).hidden = true; });
    if (moneyTab === "konto") $("spendsum").hidden = true;
    $("spendopen").hidden = true;
    if (moneyTab !== "stat") { $("spendstat").hidden = true; $("spendcats").hidden = true; }
    $("moneycats").hidden = moneyTab !== "stat";
  }
  $("moneytabs").addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("button"); if (!b) return;
    moneyTab = b.getAttribute("data-v"); lsSet("pp-moneytab", moneyTab); moneyEdit = null; renderSpend();
  });
  function renderSpend() { renderSpend0(); if (budgets !== null && !dbMissing) applyMoneyTabs(); }
  function renderSpend0() {
    renderMoney();
    var head = $("spendhead");
    var parts = ["budgetbar", "budgetform", "spendsum", "spendopen", "spendlist", "spendcats", "spendstat"];
    function hideAll() { parts.forEach(function (id) { $(id).hidden = true; }); }
    var ban = $("spendbanner"); ban.replaceChildren();
    if (dbMissing) {
      head.textContent = "Finanzen";
      hideAll();
      ban.append(h("div", { class: "banner" }, h("p", null, connText())));
      return;
    }
    if (budgets === null) { head.textContent = "Finanzen werden geladen …"; hideAll(); return; }

    var list = sortedBudgets();
    var b = resolveBudget();
    if (b) { curBudget = b.id; }
    $("budgetbar").hidden = !list.length;
    head.hidden = false;
    $("budgetform").hidden = !budgetForm;
    $("budgettitle").textContent = budgetForm === "edit" ? "Budget bearbeiten" : (list.length ? "Neues Budget" : "Euer erstes Budget");
    $("budgetcancel").hidden = !list.length;
    $("budgetdel").hidden = budgetForm !== "edit";
    $("budgetdel").textContent = confirmBudgetDel ? "Ja, Budget löschen" : "Budget löschen";
    $("budgetdel").className = "linkbtn" + (confirmBudgetDel ? " danger" : "");

    $("spendform").hidden = !spendOpen; $("sheetbg").hidden = !spendOpen; $("spendopen").hidden = true; $("spendstat").hidden = true;
    var sum = $("spendsum"), lst = $("spendlist"), cats = $("spendcats");
    sum.replaceChildren(); lst.replaceChildren(); cats.replaceChildren();
    if (!b) {
      head.textContent = "Noch kein Budget";
      $("spendstat").hidden = true;
      sum.hidden = true; lst.hidden = true; cats.hidden = true;
      return;
    }
    sum.hidden = false; lst.hidden = false; cats.hidden = false;

    var mine = spends.filter(function (s) { return !isIn(s) && s.date >= b.start && s.date <= b.end; });
    var spent = periodOut(b), incPeriod = periodIn(b);
    var left = b.amount - spent;
    var over = left < 0;
    var today = dn(todayStr()), ds = dn(b.start), de = dn(b.end);
    var totalDays = de - ds + 1;
    var daysLeft = today > de ? 0 : Math.min(totalDays, de - Math.max(today, ds) + 1);
    var fill = Math.min(100, spent / b.amount * 100);

    head.hidden = true;
    var bi = list.indexOf(b);   // Liste: neueste zuerst
    $("budtitle").textContent = (b.name ? b.name + " · " : "") + fmt(b.start) + " – " + fmtY(b.end);
    $("budprev").disabled = bi >= list.length - 1;
    $("budnext").disabled = bi <= 0;

    var note;
    if (today < ds) note = "Der Zeitraum startet am " + fmtY(b.start) + ".";
    else if (today > de) note = "Der Zeitraum ist am " + fmtY(b.end) + " zu Ende gegangen.";
    else if (over) note = "Noch " + daysLeft + (daysLeft === 1 ? " Tag" : " Tage") + " bis zum Ende, das Budget ist aber schon aufgebraucht.";
    else note = "Noch " + daysLeft + (daysLeft === 1 ? " Tag" : " Tage") + " bis zum " + fmtY(b.end) + ". Das sind " + eur(Math.floor(left / daysLeft)) + " pro Tag.";

    var wrap = h("div", { class: "pwrap" }, h("div", { class: "pbar" + (over ? " over" : ""), role: "img", "aria-label": pct(spent / b.amount * 100) + " des Budgets ausgegeben" }, h("span", { style: "width:" + fill + "%" })));
    if (today >= ds && today <= de) wrap.append(h("div", { class: "ptick", style: "left:calc(" + ((today - ds + 1) / totalDays * 100) + "% - 1px)", title: "Heute" }));
    sum.append(h("div", { class: "budsum" },
      h("div", { class: "duo sumduo" },
        h("div", { class: "who K" + (over ? " over" : "") }, h("span", { class: "num" }, eur(Math.abs(left))), h("span", { class: "lbl" }, over ? "drüber" : "übrig")),
        h("div", { class: "who R" }, h("span", { class: "num" }, eur(b.amount)), h("span", { class: "lbl" }, "Budget"))),
      wrap,
      h("p", { class: "fair" }, eur(spent) + " ausgegeben (" + pct(spent / b.amount * 100) + "). " + note),
      incPeriod ? h("p", { class: "fair" }, "Einnahmen in diesem Zeitraum: +" + eur(incPeriod)) : null,
      h("p", { class: "foot" }, "Der Strich zeigt, wie weit der Zeitraum heute ist." + (b.repeat === true ? " Dieses Budget wiederholt sich automatisch." : ""))));

    /* Vorschläge für Kategorien */
    var dl = $("catlist"); dl.replaceChildren();
    var seen = {};
    DEFAULT_CATS.concat(catDefs.map(function (d) { return d.n; }), spends.map(function (s) { return s.category; })).forEach(function (c) {
      c = String(c || "").trim(); if (!c || seen[c.toLowerCase()]) return;
      seen[c.toLowerCase()] = true; dl.append(h("option", { value: c }));
    });

    /* Liste */
    if (!mine.length) {
      lst.append(h("div", { class: "empty" }, h("b", null, "Noch keine Ausgaben in diesem Budget"), h("span", null, "Trag mit dem grünen Plus die erste Ausgabe ein. Alle Ausgaben stehen im Reiter „Buchungen“.")));
    }
    var exPie = moneyArr("extras", 100).filter(function (e) { return e.amt < 0 && e.cat && e.date >= b.start && e.date <= b.end; }).map(function (e) { return { amount: -e.amt, category: e.cat, place: e.note, date: e.date }; });
    renderCats(cats, mine.concat(exPie), mine.reduce(function (a, x) { return a + (x.amount || 0); }, 0) + exPie.reduce(function (a, x) { return a + x.amount; }, 0));
  }

  /* Statistik über mehrere Budget-Zeiträume: Kategorien oder Orte je Zeitraum */
  var statDim = lsGet("pp-spendstat") === "place" ? "place" : "cat";
  function renderSpendStats(box, list, cur) {
    box.replaceChildren(); box.hidden = false;
    var periods = list.filter(function (x) { return spends.some(function (s) { return s.budget === x.id; }); });
    if (periods.indexOf(cur) < 0 && spends.some(function (s) { return s.budget === cur.id; })) periods.push(cur);
    periods.sort(function (a, c) { return String(a.start).localeCompare(String(c.start)); });
    periods = periods.slice(-6);
    if (!periods.length) { box.hidden = true; return; }
    var colOf = {}; periods.forEach(function (x, i) { colOf[x.id] = i; });
    var map = {}, keys = [];
    spends.forEach(function (s) {
      if (colOf[s.budget] === undefined) return;
      var name = statDim === "place" ? (String(s.place || "").trim() || "Ohne Ort") : (String(s.category || "").trim() || "Sonstiges");
      var k = name.toLowerCase();
      if (!map[k]) { map[k] = { name: name, cells: periods.map(function () { return 0; }), sum: 0 }; keys.push(k); }
      map[k].cells[colOf[s.budget]] += s.amount || 0; map[k].sum += s.amount || 0;
    });
    var rows = keys.map(function (k) { return map[k]; }).sort(function (a, c) { return c.sum - a.sum || a.name.localeCompare(c.name, "de"); });
    var totals = periods.map(function (x, i) { return rows.reduce(function (a, r) { return a + r.cells[i]; }, 0); });
    var seg = h("div", { class: "seg", role: "group", "aria-label": "Statistik nach" });
    [["cat", "Kategorien"], ["place", "Orte"]].forEach(function (d) {
      seg.append(h("button", { type: "button", "aria-pressed": String(statDim === d[0]), onclick: function () { statDim = d[0]; lsSet("pp-spendstat", statDim); renderSpend(); } }, d[1]));
    });
    var tbl = h("table", { class: "spstat" });
    var hr = h("tr", null, h("th", { scope: "col" }, statDim === "place" ? "Ort" : "Kategorie"));
    periods.forEach(function (x) { hr.append(h("th", { scope: "col", class: x.id === cur.id ? "now" : "", title: budgetLabel(x) }, x.name ? x.name : fmt(x.start))); });
    hr.append(h("th", { scope: "col" }, "Summe"));
    tbl.append(h("thead", null, hr));
    var tb = h("tbody");
    rows.forEach(function (r) {
      var tr = h("tr", null, h("th", { scope: "row" }, r.name));
      r.cells.forEach(function (c, i) { tr.append(h("td", { class: periods[i].id === cur.id ? "now" : "" }, c ? eur(c) : "–")); });
      tr.append(h("td", { class: "sumc" }, eur(r.sum)));
      tb.append(tr);
    });
    var tot = h("tr", { class: "tot" }, h("th", { scope: "row" }, "Gesamt"));
    totals.forEach(function (c, i) { tot.append(h("td", { class: periods[i].id === cur.id ? "now" : "" }, eur(c))); });
    tot.append(h("td", { class: "sumc" }, eur(totals.reduce(function (a, c) { return a + c; }, 0))));
    tb.append(tot); tbl.append(tb);
    var det = h("details", { class: "group fold" }, h("summary", null, h("h2", null, "Statistik"), h("span", { class: "chev", "aria-hidden": "true" })),
      h("p", { class: "meta" }, "Ausgaben je Budget-Zeitraum (letzte " + periods.length + ")."), seg, h("div", { class: "spscroll" }, tbl));
    det.open = lsGet("pp-fold-spendstat") !== "0";
    det.addEventListener("toggle", function () { lsSet("pp-fold-spendstat", det.open ? "1" : "0"); });
    box.append(det);
  }

  function syncControls() {
    Array.prototype.forEach.call($("view").children, function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-v") === view)); });
    Array.prototype.forEach.call($("period").children, function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-v") === period)); });
    Array.prototype.forEach.call($("me").children, function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-v") === me)); });
    Array.prototype.forEach.call($("filter").children, function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-v") === filter)); });
    $("planview").hidden = view !== "plan";
    $("statsview").hidden = view !== "stats";
    $("putzview").hidden = section !== "putz";
    $("shopview").hidden = section !== "shop";
    $("cookview").hidden = section !== "cook";
    $("mealview").hidden = section !== "meal";
    $("spendview").hidden = section !== "spend";
    $("calview").hidden = section !== "cal";
    $("busview").hidden = section !== "bus";
    $("diaryview").hidden = section !== "diary";
    document.body.classList.toggle("sec-diary", section === "diary");   // eigene Farbwelt (Beere) für das Tagebuch
    $("homeview").hidden = section !== "home";
    $("setview").hidden = section !== "set";
    [["home", "tabhome"], ["putz", "tabputz"], ["shop", "tabshop"], ["meal", "tabmeal"], ["cal", "tabcal"], ["spend", "tabspend"], ["bus", "tabbus"], ["diary", "tabdiary"], ["set", "tabset"]].forEach(function (p) {
      var b = $(p[1]);
      if (section === p[0] || (p[0] === "meal" && section === "cook")) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
    var inMore = ["shop", "spend", "bus", "diary", "set"].indexOf(section) >= 0;
    if (inMore) $("tabmore").setAttribute("aria-current", "page"); else $("tabmore").removeAttribute("aria-current");
    var curTab = $(section === "cook" ? "tabmeal" : "tab" + section);
    if (curTab && $("h1name")) $("h1name").textContent = curTab.getAttribute("data-title") || curTab.textContent;
    setMenu(false);
    if (section === "home") { try { renderHome(); } catch (e) {} }
  }
  /* „Mehr“: Fenster mit den weiteren Bereichen */
  function setMenu(open) {
    var w = $("morewrap"), b = $("tabmore");
    if (!w || !b) return;
    w.hidden = !open;
    document.body.classList.toggle("more-open", !!open);
    b.setAttribute("aria-expanded", String(!!open));
    if (open) { var f = w.querySelector("[aria-current=page]") || w.querySelector(".cell"); if (f) f.focus(); }
  }
  $("tabmore").addEventListener("click", function () { setMenu($("morewrap").hidden); });
  $("morescrim").addEventListener("click", function () { setMenu(false); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("morewrap").hidden) { setMenu(false); $("tabmore").focus(); } });
  $("tabset").addEventListener("click", function () { goSection("set"); });
  $("appver").textContent = String(CHANGELOG[0].v);
  $("shownews").addEventListener("click", function () { showChangelog(true); });
  renderChangelogFull();

  /* Start */
  ROOMS.forEach(function (r) { $("newroom").append(h("option", { value: r }, r)); });
  intervalOptions($("newint"), 7);
  function syncNewInt() {
    var v = $("newint").value;
    $("newcustom").hidden = v !== "custom";
    $("newn").disabled = v !== "custom";   // ausgeblendete Felder dürfen das Absenden nicht blockieren
    $("newstartlbl").hidden = v === "demand";
  }
  $("newint").addEventListener("change", syncNewInt);
  syncNewInt();

  $("tabhome").addEventListener("click", function () { goSection("home"); });
  $("tabputz").addEventListener("click", function () { goSection("putz"); });
  $("tabshop").addEventListener("click", function () { goSection("shop"); });
  $("tabbus").addEventListener("click", function () { goSection("bus"); });
  $("tabdiary").addEventListener("click", function () { goSection("diary"); });
  $("tabcal").addEventListener("click", function () { goSection("cal"); });
  $("calprev").addEventListener("click", function () { calStep(-1); });
  $("calnext").addEventListener("click", function () { calStep(1); });
  $("caltoday").addEventListener("click", function () { calAnchor = calSel = dn(todayStr()); renderCal(); });
  $("calmode").addEventListener("click", function (e) {
    var v = e.target.getAttribute && e.target.getAttribute("data-v");
    if (v !== "month" && v !== "week" && v !== "list") return;
    calMode = v; lsSet("pp-calmode", v);
    if (v === "week") calAnchor = calSel; else calAnchor = calSel;
    renderCal();
  });
  $("icspick").addEventListener("click", function () { $("icsfile").click(); });
  $("icsfile").addEventListener("change", function (e) { readIcsFile(e.target.files && e.target.files[0]); e.target.value = ""; });
  $("icsexport").addEventListener("click", exportIcs);
  $("icsclear").addEventListener("click", clearImported);
  $("evall").addEventListener("change", syncEvAll);
  $("evrep").addEventListener("change", syncEvRep);
  $("evskip").addEventListener("click", function () {
    if (!evDraft || !evDraft.id || !evDraft.occ || !db) return;
    var cur = events.filter(function (x) { return x.id === evDraft.id; })[0];
    if (!cur) return;
    var skip = (Array.isArray(cur.repSkip) ? cur.repSkip : []).concat([evDraft.occ]).slice(-200);
    db.doc("events/" + evDraft.id).update({ repSkip: skip }).then(function () { closeEv(); toast("Dieser eine Termin entfällt, die Serie läuft weiter."); }).catch(writeFail);
  });
  $("evcancel").addEventListener("click", closeEv);
  $("evdel").addEventListener("click", function () {
    if (!evDraft || !evDraft.id || !db) return;
    if (!confirmEvDel) { confirmEvDel = true; $("evdel").textContent = evDraft.rep ? "Ja, alle löschen" : "Ja, Termin löschen"; $("evdel").className = "linkbtn danger"; return; }
    var id = evDraft.id;
    db.doc("events/" + id).delete().then(function () { closeEv(); toast("Termin gelöscht."); }).catch(writeFail);
  });
  $("evform").addEventListener("submit", function (e) {
    e.preventDefault();
    if (!db) { toast("Keine Verbindung zum Speicher. Bitte lade die Seite neu und melde dich an."); return; }
    var title = $("evtitle").value.trim();
    if (!title) { toast("Gib dem Termin einen Namen."); $("evtitle").focus(); return; }
    var date = $("evdate").value, endDate = $("evend").value, all = $("evall").checked;
    if (!date) { toast("Wähle ein Datum."); return; }
    if (endDate && endDate < date) { toast("Das Enddatum liegt vor dem Startdatum."); return; }
    var st = all ? "" : $("evstart").value, en = all ? "" : $("evfinish").value;
    if (!all && !st) { toast("Gib eine Startzeit ein oder wähle „ganztägig“."); return; }
    if (!all && en && (!endDate || endDate === date) && en < st) { toast("Die Endzeit liegt vor der Startzeit."); return; }
    var rv = $("evrep").value, rUnit = "", rEvery = 0, rUntil = "";
    if (rv) {
      if (rv === "custom") {
        rEvery = Math.round(Number($("evevery").value)); rUnit = $("evunit").value;
        if (!(rEvery >= 1 && rEvery <= 999)) { toast("Bitte bei „Eigener Abstand“ eine Zahl von 1 bis 999 eingeben."); $("evevery").focus(); return; }
      } else { rUnit = rv.charAt(0); rEvery = 1; }
      if (["d", "w", "m", "j"].indexOf(rUnit) < 0) { rUnit = ""; rEvery = 0; }
      rUntil = $("evuntil").value || "";
      if (rUntil && rUntil < date) { toast("„Wiederholen bis“ liegt vor dem Startdatum."); return; }
    }
    var doc = { repUnit: rUnit, repEvery: rEvery, repUntil: rUntil, title: title, who: $("evwho").value, date: date, endDate: endDate && endDate !== date ? endDate : "", allDay: all, start: st, end: en, place: $("evplace").value.trim(), note: $("evnote").value.trim() };
    var p;
    if (evDraft && evDraft.id) p = db.doc("events/" + evDraft.id).update(doc);
    else { doc.by = me || ""; doc.at = Date.now(); p = db.collection("events").add(doc); }
    p.then(function () { calSel = dn(date); calAnchor = calSel; closeEv(); toast("„" + title + "“ ist im Kalender."); }).catch(writeFail);
  });
  $("tabspend").addEventListener("click", function () { goSection("spend"); });
  function stepBudget(dir) {   // dir -1 = vorheriges (älteres), +1 = nächstes (neueres)
    var list = sortedBudgets(), b = resolveBudget(); if (!b) return;
    var t = list[list.indexOf(b) - dir]; if (!t) return;
    curBudget = t.id; lsSet("pp-budget", curBudget); budgetForm = null; formBudget = null; renderSpend();
  }
  $("budprev").addEventListener("click", function () { stepBudget(-1); });
  $("budnext").addEventListener("click", function () { stepBudget(1); });
  $("budgetnew").addEventListener("click", function () { openBudgetForm("new", null); renderSpend(); $("bname").focus(); });
  $("budgetedit").addEventListener("click", function () { var b = resolveBudget(); if (!b) return; openBudgetForm("edit", b); renderSpend(); $("bname").focus(); });
  $("budgetcancel").addEventListener("click", function () { budgetForm = null; confirmBudgetDel = false; renderSpend(); });
  $("budgetdel").addEventListener("click", function () {
    var b = resolveBudget(); if (!b || !db) return;
    if (!confirmBudgetDel) { confirmBudgetDel = true; renderSpend(); return; }
    confirmBudgetDel = false;
    var chain = Promise.resolve();
    if (b.repeat === true) chain = chain.then(function () { return stopBudgetSeries(b); });
    chain.then(function () { return db.doc("budgets/" + b.id).delete(); }).then(function () {
      curBudget = null; budgetForm = null; formBudget = null; toast("Budget gelöscht."); renderSpend();
    }).catch(writeFail);
  });
  $("budgetform").addEventListener("submit", function (e) {
    e.preventDefault();
    if (!db) { toast("Keine Verbindung zum Speicher. Bitte lade die Seite neu und melde dich an."); return; }
    var start = $("bstart").value, end = $("bend").value, cents = parseEuro($("bamount").value);
    if (!start || !end) { toast("Wähle ein Start- und ein Enddatum."); return; }
    if (end < start) { toast("Das Enddatum liegt vor dem Startdatum."); return; }
    if (!cents) { toast("Gib das Budget als Betrag ein, z. B. 400."); return; }
    var doc = { name: $("bname").value.trim(), start: start, end: end, amount: cents, repeat: $("brepeat").checked };
    var p;
    if (budgetForm === "edit") { var b = resolveBudget(); p = db.doc("budgets/" + b.id).update(doc).then(function () { return b.id; }); }
    else { var bref = db.collection("budgets").doc(); doc.at = Date.now(); doc.series = bref.id; p = bref.set(doc).then(function () { return bref.id; }); }
    p.then(function (id) {
      curBudget = id; lsSet("pp-budget", id); budgetForm = null; formBudget = null; renderSpend(); toast("Budget gespeichert.");
    }).catch(writeFail);
  });
  function syncRepeat() {
    var on = $("srepeat").value === "custom";
    $("scustom").hidden = !on; $("severy").disabled = !on;
  }
  $("srepeat").addEventListener("change", syncRepeat);
  syncRepeat();
  $("spendopen").addEventListener("click", openSheet);
  $("spendclose").addEventListener("click", closeSheet);
  var sheetKind = "out", sheetImg = null;
  function syncKind() {
    var on = sheetKind === "in";
    Array.prototype.forEach.call($("skind").querySelectorAll("button"), function (bt) { bt.setAttribute("aria-pressed", String(bt.getAttribute("data-v") === sheetKind)); });
    $("sbtn").textContent = sheetEdit ? "Speichern" : on ? "Einnahme hinzufügen" : "Ausgabe hinzufügen";
    $("scat").placeholder = on ? "z. B. Gehalt" : "z. B. Lebensmittel";
  }
  function syncImg() { var has = sheetImg || sheetImgKeep; $("simgname").textContent = has ? "📎 Bild angehängt" : ""; $("simgdel").hidden = !has; }
  var sheetEdit = null, sheetImgKeep = "";
  function repVis(on) { $("srepeat").parentNode.hidden = !on; if (!on) $("scustom").hidden = true; }
  function openSheetEdit(e) {
    var x = e.sp, ex = e.ex;
    sheetEdit = x ? { sp: x } : { ex: ex };
    sheetKind = x ? (isIn(x) ? "in" : "out") : (ex.amt > 0 ? "in" : "out"); sheetImg = null; sheetImgKeep = x && x.img ? x.img : "";
    $("samount").value = toInput(x ? x.amount || 0 : Math.abs(ex.amt || 0));
    $("scat").value = x ? x.category || "" : ex.cat || "";
    $("splace").value = x ? x.place || "" : "";
    $("swhat").value = x ? x.what || "" : ex.note || "";
    $("sdate").value = (x ? x.date : ex.date) || todayStr();
    syncKind(); syncImg(); syncSdateHint(); repVis(false);
    $("sbtn").textContent = "Speichern"; $("sheettitle").hidden = false;
    spendOpen = true; renderSpend();
  }
  function openSheet() {
    sheetEdit = null; sheetImgKeep = ""; repVis(true); $("sheettitle").hidden = true;
    sheetKind = "out"; sheetImg = null; syncKind(); syncImg();
    ["samount", "scat", "splace", "swhat"].forEach(function (id) { $(id).value = ""; });
    $("sdate").value = todayStr(); $("srepeat").value = ""; syncRepeat(); syncSdateHint();
    spendOpen = true; renderSpend();
    try { $("samount").focus(); } catch (x) {}
  }
  function closeSheet() { spendOpen = false; sheetEdit = null; renderSpend(); }
  $("skind").addEventListener("click", function (e) { var v = e.target.getAttribute && e.target.getAttribute("data-v"); if (v === "in" || v === "out") { sheetKind = v; syncKind(); } });
  $("sheetbg").addEventListener("click", closeSheet);
  ["simgcam", "simgfile"].forEach(function (id) {
    $(id).addEventListener("change", function () {
      var f = $(id).files && $(id).files[0]; $(id).value = ""; if (!f) return;
      advResize(f).then(function (blob) { sheetImg = blob; syncImg(); }).catch(function (er) { toast(er && er.message ? er.message : "Das Bild konnte nicht gelesen werden."); });
    });
  });
  $("simgdel").addEventListener("click", function () { sheetImg = null; sheetImgKeep = ""; syncImg(); });
  $("spendform").addEventListener("submit", function (e) {
    e.preventDefault();
    if (!db) { toast("Keine Verbindung zum Speicher. Bitte lade die Seite neu und melde dich an."); return; }
    var cents = parseEuro($("samount").value);
    if (!cents) { toast("Gib einen Betrag ein, z. B. 12,50."); $("samount").focus(); return; }
    var date = $("sdate").value || todayStr(), isInc = sheetKind === "in";
    if (sheetEdit) {
      var ed = sheetEdit, cat = $("scat").value.trim() || (isInc ? "Einnahme" : "Sonstiges"), pic2 = sheetImg;
      var fin = function () { sheetEdit = null; sheetImg = null; spendOpen = false; toast("Buchung gespeichert."); renderSpend(); };
      if (ed.ex) {
        var exs = moneyArr("extras", 100).map(function (x) { return x.id !== ed.ex.id ? x : Object.assign({}, x, { date: date, amt: isInc ? cents : -cents, note: ($("splace").value.trim() + " " + $("swhat").value.trim()).trim().slice(0, 40), cat: cat.slice(0, 30) }); });
        moneySave({ extras: exs }).then(fin).catch(writeFail); return;
      }
      var patch = { amount: cents, category: cat, place: $("splace").value.trim(), what: $("swhat").value.trim(), date: date, kind: isInc ? "in" : "" };
      var upl = Promise.resolve(true);
      if (pic2 && db.imgPut) { var pth = "buchung/" + ed.sp.id + ".jpg"; upl = db.imgPut(pth, pic2).then(function () { patch.img = pth; return true; }, function () { toast("Das Bild ließ sich nicht speichern."); return false; }); }
      else if (!sheetImgKeep && ed.sp.img) patch.img = "";
      upl.then(function () { return db.doc("spend/" + ed.sp.id).update(patch); }).then(fin).catch(writeFail);
      return;
    }
    var doc = { amount: cents, category: $("scat").value.trim() || (isInc ? "Einnahme" : "Sonstiges"), place: $("splace").value.trim(), what: $("swhat").value.trim(), date: date, by: me || "", at: Date.now() };
    if (isInc) doc.kind = "in";
    var rep = $("srepeat").value;
    var sref = db.collection("spend").doc();
    if (REPEAT_LABEL[rep]) { doc.repeat = rep; doc.series = sref.id; doc.origin = date; }
    else if (rep === "custom") {
      var ev = Math.round(Number($("severy").value));
      if (!(ev >= 1 && ev <= 999)) { toast("Bitte bei „Eigener Abstand“ eine Zahl von 1 bis 999 eingeben."); $("severy").focus(); return; }
      var un = $("sunit").value;
      if (!UNIT_NAMES[un]) un = "w";
      doc.repeat = "custom"; doc.every = ev; doc.unit = un; doc.series = sref.id; doc.origin = date;
    }
    var pic = sheetImg, up = Promise.resolve(true);
    if (pic && db.imgPut) { var path = "buchung/" + sref.id + ".jpg"; up = db.imgPut(path, pic).then(function () { doc.img = path; return true; }, function () { return false; }); }
    up.then(function (okImg) {
      return sref.set(doc).then(function () {
        toast(eur(cents) + (isInc ? " Einnahme" : " Ausgabe") + (date > todayStr() ? " für den " + fmt(date) + " unter „Geplant“ gemerkt." : " eingetragen.") + (doc.repeat ? " Wiederholt sich " + repeatText(doc) + "." : "") + (pic && !okImg ? " Das Bild ließ sich nicht speichern." : ""));
        sheetImg = null; spendOpen = false; renderSpend();
      });
    }).catch(writeFail);
  });
  $("sdate").addEventListener("input", syncSdateHint);
  $("sdate").addEventListener("change", syncSdateHint);
  ["mealseg", "cookmealseg"].forEach(function (id) {
    $(id).addEventListener("click", function (e) {
      var v = e.target.getAttribute && e.target.getAttribute("data-go");
      if (v === "meal") { pickDay = null; goSection("meal"); } else if (v === "cook") goSection("cook");
    });
  });
  $("tabmeal").addEventListener("click", function () { pickDay = null; goSection("meal"); });
  $("pickplan").addEventListener("click", function () { histPush("meal"); section = "meal"; lsSet("pp-section", "meal"); pickDay = null; syncControls(); renderMeal(); });
  $("weekprev").addEventListener("click", function () { weekOffset--; pickDay = null; renderMeal(); });
  $("weeknext").addEventListener("click", function () { weekOffset++; pickDay = null; renderMeal(); });
  $("weektoday").addEventListener("click", function () { weekOffset = 0; pickDay = null; renderMeal(); });
  function startMealPantry(ids, slots) {
    if (!ids.length) return;
    picked = {};
    ids.forEach(function (id) { picked[id] = true; });
    pantryCtx = { slots: slots };
    histPush("cook"); section = "cook"; lsSet("pp-section", "cook");
    syncControls();
    openPantry();
  }
  $("mealshop").addEventListener("click", function () { startMealPantry(mealIds, mealCtx.slots); });
  $("mealshopagain").addEventListener("click", function () { startMealPantry(mealCtx.allIds, mealCtx.all); });
  $("cookseg").addEventListener("click", function (e) {
    var v = e.target.getAttribute && e.target.getAttribute("data-v");
    if (!v) return;
    cookTab = v; renderCook();
  });
  $("cooksearch").addEventListener("input", function (e) { cookQ = e.target.value; renderCook(); });
  $("cooksearchclear").addEventListener("click", function () { cookQ = ""; $("cooksearch").value = ""; renderCook(); $("cooksearch").focus(); });
  $("newrecipe").addEventListener("click", function () { openEditor(null); });
  $("scanrecipe").addEventListener("click", function () { openEditor(null); draft.scanOpen = true; renderEditor(); });
  $("pickclear").addEventListener("click", function () { picked = {}; renderCook(); });
  $("pickgo").addEventListener("click", function () {
    if (!Object.keys(picked).length) return;
    openPantry();
  });
  $("quickform").addEventListener("submit", function (e) {
    e.preventDefault();
    var v = $("quickname").value;
    if (!v.trim()) return;
    addItems(v);
    $("quickname").value = "";
    updateQuick();
  });
  $("quickname").addEventListener("input", updateQuick);
  $("storeform").addEventListener("submit", function (e) { e.preventDefault(); addStore($("newstore").value); });
  $("storecancel").addEventListener("click", function () { addingStore = false; $("newstore").value = ""; renderShop(); });
  $("view").addEventListener("click", function (e) {
    var v = e.target.getAttribute && e.target.getAttribute("data-v");
    if (!v) return;
    view = v; syncControls();
  });
  $("period").addEventListener("click", function (e) {
    var v = e.target.getAttribute && e.target.getAttribute("data-v");
    if (!v) return;
    period = v; syncControls(); renderStats();
  });
  $("me").addEventListener("click", function (e) {
    var v = e.target.getAttribute && e.target.getAttribute("data-v");
    if (!v) return;
    me = v; lsSet("pp-me", v); offerFor = null; syncControls(); render(); checkMail();
  });
  $("filter").addEventListener("click", function (e) {
    var v = e.target.getAttribute && e.target.getAttribute("data-v");
    if (!v) return;
    filter = v; lsSet("pp-filter", v); syncControls(); render();
  });

  $("addform").addEventListener("submit", function (e) {
    e.preventDefault();
    var name = $("newname").value.trim();
    if (!name) return;
    if (!db) { toast("Keine Verbindung zum Speicher. Bitte lade die Seite neu und melde dich an."); return; }
    var who = $("newwho").value;
    var days = readInterval($("newint"), $("newn"), $("newunit"));
    if (days === null) { toast("Bitte bei „Eigener Abstand“ eine Zahl von 1 bis 999 eingeben."); return; }
    var pv = readPoints($("newpoints"));
    if (pv === null) { toast("Punkte: bitte eine ganze Zahl von 1 bis 10 eingeben."); return; }
    var doc = {
      name: name,
      room: $("newroom").value,
      intervalDays: days,
      points: pv,
      follow: Object.keys(newFollow).filter(function (k) { return newFollow[k]; }),
      assignee: who,
      turn: who === "abwechselnd" ? "F" : "",
      lastDone: days > 0 && $("newstart").value === "later" ? todayStr() : "",
      lastBy: "",
      countF: 0,
      countC: 0,
      createdAt: todayStr()
    };
    db.collection("tasks").add(doc).then(function () {
      $("newname").value = ""; $("newpoints").value = "1"; newFollow = {}; renderNewFollow();
      toast("„" + name + "“ ist im Plan" + (days === 0 ? " (nach Bedarf)." : "."));
    }).catch(writeFail);
  });

  document.addEventListener("visibilitychange", function () { if (!document.hidden) render(); });

  /* Farben für F und C (nur auf diesem Gerät gespeichert) */
  var PALETTE = [
    { k: "blau", n: "Blau", l: ["#2f4bc0", "#e3e8fb"], d: ["#8da2ff", "#1e2850"] },
    { k: "pink", n: "Pink", l: ["#a82a77", "#f9e2f0"], d: ["#f08fcb", "#3c1d33"] },
    { k: "rot", n: "Rot", l: ["#c0392b", "#fbe4e1"], d: ["#ff8a7a", "#4a1f1b"] },
    { k: "orange", n: "Orange", l: ["#b85c00", "#fdebd6"], d: ["#ffb066", "#47290c"] },
    { k: "gelb", n: "Gelb", l: ["#8a6d00", "#fbf0c4"], d: ["#f2d04d", "#40360c"] },
    { k: "gruen", n: "Grün", l: ["#2e7d32", "#e0f2e1"], d: ["#7fd68a", "#17381b"] },
    { k: "tuerkis", n: "Türkis", l: ["#00796b", "#d9f1ee"], d: ["#5fd8c8", "#0f3a35"] },
    { k: "hellblau", n: "Hellblau", l: ["#0277bd", "#dcedf9"], d: ["#66c2ff", "#10344d"] },
    { k: "violett", n: "Violett", l: ["#6a3fb5", "#ece4f8"], d: ["#b99cf2", "#2e1f4d"] },
    { k: "braun", n: "Braun", l: ["#7b5545", "#f1e6e1"], d: ["#cfa593", "#3a2a22"] },
    { k: "grau", n: "Grau", l: ["#546e7a", "#e4eaed"], d: ["#a9bcc6", "#27323a"] }
  ];
  function palOf(k) { return PALETTE.filter(function (x) { return x.k === k; })[0] || null; }
  function isDark() {
    var t = document.documentElement.getAttribute("data-theme");
    if (t === "dark") return true;
    if (t === "light") return false;
    return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  }
  function applyColors() {
    var root = document.documentElement.style, dark = isDark();
    [["F", "f"], ["C", "c"]].forEach(function (w) {
      var pal = palOf(lsGet("pp-col" + w[0]));
      if (!pal) { root.removeProperty("--" + w[1]); root.removeProperty("--" + w[1] + "-soft"); return; }
      var v = dark ? pal.d : pal.l;
      root.setProperty("--" + w[1], v[0]); root.setProperty("--" + w[1] + "-soft", v[1]);
    });
  }
  function renderColors() {
    var box = $("colorbox");
    if (!box) return;
    box.replaceChildren();
    var dark = isDark();
    var defs = { F: "blau", C: "pink" };
    var chosen = { F: lsGet("pp-colF") || defs.F, C: lsGet("pp-colC") || defs.C };
    ["F", "C"].forEach(function (w) {
      var other = w === "F" ? "C" : "F";
      var row = h("div", { class: "swatches", role: "group", "aria-label": "Farbe für " + w });
      row.append(h("span", { class: "swl chip " + w }, w));
      PALETTE.forEach(function (pal) {
        var taken = chosen[other] === pal.k;
        var on = chosen[w] === pal.k;
        row.append(h("button", { class: "cswatch", type: "button", disabled: taken, "aria-pressed": String(on),
          "aria-label": pal.n + (taken ? " (schon von " + other + " gewählt)" : ""), title: pal.n + (taken ? " (von " + other + " gewählt)" : ""),
          style: "background:" + (dark ? pal.d[0] : pal.l[0]),
          onclick: function () { lsSet("pp-col" + w, pal.k); applyColors(); renderColors(); } }));
      });
      box.append(row);
    });
    box.append(h("div", { class: "row" },
      h("button", { class: "linkbtn", type: "button", onclick: function () { lsSet("pp-colF", ""); lsSet("pp-colC", ""); applyColors(); renderColors(); } }, "Farben zurücksetzen"),
      h("span", { class: "hint" }, "Gilt nur auf diesem Gerät.")));
  }
  /* Darstellung: System (folgt dem Handy), Hell oder Dunkel */
  function themeMode() { var t = lsGet("pp-theme"); return t === "light" || t === "dark" ? t : ""; }
  function renderTheme() {
    var m = themeMode();
    Array.prototype.forEach.call($("themeseg").querySelectorAll("button"), function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-v") === m)); });
    $("themehint").textContent = m ? "" : "Folgt der Einstellung deines Handys (gerade " + (isDark() ? "dunkel" : "hell") + ").";
  }
  $("themeseg").addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("button"); if (!b) return;
    var v = b.getAttribute("data-v");
    lsSet("pp-theme", v);
    if (v) document.documentElement.setAttribute("data-theme", v); else document.documentElement.removeAttribute("data-theme");
    applyColors(); renderColors(); renderTheme();
  });
  applyColors(); renderColors(); renderTheme();
  try { if (window.matchMedia) window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () { applyColors(); renderColors(); renderTheme(); }); } catch (e) {}


  /* ---------- Jahreszeiten: Landschaft im Kopf, kleine Deko an den Rahmen ---------- */
  var SEA_NS = "http://www.w3.org/2000/svg";
  function seasonNow() {
    var f = lsGet("pp-seasonforce"); if (f === "spring" || f === "summer" || f === "autumn" || f === "winter") return f;
    var m = new Date().getMonth();
    return m >= 2 && m <= 4 ? "spring" : m <= 7 && m >= 5 ? "summer" : m >= 8 && m <= 10 ? "autumn" : "winter";
  }
  function seasonOn() { return lsGet("pp-season") !== "off"; }
  /* Unterkante der vorderen Welle (gleiche Kurve wie das Wellenband im CSS), in Einheiten 0..320 / 0..200 */
  function waveY(x) {
    function bz(p0, p1, p2, p3, t) { var u = 1 - t; return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3; }
    var seg = x >= 160 ? [[320, 110], [260, 150], [220, 90], [160, 120]] : [[160, 120], [100, 150], [60, 150], [0, 120]];
    var best = 120, bd = 1e9;
    for (var i = 0; i <= 40; i++) {
      var t = i / 40, px = bz(seg[0][0], seg[1][0], seg[2][0], seg[3][0], t), d = Math.abs(px - x);
      if (d < bd) { bd = d; best = bz(seg[0][1], seg[1][1], seg[2][1], seg[3][1], t); }
    }
    return best;
  }
  function sEl(name, attrs, kids) {
    var e = document.createElementNS(SEA_NS, name);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { e.appendChild(c); });
    return e;
  }
  function seasonArt() {
    var host = document.getElementById("seasonart");
    var on = seasonOn(), sea = seasonNow();
    SEASON_NAMES.forEach(function (n) { document.body.classList.toggle("season-" + n, on && n === sea); });
    if (!host) { host = document.createElement("div"); host.id = "seasonart"; host.setAttribute("aria-hidden", "true"); document.body.appendChild(host); }
    host.replaceChildren();
    if (!on) return;
    var W = Math.max(280, host.clientWidth || window.innerWidth), H = 156;
    var svg = sEl("svg", { viewBox: "0 0 " + W + " " + H, width: String(W), height: String(H) });
    function edge(f) { return waveY(f * 320) * H / 200; }
    function tree(f, c, sc, stem) { var x = f * W, y = edge(f) + 2; return sEl("g", { transform: "translate(" + x.toFixed(1) + " " + y.toFixed(1) + ") scale(" + sc + ")" }, [sEl("rect", { x: "-1", y: "-5", width: "2", height: "6", fill: stem || "#5a3d27" }), sEl("circle", { cx: "0", cy: "-11", r: "6.5", fill: c })]); }
    function pine(f, c, sc) { var x = f * W, y = edge(f) + 2; return sEl("g", { transform: "translate(" + x.toFixed(1) + " " + y.toFixed(1) + ") scale(" + sc + ")" }, [sEl("path", { d: "M0 -22 L7 -8 H-7Z M0 -15 L9 -1 H-9Z", fill: c }), sEl("path", { d: "M0 -22 L3 -16 H-3Z M0 -15 L4.5 -9 H-4.5Z", fill: "#fff" })]); }
    function flower(f, c, sc) { var x = f * W, y = edge(f) + 2; return sEl("g", { transform: "translate(" + x.toFixed(1) + " " + y.toFixed(1) + ") scale(" + sc + ")" }, [sEl("rect", { x: "-.5", y: "-8", width: "1", height: "8", fill: "#4f9a45" }), sEl("circle", { cy: "-9", r: "3", fill: c }), sEl("circle", { cy: "-9", r: "1.1", fill: "#ffd54f" })]); }
    function leaf(x, y, c, r) { return sEl("path", { d: "M0 0 q4 4 0 9 q-4 -5 0 -9z", fill: c, opacity: ".9", transform: "translate(" + x.toFixed(1) + " " + y.toFixed(1) + ") rotate(" + r + ")" }); }
    function dot(x, y, r, c, o) { return sEl("circle", { cx: x.toFixed(1), cy: y.toFixed(1), r: String(r), fill: c, opacity: String(o || 1) }); }
    var k = [];
    if (sea === "spring") {
      k.push(dot(.64 * W, 30, 11, "#fff6c9", .9), sEl("ellipse", { cx: (.3 * W).toFixed(0), cy: "30", rx: "20", ry: "5", fill: "#fff", opacity: ".25" }));
      [[.05, "#f7b6d2"], [.5, "#f4a3c6"], [.7, "#f7b6d2"]].forEach(function (a, i) { k.push(tree(a[0], a[1], i === 1 ? 1 : 1.3)); });
      [[.12, "#fff"], [.18, "#ffd0e4"], [.58, "#fff"], [.64, "#ffd0e4"], [.77, "#fff"]].forEach(function (a) { k.push(flower(a[0], a[1], .9)); });
    } else if (sea === "summer") {
      k.push(dot(.64 * W, 32, 22, "#ffd54f", .22), dot(.64 * W, 32, 13, "#ffd54f", 1));
      [[.05, "#2e9a4e"], [.5, "#3aa85a"], [.7, "#2e9a4e"]].forEach(function (a, i) { k.push(tree(a[0], a[1], i === 1 ? 1 : 1.35)); });
      [[.13, 1.1], [.19, .9], [.58, 1.1], [.63, .9], [.77, 1]].forEach(function (a) { k.push(flower(a[0], "#ffca28", a[1])); });
    } else if (sea === "autumn") {
      k.push(dot(.64 * W, 32, 11, "#ffe7b0", .85));
      [[.05, "#d9631e"], [.5, "#e8a02c"], [.7, "#c2441b"]].forEach(function (a, i) { k.push(tree(a[0], a[1], i === 1 ? 1 : 1.4)); });
      [[.25, 22, 20], [.42, 52, -30], [.58, 40, 10], [.74, 62, 40], [.15, 58, -10]].forEach(function (a, i) { k.push(leaf(a[0] * W, a[1], i % 2 ? "#c2441b" : "#e8a02c", a[2])); });
    } else {
      k.push(dot(.64 * W, 32, 10, "#f4f1e0", 1));
      [[.1, 28], [.3, 14], [.45, 40], [.56, 20], [.8, 18], [.22, 54], [.72, 56]].forEach(function (a) { k.push(dot(a[0] * W, a[1], 1.2, "#fff", .9)); });
      var d = "M0 " + edge(0).toFixed(1);
      for (var i = 1; i <= 40; i++) d += " L" + (i / 40 * W).toFixed(1) + " " + edge(i / 40).toFixed(1);
      k.push(sEl("path", { d: d, fill: "none", stroke: "#fff", "stroke-width": "3", "stroke-linecap": "round", opacity: ".9" }));
      [[.05, "#2f6b57", 1], [.5, "#3a7d66", .8], [.7, "#2f6b57", 1.1]].forEach(function (a) { k.push(pine(a[0], a[1], a[2] * 1.3)); });
    }
    k.forEach(function (e) { svg.appendChild(e); });
    host.appendChild(svg);
  }
  var SEASON_NAMES = ["spring", "summer", "autumn", "winter"];
  function renderSeasonSet() {
    var on = seasonOn();
    Array.prototype.forEach.call($("seasonseg").querySelectorAll("button"), function (b) { b.setAttribute("aria-pressed", String((b.getAttribute("data-v") === "on") === on)); });
  }
  $("seasonseg").addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("button"); if (!b) return;
    lsSet("pp-season", b.getAttribute("data-v") === "on" ? "" : "off");
    seasonArt(); renderSeasonSet();
  });
  seasonArt(); renderSeasonSet();
  var seaT = 0;
  window.addEventListener("resize", function () { clearTimeout(seaT); seaT = setTimeout(seasonArt, 200); });

  /* ---------- Bus-Rennen ---------- */
  var BZ_GOAL = 10, BZ_REPAIR = 10, BZ_DELTA = { bus: 1, flower: 2, wrong: -10 };
  var BZ_NAMES = { bus: "Bus gesehen", flower: "KölleBus", wrong: "Falsch gesehen (Platten)" };
  var BZ_COLORS = { bus: "#f2c300", flower: "#2e9e4f" };
  var busAll = null;                 // null = lädt noch; Einträge: t "ev" (Sichtung) oder "guest" (Gast für einen Tag)
  var busTab = lsGet("pp-bustab"); if (busTab !== "stats") busTab = "race";
  var busPeriod = lsGet("pp-busperiod"); if (busPeriod !== "7" && busPeriod !== "all") busPeriod = "30";
  var busLanes = {}, busShown = {}, busDay = "";

  function busSvg(fill, w, flower) {
    var win = '<rect x="4" y="5" width="7" height="6" rx="1" fill="#d6ecf8"/><rect x="13" y="5" width="7" height="6" rx="1" fill="#d6ecf8"/><rect x="22" y="5" width="7" height="6" rx="1" fill="#d6ecf8"/><path d="M31 5h5.2c1 0 1.8.8 1.8 1.8V11H31z" fill="#d6ecf8"/>';
    var fl = flower ? '<g transform="translate(13 14.5)"><circle cx="0" cy="-2" r="1.6" fill="#fff"/><circle cx="1.9" cy="-.6" r="1.6" fill="#fff"/><circle cx="1.2" cy="1.7" r="1.6" fill="#fff"/><circle cx="-1.2" cy="1.7" r="1.6" fill="#fff"/><circle cx="-1.9" cy="-.6" r="1.6" fill="#fff"/><circle cx="0" cy="0" r="1.1" fill="#f2c300"/></g>' : '';
    return '<svg viewBox="0 0 40 25" width="' + w + '" height="' + Math.round(w * 25 / 40) + '" aria-hidden="true" focusable="false"><rect x="1" y="2" width="38" height="17" rx="4" fill="' + fill + '"/><rect x="1" y="15" width="38" height="2" fill="rgba(0,0,0,.18)"/>' + win + fl +
      '<circle cx="10" cy="20" r="3.6" fill="#222"/><circle cx="10" cy="20" r="1.3" fill="#999"/><circle cx="30" cy="20" r="3.6" fill="#222"/><circle cx="30" cy="20" r="1.3" fill="#999"/></svg>';
  }
  function busIcon(kind) { var el = h("span", { class: "bzicon", "aria-hidden": "true" }); el.innerHTML = busSvg(BZ_COLORS[kind], 30, kind === "flower"); return el; }

  function bzEvents() { return (busAll || []).filter(function (d) { return d.t === "ev" && BZ_DELTA[d.kind] !== undefined && typeof d.date === "string"; }); }
  function bzGuests() { return (busAll || []).filter(function (d) { return d.t === "guest" && typeof d.date === "string"; }); }
  function bzDayEvents(ds) { return bzEvents().filter(function (e) { return e.date === ds; }); }
  function bzPlayers(ds) { return ["F", "C"].concat(bzGuests().filter(function (g) { return g.date === ds; }).sort(function (a, b) { return (a.ci || 0) - (b.ci || 0) || (a.at || 0) - (b.at || 0); }).map(function (g) { return g.id; })); }
  function bzGuest(id) { return bzGuests().filter(function (g) { return g.id === id; })[0] || null; }
  function bzName(id) { var g = bzGuest(id); return g ? String(g.name || "Gast") : id; }
  function bzCls(id) { var g = bzGuest(id); return g ? "G" + ((g.ci || 0) % 4) : id; }
  function bzInit(id) { return bzName(id).charAt(0).toUpperCase(); }

  /* Platten: Ein falsch gerufener Bus steht, bis 10 richtige Punkte gesammelt sind. Erst danach zählen Punkte wieder als Felder. */
  function bzReplay(list, ids) {
    var st = {}, winner = null;
    ids.forEach(function (id) { st[id] = { pos: 0, debt: 0, best: 0, wrong: 0, out: false }; });
    list.slice().sort(function (a, b) { return (a.at || 0) - (b.at || 0) || String(a.id).localeCompare(String(b.id)); }).forEach(function (e) {
      var p = st[e.by]; if (!p || p.out) return;
      if (e.kind === "wrong" && p.debt > 0) { p.out = true; p.wrong++; }   // zweiter Fehler mit Platten: Bus explodiert
      else if (e.kind === "wrong") { p.debt += BZ_REPAIR; p.wrong++; }
      else {
        var d = BZ_DELTA[e.kind], used = Math.min(p.debt, d);
        p.debt -= used; p.pos = Math.min(BZ_GOAL, p.pos + d - used);
        if (p.pos > p.best) p.best = p.pos;
        if (!winner && p.pos >= BZ_GOAL) winner = e.by;
      }
    });
    return { st: st, winner: winner };
  }

  function busWrite(p) { return p.catch(writeFail); }
  function busAdd(id, kind) {
    if (!db || busAll === null) return;
    var ts = todayStr(), ref = db.collection("bus").doc();
    var cur0 = bzReplay(bzDayEvents(ts), bzPlayers(ts)).st[id];
    if (cur0 && cur0.out) return;
    busWrite(ref.set({ t: "ev", date: ts, by: id, kind: kind, enteredBy: me || "", at: Date.now() }));
    var l = busLanes[id];
    if (l && (kind === "flower" || kind === "wrong")) {
      l.tag.textContent = kind === "wrong" ? "💥" : "🌸";
      l.tag.classList.remove("show"); void l.tag.offsetWidth; l.tag.classList.add("show");
      if (kind === "wrong") { l.road.classList.remove("shake"); void l.road.offsetWidth; l.road.classList.add("shake"); }
    }
  }
  function busUndo() {
    var list = bzDayEvents(todayStr()).sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    if (!list.length) return;
    busWrite(db.doc("bus/" + list[0].id).delete());
  }
  function busAddGuest() {
    var inp = $("busguestname"), n = inp.value.trim(); if (!n || !db) return;
    var ts = todayStr(), cur = bzGuests().filter(function (g) { return g.date === ts; });
    if (cur.length >= 4) { inp.value = ""; inp.placeholder = "Maximal 4 Gäste pro Tag"; return; }
    var used = cur.map(function (g) { return g.ci; }), ci = 0; while (used.indexOf(ci) >= 0) ci++;
    busWrite(db.collection("bus").doc().set({ t: "guest", date: ts, name: n.slice(0, 20), ci: ci, at: Date.now() }));
    inp.value = "";
  }
  function busRemoveGuest(id) {
    busWrite(Promise.all(bzEvents().filter(function (e) { return e.by === id; }).map(function (e) { return db.doc("bus/" + e.id).delete(); }).concat([db.doc("bus/" + id).delete()])));
  }

  /* Spieltage und Serien */
  function bzWinners() {
    var days = {}, out = {};
    bzEvents().forEach(function (e) { (days[e.date] = days[e.date] || []).push(e); });
    Object.keys(days).sort().forEach(function (ds) { out[ds] = bzReplay(days[ds], bzPlayers(ds)).winner; });
    return out;
  }
  function bzStreaks(w) {
    var res = { F: { cur: 0, best: 0 }, C: { cur: 0, best: 0 } }, keys = Object.keys(w).sort();
    ["F", "C"].forEach(function (who) {
      var run = 0;
      keys.forEach(function (d) {            // nur Tage mit Sieger zählen; wirklich verloren = jemand anderes gewinnt
        if (!w[d]) return;
        if (w[d] === who) { run++; if (run > res[who].best) res[who].best = run; } else run = 0;
      });
      res[who].cur = run;
    });
    return res;
  }

  /* Rennbahnen */
  function busBuildLane(id) {
    var bus = h("div", { class: "bzbus " + bzCls(id), "aria-hidden": "true" });
    bus.innerHTML = busSvg("currentColor", 46, false);
    var tag = h("span", { class: "bztag", "aria-hidden": "true" }, "🌸");
    var cells = h("div", { class: "bzcells" }); for (var i = 0; i < BZ_GOAL; i++) cells.append(h("i"));
    var road = h("div", { class: "bzroad", role: "img" }, cells, h("div", { class: "bzfinish" }), bus, tag);
    var score = h("span", { class: "bzscore" }), nm = bzName(id);
    function add(kind) { return function () { busAdd(id, kind); }; }
    var flat = h("div", { class: "bzflat", role: "status" });
    var head = h("div", { class: "bzhead" }, h("span", { class: "bzwho " + bzCls(id) }, "Bus von " + nm), score);
    var box = h("div", { class: "bzlane" }, head, road, flat,
      h("div", { class: "bzbtns" },
        h("button", { class: "ok", type: "button", onclick: add("bus"), "aria-label": nm + ": Bus gesehen, plus 1" }, busIcon("bus"), "Bus", h("small", null, "+1 Feld")),
        h("button", { class: "ok", type: "button", onclick: add("flower"), "aria-label": nm + ": KölleBus gesehen, plus 2" }, busIcon("flower"), "KölleBus", h("small", null, "+2 Felder")),
        h("button", { class: "no", type: "button", onclick: add("wrong"), "aria-label": nm + ": Falsch gesehen, Platten, minus 10" }, "❌ Falsch", h("small", null, "Platten (−10)"))));
    if (bzGuest(id)) head.append(h("button", { class: "linkbtn bzremove", type: "button", onclick: function () { busRemoveGuest(id); } }, "Gast entfernen"));
    busLanes[id] = { box: box, bus: bus, tag: tag, road: road, score: score, flat: flat, wasOut: undefined };
    busShown[id] = 0;
    return box;
  }
  /* kleine Auspuff-Wölkchen hinter dem Bus, solange er ein Feld nach vorn fährt */
  function busPuff(l) {
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (var i = 0; i < 6; i++) (function (k) {
      setTimeout(function () {
        if (!l.road.isConnected) return;
        var rb = l.road.getBoundingClientRect(), bb = l.bus.getBoundingClientRect();
        var p = h("span", { class: "bzpuff", "aria-hidden": "true" });
        p.style.left = (bb.left - rb.left + 4) + "px";
        p.style.setProperty("--d", (8 + Math.random() * 10).toFixed(0) + "px");
        p.style.setProperty("--s", (0.8 + Math.random() * 0.7).toFixed(2));
        l.road.append(p);
        setTimeout(function () { p.remove(); }, 800);
      }, k * 100);
    })(i);
  }
  /* Reparatur: Schraubenschlüssel wackelt am Rad, Funken springen; wenn fertig, glänzt der Bus */
  function busRepair(l, done) {
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var rb = l.road.getBoundingClientRect(), bb = l.bus.getBoundingClientRect();
    var cx = bb.left - rb.left + bb.width * 0.3, cy = bb.top - rb.top + bb.height * 0.75;
    var wr = h("span", { class: "bzwrench", "aria-hidden": "true" }, "🔧");
    wr.style.left = cx + "px"; wr.style.top = cy + "px";
    l.road.append(wr); setTimeout(function () { wr.remove(); }, 1100);
    for (var i = 0; i < 5; i++) {
      var sp = h("span", { class: "bzrspark", "aria-hidden": "true" });
      sp.style.left = (cx + 4) + "px"; sp.style.top = (cy + 4) + "px";
      sp.style.setProperty("--dx", ((i - 2) * 7 + Math.random() * 4).toFixed(0) + "px");
      sp.style.setProperty("--dy", (-10 - Math.random() * 10).toFixed(0) + "px");
      sp.style.animationDelay = (i * 120) + "ms";
      l.road.append(sp); (function (n) { setTimeout(function () { n.remove(); }, 1000); })(sp);
    }
    if (done) {
      var st = h("span", { class: "bzshine", "aria-hidden": "true" }, "✨");
      st.style.left = (bb.left - rb.left + bb.width / 2) + "px"; st.style.top = (bb.top - rb.top) + "px";
      l.road.append(st); setTimeout(function () { st.remove(); }, 1200);
      l.bus.classList.add("fixed"); setTimeout(function () { l.bus.classList.remove("fixed"); }, 700);
    }
  }
  /* Explosion: Funken fliegen vom Bus weg */
  function busBoom(l) {
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var rb = l.road.getBoundingClientRect(), bb = l.bus.getBoundingClientRect();
    var cx = bb.left - rb.left + bb.width / 2, cy = bb.top - rb.top + bb.height / 2;
    var flash = h("span", { class: "bzflash", "aria-hidden": "true" }, "💥");
    flash.style.left = cx + "px"; flash.style.top = cy + "px";
    l.road.append(flash); setTimeout(function () { flash.remove(); }, 900);
    var cols = ["#ffb300", "#ff6f00", "#e53935", "#ffe082", "#9e9e9e"];
    for (var i = 0; i < 14; i++) {
      var a = Math.random() * Math.PI * 2, r = 22 + Math.random() * 30, sp = h("span", { class: "bzspark", "aria-hidden": "true" });
      sp.style.left = cx + "px"; sp.style.top = cy + "px"; sp.style.background = cols[i % cols.length];
      sp.style.setProperty("--dx", (Math.cos(a) * r).toFixed(0) + "px"); sp.style.setProperty("--dy", (Math.sin(a) * r * 0.7).toFixed(0) + "px");
      l.road.append(sp); (function (n) { setTimeout(function () { n.remove(); }, 800); })(sp);
    }
  }
  /* Feuerwerk bei Tagessieg */
  var busWinPrev;                    // undefined = noch nicht geprüft (kein Feuerwerk beim Öffnen), null = kein Sieger
  function busFireworks(who) {
    var cols = who === "F" ? ["var(--f)", "#e9b949", "#ffffff", "#ff8a65"] : who === "C" ? ["var(--c)", "#e9b949", "#ffffff", "#ba68c8"] : ["#e9b949", "#e53935", "#1f7a6b", "#ffffff"];
    var ov = h("div", { class: "bzfw", "aria-hidden": "true" });
    document.body.append(ov);
    function burst(x, y, n) {
      var c = cols[Math.floor(Math.random() * cols.length)];
      var rocket = h("span", { class: "bzrocket" });
      rocket.style.left = x + "px"; rocket.style.top = y + "px"; rocket.style.background = c;
      ov.append(rocket);
      setTimeout(function () {
        rocket.remove();
        var glow = h("span", { class: "bzglow" }); glow.style.left = x + "px"; glow.style.top = y + "px"; glow.style.background = c; ov.append(glow);
        for (var i = 0; i < n; i++) {
          var a = (i / n) * Math.PI * 2 + Math.random() * 0.2, r = 50 + Math.random() * 55, sp = h("span", { class: "bzfws" });
          sp.style.left = x + "px"; sp.style.top = y + "px"; sp.style.background = cols[(i + Math.floor(Math.random() * 2)) % cols.length];
          sp.style.setProperty("--dx", (Math.cos(a) * r).toFixed(0) + "px"); sp.style.setProperty("--dy", (Math.sin(a) * r).toFixed(0) + "px");
          ov.append(sp);
        }
      }, 450);
    }
    var W = window.innerWidth, H = window.innerHeight;
    for (var k = 0; k < 6; k++) (function (k) {
      setTimeout(function () { burst(W * (0.15 + Math.random() * 0.7), H * (0.15 + Math.random() * 0.3), 26 + Math.floor(Math.random() * 10)); }, k * 380);
    })(k);
    setTimeout(function () { ov.remove(); }, 4200);
  }
  function busPlace(id, pos, back) {
    var l = busLanes[id], w = l.road.clientWidth, trackW = w - 44, busW = 46;
    var left = pos / BZ_GOAL * (trackW - busW) + 2;
    if (pos >= BZ_GOAL) left = w - busW - 4;
    var prev = l.bus.style.left === "" ? null : parseFloat(l.bus.style.left), nl = Math.max(2, left);
    l.bus.classList.toggle("back", !!back);
    l.bus.style.left = nl + "px";
    if (prev !== null && !back && nl > prev + 1) busPuff(l);
    l.tag.style.left = Math.max(2, left + 12) + "px";
  }
  function busRenderRace() {
    var ts = todayStr(), ids = bzPlayers(ts), host = $("buslanes");
    if (busDay !== ts) { Object.keys(busLanes).forEach(function (id) { busLanes[id].box.remove(); delete busLanes[id]; delete busShown[id]; }); busDay = ts; busWinPrev = undefined; }
    Object.keys(busLanes).forEach(function (id) { if (ids.indexOf(id) < 0) { busLanes[id].box.remove(); delete busLanes[id]; delete busShown[id]; } });
    ids.forEach(function (id) { if (!busLanes[id]) host.append(busBuildLane(id)); });
    var list = bzDayEvents(ts), r = bzReplay(list, ids);
    ids.forEach(function (id) {
      var l = busLanes[id], p = r.st[id];
      l.score.textContent = p.pos + " von " + BZ_GOAL + " Feldern";
      l.road.setAttribute("aria-label", bzName(id) + " steht auf Feld " + p.pos + " von " + BZ_GOAL + (p.debt ? ", Platten" : ""));
      busPlace(id, p.pos, p.pos < busShown[id]); busShown[id] = p.pos;
      if (p.out) l.score.textContent = "ausgeschieden";
      if (l.wasOut === false && p.out) busBoom(l);
      l.wasOut = p.out;
      l.bus.classList.toggle("wreck", p.out);
      l.box.classList.toggle("isout", p.out);
      l.box.querySelectorAll(".bzbtns button").forEach(function (b) { b.disabled = p.out; });
      if (l.prevDebt !== undefined && l.prevDebt > 0 && p.debt < l.prevDebt && !p.out) busRepair(l, p.debt === 0);
      l.prevDebt = p.debt;
      l.bus.classList.toggle("isflat", p.debt > 0 && !p.out);
      l.flat.classList.toggle("show", p.debt > 0 || p.out);
      l.flat.replaceChildren();
      if (p.out) l.flat.append("💥 Der Bus ist explodiert – für heute ausgeschieden.");
      else if (p.debt > 0) {
        var blocks = Math.ceil(p.debt / BZ_REPAIR), earned = blocks * BZ_REPAIR - p.debt, dots = h("span", { class: "bzdots", "aria-hidden": "true" });
        for (var i = 0; i < BZ_REPAIR; i++) dots.append(h("i", { class: i < earned ? "on" : "" }));
        l.flat.append("🔧 Platten! Noch " + p.debt + " richtige Punkte" + (blocks > 1 ? " (" + blocks + " Platten)" : "") + ", dann fährt der Bus weiter.", dots);
      }
    });
    if (busWinPrev !== undefined && !busWinPrev && r.winner) busFireworks(r.winner);
    busWinPrev = r.winner || null;
    var wb = $("buswin");
    wb.className = "bzbanner" + (r.winner ? " show " + bzCls(r.winner) : "");
    wb.textContent = r.winner ? "🏁 " + bzName(r.winner) + " gewinnt den Tag! Gezählt wird trotzdem weiter." : "";
    var ul = $("buslog"); ul.replaceChildren();
    list.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    if (!list.length) ul.append(h("li", null, h("span", { class: "hint" }, "Heute wurde noch kein Bus gesehen.")));
    list.slice(0, 40).forEach(function (e) {
      var d = new Date(e.at || 0);
      ul.append(h("li", null, h("span", { class: "bzchip " + bzCls(e.by), title: bzName(e.by) }, bzInit(e.by)),
        h("span", { class: "bzev" }, e.kind === "wrong" ? "❌" : busIcon(e.kind), " " + BZ_NAMES[e.kind], e.enteredBy && e.enteredBy !== e.by ? h("span", { class: "hint" }, "  · eingetragen von " + e.enteredBy) : null),
        h("span", { class: "bzpts " + (BZ_DELTA[e.kind] > 0 ? "plus" : "minus") }, BZ_DELTA[e.kind] > 0 ? "+" + BZ_DELTA[e.kind] : "Platten"),
        h("span", { class: "bztime" }, pad(d.getHours()) + ":" + pad(d.getMinutes()))));
    });
    $("busundo").disabled = !list.length;
  }

  /* Statistik */
  function busRenderStats() {
    var ts = todayStr(), from = busPeriod === "all" ? "0000-00-00" : dnToStr(dn(ts) - (Number(busPeriod) - 1));
    var days = {};
    bzEvents().forEach(function (e) { if (e.date >= from && e.date <= ts) (days[e.date] = days[e.date] || []).push(e); });
    var S = { F: { bus: 0, flower: 0, wrong: 0, wins: 0, best: 0 }, C: { bus: 0, flower: 0, wrong: 0, wins: 0, best: 0 } }, guestWins = 0, winners = [];
    Object.keys(days).sort().forEach(function (ds) {
      var r = bzReplay(days[ds], bzPlayers(ds));
      days[ds].forEach(function (e) { if (S[e.by]) S[e.by][e.kind]++; });
      ["F", "C"].forEach(function (w) { if (r.st[w].best > S[w].best) S[w].best = r.st[w].best; });
      if (r.winner) { if (S[r.winner]) S[r.winner].wins++; else guestWins++; }
      winners.push({ ds: ds, w: r.winner });
    });
    var sk = bzStreaks(bzWinners()), box = $("busstatsbody"); box.replaceChildren();
    function seen(w) { return S[w].bus + S[w].flower; }
    function rate(w) { var t = seen(w) + S[w].wrong; return t ? Math.round(seen(w) / t * 100) + " %" : "–"; }
    var tot = seen("F") + seen("C"), pf = tot ? Math.round(seen("F") / tot * 100) : 50;
    if (!Object.keys(days).length) { box.append(h("div", { class: "panel" }, h("p", { class: "noneyet" }, "In diesem Zeitraum gibt es noch keine Einträge."))); }
    box.append(h("div", { class: "panel" }, h("h2", null, "Tagessiege"),
      h("div", { class: "duo" },
        h("div", { class: "bzbig F" }, h("div", { class: "num" }, String(S.F.wins)), h("div", { class: "lbl" }, "F gewinnt")),
        h("div", { class: "bzbig C" }, h("div", { class: "num" }, String(S.C.wins)), h("div", { class: "lbl" }, "C gewinnt"))),
      h("p", { class: "hint" }, (S.F.wins === S.C.wins ? "Gleichstand bei den Tagessiegen." : (S.F.wins > S.C.wins ? "F" : "C") + " führt bei den Tagessiegen.") + (guestWins ? " " + guestWins + (guestWins === 1 ? " Tag" : " Tage") + " gingen an Gäste." : ""))));
    function streakCard(w) { return h("div", { class: "bzbig " + w }, h("div", { class: "num" }, sk[w].cur + (sk[w].cur >= 3 ? " 🔥" : "")), h("div", { class: "lbl" }, w + " Siege in Folge"), h("div", { class: "hint" }, "Rekord: " + sk[w].best)); }
    box.append(h("div", { class: "panel" }, h("h2", null, "Siegesserie"), h("div", { class: "duo" }, streakCard("F"), streakCard("C")),
      h("p", { class: "hint" }, "Gezählt werden nur Spieltage mit einem Sieger. Tage ohne Spiel oder ohne Sieger ändern nichts. Die Serie endet erst, wenn jemand anderes (auch ein Gast) einen Tag gewinnt. Die Serie gilt über alle Tage, unabhängig vom Zeitraum.")));
    var table = h("table", { class: "bztable" }, h("thead", null, h("tr", null, h("th"), h("th", { class: "F" }, "F"), h("th", { class: "C" }, "C"))), h("tbody", null));
    function row(label, a, b, hb) {
      var lead = hb === undefined || a === b ? 0 : ((a > b) === hb ? 1 : -1);
      table.lastChild.append(h("tr", null, h("td", null, label), h("td", { class: lead === 1 ? "lead" : "" }, String(a)), h("td", { class: lead === -1 ? "lead" : "" }, String(b))));
    }
    row("Busse gesehen", S.F.bus, S.C.bus, true);
    row("KölleBusse", S.F.flower, S.C.flower, true);
    row("Falsch gesehen (Platten)", S.F.wrong, S.C.wrong, false);
    row("Trefferquote", rate("F"), rate("C"));
    row("Bester Tag (Felder)", S.F.best, S.C.best, true);
    box.append(h("div", { class: "panel" }, h("h2", null, "Vergleich"), table,
      h("div", { class: "bar", role: "img", "aria-label": "Anteil gesehener Busse: F " + pf + " Prozent" }, h("span", { class: "bf", style: "width:" + pf + "%" }), h("span", { class: "bc", style: "width:" + (100 - pf) + "%" })),
      h("p", { class: "hint" }, "Anteil gesehener Busse (Bus und KölleBus): F " + pf + " %, C " + (100 - pf) + " %. Gäste zählen hier nicht mit.")));
    var dw = h("div", { class: "bzdays" });
    winners.slice(-30).forEach(function (x) {
      dw.append(h("span", { class: "bzd " + (x.w ? bzCls(x.w) : ""), title: x.ds + (x.w ? ": " + bzName(x.w) + " gewinnt" : ": kein Sieger") }, x.w ? bzInit(x.w) : "·"));
    });
    if (winners.length) box.append(h("div", { class: "panel" }, h("h2", null, "Tagessieger der letzten Tage"), dw, h("p", { class: "hint" }, "Jedes Kästchen ist ein Spieltag. Grau heißt: niemand hat die 10 Felder geschafft. Andere Farben sind Gäste.")));
  }

  function busRender() {
    if (busAll === null) { $("busmain").hidden = true; $("busloading").hidden = false; return; }
    $("busmain").hidden = false; $("busloading").hidden = true;
    Array.prototype.forEach.call($("bustabs").children, function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-v") === busTab)); });
    Array.prototype.forEach.call($("busme").children, function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-v") === me)); });
    Array.prototype.forEach.call($("busperiod").children, function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-v") === busPeriod)); });
    $("busracev").hidden = busTab !== "race"; $("busstatsv").hidden = busTab !== "stats";
    $("busmerow").hidden = busTab !== "race";
    if (busTab === "race") busRenderRace(); else busRenderStats();
  }
  function busRefresh() {
    if (section === "bus") busRender();
    if (section === "home") renderHome();
  }
  function busHomeCard() {
    var ts = todayStr(), ids = bzPlayers(ts), r = bzReplay(bzDayEvents(ts), ids);
    var lead = ids.slice().sort(function (a, b) { return r.st[b].pos - r.st[a].pos; });
    var body = [];
    ids.forEach(function (id) {
      var p = r.st[id];
      body.push(h("div", { class: "bzmini" }, h("span", { class: "bzchip " + bzCls(id) }, bzInit(id)),
        h("div", { class: "bztrack" }, h("div", { class: "bzfill " + bzCls(id), style: "width:" + (p.pos / BZ_GOAL * 100) + "%" })),
        h("span", { class: "n" }, p.pos + "/" + BZ_GOAL + (p.debt ? " 🔧" : ""))));
    });
    var top = r.st[lead[0]].pos, second = r.st[lead[1]].pos;
    var txt = r.winner ? "🏁 " + bzName(r.winner) + " hat heute gewonnen." : (top === 0 ? "Noch kein Bus gesehen. Wer sieht den ersten?" : (top === second ? "Gleichstand!" : bzName(lead[0]) + " führt mit " + top + " zu " + second + "."));
    var fl = ids.filter(function (id) { return r.st[id].debt > 0; }).map(bzName);
    body.push(h("p", { class: "foot" }, txt + (fl.length ? " Platten bei: " + fl.join(", ") + "." : "")));
    var sk = bzStreaks(bzWinners());
    if (sk.F.cur || sk.C.cur) body.push(h("p", { class: "foot" }, "Serie: F " + sk.F.cur + " · C " + sk.C.cur + " Siege in Folge"));
    return homeCard("Bus-Rennen", "bus", body, "Zum Rennen");
  }

  $("bustabs").addEventListener("click", function (e) { var v = e.target.getAttribute && e.target.getAttribute("data-v"); if (v !== "race" && v !== "stats") return; busTab = v; lsSet("pp-bustab", v); busRender(); });
  $("busme").addEventListener("click", function (e) { var v = e.target.getAttribute && e.target.getAttribute("data-v"); if (v !== "F" && v !== "C") return; me = v; lsSet("pp-me", v); syncControls(); busRender(); });
  $("busperiod").addEventListener("click", function (e) { var v = e.target.getAttribute && e.target.getAttribute("data-v"); if (v !== "7" && v !== "30" && v !== "all") return; busPeriod = v; lsSet("pp-busperiod", v); busRender(); });
  $("busundo").addEventListener("click", busUndo);
  $("busguestadd").addEventListener("click", busAddGuest);
  $("busguestname").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); busAddGuest(); } });
  window.addEventListener("resize", function () { if (section === "bus" && busTab === "race") busRender(); });

  syncControls();
  render();

  /* ---------- Daten: Supabase (über js/store-supabase.js) ---------- */
  var COLLS = ["tasks", "log", "stores", "shop", "recipes", "plan", "budgets", "spend", "events", "bus", "diary"];
  var dataStarted = false;

  function listen(coll, apply) {
    db.collection(coll).onSnapshot(function (snap) {
      apply(snap.docs.map(function (d) { return Object.assign({}, d.data(), { id: d.id }); }));
      if (section === "home") renderHome();
    }, function (e) { readFail(e); apply([]); });
  }
  /* ---------- Tagebuch (wie die anderen Bereiche: gemeinsame Sammlung „diary“, ein Dokument pro Tag, ID = Datum) ---------- */
  var DFIELDS = [["unterleib", "Unterleib"], ["brueste", "Brüste"], ["reiz", "Reizbarkeit / Wut"], ["nied", "Niedergeschlagenheit"], ["angst", "Angst / Anspannung"], ["energie", "Müdigkeit"], ["migr", "Kopfschmerz / Migräne"], ["alltag", "Beeinträchtigung im Alltag"]];
  var D_AUS = ["klar und dehnbar", "cremig / milchig", "wenig / trocken", "gelblich", "sonstiges"];
  var D_BLUT = ["keine", "Schmierblutung", "schwach", "normal"];
  var diary = {}, diaryReady = false, diaryDirty = false, diaryCur = {}, diaryAll = false, diaryBuilt = false, diaryMsgT = null;
  function diaryDay(v) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    var p = v.split("-").map(Number), d = new Date(p[0], p[1] - 1, p[2]);
    return d.getFullYear() === p[0] && d.getMonth() === p[1] - 1 && d.getDate() === p[2] && p[0] >= 2000 && p[0] < 2100;
  }
  /* Nur bekannte Felder mit gültigen Werten (gilt für Speichern und Import) */
  function diaryClean(e) {
    var o = {};
    DFIELDS.forEach(function (f) { var v = e[f[0]]; if (typeof v === "number" && v >= 0 && v <= 3 && v === Math.floor(v)) o[f[0]] = v; });
    var note = String(e.note || "").replace(/\s+/g, " ").trim();
    if (D_AUS.indexOf(e.aus) >= 0) o.aus = e.aus; else if (e.aus) note = ("Ausfluss: " + e.aus + (note ? ". " : "") + note);
    if (D_BLUT.indexOf(e.blut) >= 0) o.blut = e.blut; else if (e.blut) note = ("Blutung: " + e.blut + (note ? ". " : "") + note);
    if (note) o.note = note.slice(0, 500);
    return o;
  }
  function diarySay(m) { var el = $("dmsg"); el.textContent = m; clearTimeout(diaryMsgT); diaryMsgT = setTimeout(function () { el.textContent = ""; }, 4000); }
  function diaryFail(e) {
    var c = e && e.code;
    diarySay(c === "permission-denied" || c === "23514" ? "Gespeichert wurde nichts: Die einmalige Einrichtung in Supabase fehlt noch (siehe Anleitung zu Update 81)." : "Das hat nicht geklappt. Bitte Verbindung prüfen und noch einmal versuchen.");
  }
  function diaryBuild() {
    if (diaryBuilt) return; diaryBuilt = true;
    DFIELDS.forEach(function (f) {
      var grp = h("div", { class: "dscale", role: "group", "aria-label": f[1] });
      [0, 1, 2, 3].forEach(function (v) {
        grp.append(h("button", { type: "button", "aria-pressed": "false", onclick: function () { diaryCur[f[0]] = v; diaryDirty = true; diaryPaint(); } }, String(v)));
      });
      grp.dataset.k = f[0];
      $("dform").append(h("div", { class: "drow" }, h("span", { class: "dname" }, f[1]), grp));
    });
    D_AUS.forEach(function (v) { $("daus").append(h("option", { value: v }, v)); });
    D_BLUT.forEach(function (v) { $("dblut").append(h("option", { value: v }, v)); });
    $("ddate").value = todayStr();
    $("ddate").addEventListener("change", diaryLoadDay);
    $("dsave").addEventListener("click", diarySaveDay);
    ["daus", "dblut", "dnote"].forEach(function (id) { $(id).addEventListener("input", function () { diaryDirty = true; }); $(id).addEventListener("change", function () { diaryDirty = true; }); });
    $("ddel").addEventListener("click", function () {
      var d = $("ddate").value;
      if (!diary[d] || !db) { diarySay("Für diesen Tag gibt es keinen Eintrag."); return; }
      if (!window.confirm("Eintrag vom " + diaryFmt(d) + " löschen?")) return;
      db.doc("diary/" + d).delete().then(function () { delete diary[d]; diaryLoadDay(); diaryHist(); diarySay("Eintrag gelöscht."); }).catch(diaryFail);
    });
    $("dmore").addEventListener("click", function () { diaryAll = true; diaryHist(); });
    $("dcopy").addEventListener("click", diaryCopy);
    $("dimptoggle").addEventListener("click", function () { $("dimp").hidden = !$("dimp").hidden; });
    $("dimpgo").addEventListener("click", diaryImport);
  }
  function diaryFmt(d) { var p = d.split("-"); return p[2] + "." + p[1] + "." + p[0].slice(2); }
  function diaryPaint() {
    Array.prototype.forEach.call($("dform").querySelectorAll(".dscale"), function (g) {
      var k = g.dataset.k;
      Array.prototype.forEach.call(g.children, function (b, i) { b.setAttribute("aria-pressed", String(diaryCur[k] === i)); });
    });
  }
  function diaryLoadDay() {
    diaryDirty = false;
    var e = diary[$("ddate").value] || {};
    diaryCur = {};
    DFIELDS.forEach(function (f) { if (typeof e[f[0]] === "number") diaryCur[f[0]] = e[f[0]]; });
    $("daus").value = e.aus || ""; $("dblut").value = e.blut || ""; $("dnote").value = e.note || "";
    diaryPaint();
  }
  function diarySaveDay() {
    var d = $("ddate").value;
    if (!diaryDay(d)) { diarySay("Bitte ein gültiges Datum wählen."); return; }
    if (!db || !diaryReady) return;
    var e = diaryClean({ unterleib: diaryCur.unterleib, brueste: diaryCur.brueste, reiz: diaryCur.reiz, nied: diaryCur.nied, angst: diaryCur.angst, energie: diaryCur.energie, migr: diaryCur.migr, alltag: diaryCur.alltag,
      aus: $("daus").value, blut: $("dblut").value, note: $("dnote").value });
    db.doc("diary/" + d).set(e).then(function () { diary[d] = e; diaryDirty = false; diaryHist(); diarySay("Gespeichert."); }).catch(diaryFail);
  }
  function diaryHist() {
    var keys = Object.keys(diary).sort().reverse(), t = $("dtbl");
    $("dempty").hidden = keys.length > 0;
    $("dmore").hidden = diaryAll || keys.length <= 31;
    t.textContent = "";
    if (!keys.length) return;
    if (!diaryAll) keys = keys.slice(0, 31);
    var head = h("tr", null, h("th", null, "Tag"));
    DFIELDS.forEach(function (f) { head.append(h("th", null, f[1].split(" ")[0])); });
    head.append(h("th", null, "Ausfluss"), h("th", null, "Blutung"));
    t.append(head);
    var ri = 0;
    keys.forEach(function (k) {
      var e = diary[k], tr = h("tr", null, h("td", { class: "l" }, h("button", { type: "button", class: "dday", onclick: function () { $("ddate").value = k; diaryLoadDay(); try { $("diarymain").scrollIntoView({ block: "start" }); } catch (x) {} } }, diaryFmt(k))));
      DFIELDS.forEach(function (f) {
        var v = e[f[0]];
        tr.append(typeof v === "number" ? h("td", { class: "dh" + v }, String(v)) : h("td", null, "-"));
      });
      tr.append(h("td", { class: "l" }, e.aus || "-"), h("td", { class: "l" }, e.blut || "-"));
      tr.style.setProperty("--i", String(Math.min(ri++, 14)));
      t.append(tr);
    });
  }
  function diaryText() {
    var head = ["Datum"].concat(DFIELDS.map(function (f) { return f[1]; })).concat(["Ausfluss", "Blutung", "Notizen"]).join("\t");
    var lines = Object.keys(diary).sort().map(function (k) {
      var e = diary[k];
      return [k].concat(DFIELDS.map(function (f) { return typeof e[f[0]] === "number" ? e[f[0]] : ""; })).concat([e.aus || "", e.blut || "", (e.note || "").replace(/\s+/g, " ")]).join("\t");
    });
    return [head].concat(lines).join("\n");
  }
  function diaryCopy() {
    if (!Object.keys(diary).length) { diarySay("Es gibt noch nichts zu kopieren."); return; }
    try { navigator.clipboard.writeText(diaryText()).then(function () { diarySay("Kopiert. Du kannst es z. B. in eine Notiz einfügen."); }, function () { diarySay("Kopieren nicht möglich."); }); }
    catch (e) { diarySay("Kopieren nicht möglich."); }
  }
  function diaryImport() {
    var ta = $("dimptext"), list = [], o = DFIELDS.length + 1, bad = 0, seen = {};
    ta.value.split(/\r?\n/).forEach(function (l) {
      var c = l.split("\t"), d = (c[0] || "").trim();
      if (!/^\d{4}-\d{2}-\d{2}/.test(d)) return;   // Kopfzeile und Leerzeilen überspringen
      if (!diaryDay(d)) { bad++; return; }
      var e = {};
      DFIELDS.forEach(function (f, i) { var v = (c[i + 1] || "").trim(); if (/^[0-3]$/.test(v)) e[f[0]] = Number(v); });
      e.aus = (c[o] || "").trim(); e.blut = (c[o + 1] || "").trim(); e.note = (c[o + 2] || "").trim();
      seen[d] = diaryClean(e);
    });
    Object.keys(seen).forEach(function (d) { list.push({ day: d, data: seen[d] }); });
    if (!list.length) { diarySay("Keine Einträge erkannt. Bitte den Text unverändert einfügen."); return; }
    if (list.length > 5000) { diarySay("Das sind zu viele Tage auf einmal (höchstens 5000)."); return; }
    if (!db) return;
    var chunks = [];
    for (var i = 0; i < list.length; i += 400) chunks.push(list.slice(i, i + 400));
    chunks.reduce(function (pr, ch) {
      return pr.then(function () { var b = db.batch(); ch.forEach(function (x) { b.set(db.doc("diary/" + x.day), x.data); }); return b.commit(); });
    }, Promise.resolve()).then(function () {
      list.forEach(function (x) { diary[x.day] = x.data; });
      ta.value = ""; $("dimp").hidden = true; diaryLoadDay(); diaryHist();
      diarySay(list.length + (list.length === 1 ? " Tag übernommen." : " Tage übernommen.") + (bad ? " " + bad + " Zeile(n) mit ungültigem Datum ausgelassen." : ""));
    }).catch(diaryFail);
  }
  /* Live-Daten aus der Sammlung „diary“ (auch Änderungen vom anderen Gerät kommen hier an) */
  function diaryApply(arr) {
    diary = {};
    arr.forEach(function (r) { var id = r.id, d = Object.assign({}, r); delete d.id; if (diaryDay(id)) diary[id] = d; });
    diaryReady = true;
    if (!diaryBuilt) return;
    $("diaryhead").hidden = true; $("diarymain").hidden = false; $("dhistbox").hidden = false;
    diaryHist();
    if (!diaryDirty) diaryLoadDay();
  }
  function diaryRender() {
    diaryBuild();
    if (diaryReady) { $("diaryhead").hidden = true; $("diarymain").hidden = false; $("dhistbox").hidden = false; diaryLoadDay(); diaryHist(); }
  }
  /* Hinweisleiste: offline bzw. Änderungen warten auf Verbindung */
  function setupNetBar(store) {
    var bar = h("div", { id: "netbar", class: "netbar", role: "status", "aria-live": "polite", hidden: true });
    document.body.append(bar);
    var wasPending = 0;
    function upd() {
      var n = store.pending ? store.pending() : 0, off = navigator.onLine === false;
      if (off) bar.textContent = "Offline – nur der Einkauf wird zwischengespeichert" + (n ? " (" + n + " Änderung" + (n === 1 ? "" : "en") + " wartet)" : "") + ".";
      else if (n) bar.textContent = n + (n === 1 ? " Änderung wartet" : " Änderungen warten") + " auf Verbindung …";
      bar.hidden = !(off || n);
      bar.classList.toggle("off", off);
      document.body.classList.toggle("hasnetbar", !!(off || n));
      if (wasPending && !n && !off) toast("Einkauf wieder synchron ✓");
      wasPending = n;
    }
    store.onPending(upd);
    window.addEventListener("online", upd);
    window.addEventListener("offline", upd);
    upd();
  }
  function startData(store) {
    db = store;
    setupNetBar(store);
    listen("tasks", function (a) { tasks = a; render(); checkMail(); });
    advWire(); advSync(); advRefresh();
    listen("log", function (a) { logs = a; renderSummary(); renderStats(); clearTimeout(mabTimer); mabTimer = setTimeout(checkMonth, 500); });
    listen("stores", function (a) { stores = a; renderShop(); });
    var legacyGone = {};
    listen("shop", function (a) {
      items = a;
      /* Alte, schon als „gekauft“ markierte Artikel (aus früheren Versionen) einmalig wegräumen */
      items.filter(function (i) { return i.done && !legacyGone[i.id]; }).forEach(function (i) { legacyGone[i.id] = 1; if (db) db.doc("shop/" + i.id).delete().catch(function () {}); });
      renderShop();
    });
    listen("recipes", function (a) { recipes = a; renderCook(); renderMeal(); renderShop(); });
    listen("plan", function (a) {
      var m = {};
      a.forEach(function (d) { m[d.id] = d; });
      var cd = m._catalog; delete m._catalog;
      catalogSaved = cd && Array.isArray(cd.list) ? cd.list.filter(function (c) { return c && typeof c.n === "string"; }) : [];
      var fd = m._filters; delete m._filters;
      slotFilters = fd && fd.map && typeof fd.map === "object" ? fd.map : {};
      var ad0 = m._advent; delete m._advent;
      advFrames = ad0 && ad0.frames && typeof ad0.frames === "object" ? ad0.frames : {};
      var cd2 = m._cats; delete m._cats;
      catDefs = cd2 && Array.isArray(cd2.list) ? cd2.list.filter(function (c) { return c && typeof c.n === "string"; }).slice(0, 60) : [];
      var gd = m._goals; delete m._goals;
      goalsDoc = gd && Array.isArray(gd.list) ? gd.list.filter(function (x) { return x && typeof x === "object"; }).slice(0, 6) : [];
      var md = m._money; delete m._money;
      moneyExists = !!md; moneyDoc = md ? Object.assign({}, md) : {};
      var rd = m._rules; delete m._rules;
      rulesDoc = rd && rd.rest && typeof rd.rest === "object" ? { rest: rd.rest } : null;
      var ld = m._labels; delete m._labels;
      labelDefs = ld && Array.isArray(ld.list) ? ld.list.filter(function (l) { return l && typeof l.id === "string" && l.id !== "_side" && typeof l.emoji === "string" && typeof l.name === "string"; }).concat([SIDE_DEF]) : [SIDE_DEF];
      plan = m; planLoaded = true;
      if (section === "spend") renderSpend();
      renderCookStats(); renderMeal();
      renderCook();
    });
    listen("budgets", function (a) {
      budgets = a;
      if (!budgets.length && !budgetForm) { openBudgetForm("new", null); budgetAuto = true; }
      else if (budgets.length && budgetAuto && budgetForm === "new") { budgetForm = null; }
      if (budgets.length) budgetAuto = false;
      renderSpend();
      ensureRepeats();
    });
    listen("events", function (a) { events = a; eventsLoaded = true; if (!evDraft) renderCal(); });
    listen("bus", function (a) { busAll = a; busRefresh(); });
    listen("diary", function (a) { diaryApply(a); });
    listen("spend", function (a) { spends = a; spendsLoaded = true; renderSpend(); ensureRepeats(); });
    store.start();
  }

  /* ---------- Export, Import, Beispieldaten ---------- */
  function setStatus(msg, isErr) { var s = $("setstatus"); s.textContent = msg || ""; s.className = "meta" + (isErr ? " err" : ""); }
  function cleanDeep(v, depth) {
    if (depth > 8) return null;
    if (Array.isArray(v)) return v.slice(0, 500).map(function (x) { return cleanDeep(x, depth + 1); });
    if (v && typeof v === "object") {
      var o = {};
      Object.keys(v).forEach(function (k) {
        if (k === "__proto__" || k === "constructor" || k === "prototype") return;
        o[k] = cleanDeep(v[k], depth + 1);
      });
      return o;
    }
    if (typeof v === "string") return v.slice(0, 2000);
    if (typeof v === "number" && !isFinite(v)) return 0;
    return v;
  }
  function exportData() {
    if (!db) { toast("Keine Verbindung zum Speicher."); return; }
    setStatus("Daten werden gesammelt …");
    Promise.all(COLLS.map(function (c) {
      return db.collection(c).get().then(function (snap) {
        var o = {}; snap.docs.forEach(function (d) { o[d.id] = d.data(); });
        return [c, o];
      });
    })).then(function (pairs) {
      var out = { app: "haushalt", version: 1, exportedAt: new Date().toISOString(), collections: {} };
      var n = 0;
      pairs.forEach(function (p) { out.collections[p[0]] = p[1]; n += Object.keys(p[1]).length; });
      var blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "haushalt-backup-" + todayStr() + ".json";
      document.body.append(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
      setStatus(n + " Einträge exportiert. Die Datei enthält eure Daten, bewahre sie sicher auf.");
    }).catch(function (e) { setStatus("Export fehlgeschlagen" + (e && e.code ? " (" + e.code + ")" : "") + ".", true); });
  }
  var pendingImport = null;
  function renderImportConfirm() {
    var box = $("importconfirm");
    box.replaceChildren();
    if (!pendingImport) { box.hidden = true; return; }
    box.hidden = false;
    box.append(h("p", null, pendingImport.count + " Einträge aus der Datei importieren? Vorhandene Einträge mit derselben Kennung werden überschrieben."),
      h("div", { class: "row" },
        h("button", { class: "primary", type: "button", onclick: runImport }, "Ja, importieren"),
        h("button", { class: "linkbtn", type: "button", onclick: function () { pendingImport = null; renderImportConfirm(); } }, "Abbrechen")));
  }
  function readImportFile(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { setStatus("Die Datei ist zu groß (mehr als 5 MB).", true); return; }
    var r = new FileReader();
    r.onload = function () {
      try {
        var data = JSON.parse(String(r.result));
        if (!data || data.app !== "haushalt" || !data.collections || typeof data.collections !== "object") throw new Error("format");
        var docs = [], idOk = /^[A-Za-z0-9_-]{1,100}$/;
        COLLS.forEach(function (c) {
          var col = data.collections[c];
          if (!col || typeof col !== "object") return;
          Object.keys(col).forEach(function (id) {
            if (!idOk.test(id) || !col[id] || typeof col[id] !== "object" || Array.isArray(col[id])) return;
            docs.push({ c: c, id: id, data: cleanDeep(col[id], 0) });
          });
        });
        if (!docs.length) { setStatus("In der Datei wurden keine passenden Einträge gefunden.", true); return; }
        if (docs.length > 5000) { setStatus("Die Datei enthält zu viele Einträge (mehr als 5000).", true); return; }
        pendingImport = { docs: docs, count: docs.length };
        setStatus("");
        renderImportConfirm();
      } catch (e) { setStatus("Das ist keine gültige Sicherungsdatei dieser App.", true); }
    };
    r.onerror = function () { setStatus("Die Datei konnte nicht gelesen werden.", true); };
    r.readAsText(file);
  }
  function runBatches(ops) {
    var chain = Promise.resolve();
    for (var i = 0; i < ops.length; i += 400) {
      (function (part) {
        chain = chain.then(function () {
          var b = db.batch();
          part.forEach(function (o) { b.set(db.collection(o.c).doc(o.id), o.data); });
          return b.commit();
        });
      })(ops.slice(i, i + 400));
    }
    return chain;
  }
  function runImport() {
    if (!db || !pendingImport) return;
    var ops = pendingImport.docs, n = pendingImport.count;
    pendingImport = null; renderImportConfirm();
    setStatus("Import läuft …");
    runBatches(ops).then(function () { setStatus(n + " Einträge importiert."); toast(n + " Einträge importiert."); })
      .catch(function (e) { setStatus("Import fehlgeschlagen" + (e && e.code ? " (" + e.code + ")" : "") + ".", true); });
  }
  function addDays(n) { return dnToStr(dn(todayStr()) + n); }
  function loadExamples() {
    if (!db) { toast("Keine Verbindung zum Speicher."); return; }
    var T = function (id, name, room, days, who, turn, last, by) { return { c: "tasks", id: id, data: { name: name, room: room, intervalDays: days, assignee: who, turn: turn, lastDone: addDays(last), lastBy: by, countF: 0, countC: 0, createdAt: todayStr(), example: true } }; };
    var ops = [
      { c: "stores", id: "laden-aldi", data: { name: "Aldi", at: 1 } },
      { c: "stores", id: "laden-rossmann", data: { name: "Rossmann", at: 2 } },
      { c: "stores", id: "laden-rewe", data: { name: "Rewe", at: 3 } },
      T("bsp-saugen", "Wohnzimmer staubsaugen", "Wohnzimmer", 7, "abwechselnd", "F", -6, "C"),
      T("bsp-bad", "Bad putzen", "Bad", 7, "C", "", -8, "C"),
      T("bsp-boden", "Küchenboden wischen", "Küche", 7, "F", "", -4, "F"),
      T("bsp-muell", "Müll rausbringen", "Küche", 3, "abwechselnd", "C", -3, "F"),
      T("bsp-bett", "Bettwäsche wechseln", "Schlafzimmer", 14, "C", "", -10, "C"),
      { c: "recipes", id: "bsp-bolo", data: { name: "Spaghetti Bolognese", at: 1, example: true, ingredients: [
        { name: "500 g Spaghetti", store: "laden-aldi" }, { name: "500 g Hackfleisch gemischt", store: "laden-aldi" },
        { name: "Passierte Tomaten", store: "laden-aldi" }, { name: "2 Zwiebeln", store: "laden-aldi" }, { name: "Parmesan", store: "laden-rewe" }] } },
      { c: "recipes", id: "bsp-curry", data: { name: "Gemüsecurry mit Reis", at: 2, example: true, ingredients: [
        { name: "Basmatireis", store: "laden-aldi" }, { name: "Kokosmilch", store: "laden-aldi" }, { name: "Kichererbsen", store: "laden-aldi" },
        { name: "2 Paprika", store: "laden-aldi" }, { name: "Rote Currypaste", store: "laden-rewe" }] } },
      { c: "recipes", id: "bsp-pizza", data: { name: "Pizza-Abend", at: 3, example: true, ingredients: [
        { name: "Pizzateig", store: "laden-aldi" }, { name: "Mozzarella", store: "laden-aldi" }, { name: "Pizzasauce", store: "laden-aldi" },
        { name: "Backpapier", store: "laden-rossmann" }] } }
    ];
    runBatches(ops).then(function () { setStatus("Beispieldaten geladen. Löschen geht im Putzplan und im Kochbuch über „Beispiele entfernen“."); })
      .catch(function (e) { setStatus("Beispieldaten konnten nicht geladen werden" + (e && e.code ? " (" + e.code + ")" : "") + ".", true); });
  }

  /* ---------- Anmeldung ---------- */
  function showView(which) {
    $("bootmsg").hidden = which !== "boot";
    $("authview").hidden = which !== "auth";
    $("appview").hidden = which !== "app";
  }
  function authState(kind) {
    showView("auth");
    $("loginform").hidden = kind !== "login";
    $("pwform").hidden = kind !== "recover";
    $("setupbox").hidden = kind !== "setup";
    $("authmsg").textContent = kind === "sdk"
      ? "Die Supabase-Bausteine konnten nicht geladen werden. Prüfe deine Internetverbindung oder Erweiterungen, die Skripte blockieren, und lade die Seite neu."
      : kind === "login" ? "Nur für F und C. Melde dich mit deinem Konto an."
      : kind === "recover" ? "Lege jetzt ein neues Passwort fest." : "";
  }
  function loginError(e) {
    var code = e && e.code ? String(e.code) : "";
    var st = e && e.status ? Number(e.status) : 0;
    if (/invalid_credentials|invalid_grant|user_not_found/.test(code) || (st === 400 && !code)) return "E-Mail oder Passwort stimmt nicht.";
    if (code === "over_request_rate_limit" || code === "over_email_send_rate_limit" || st === 429) return "Zu viele Versuche. Warte einige Minuten und versuch es dann noch einmal.";
    if (code === "email_not_confirmed") return "Die E-Mail-Adresse ist noch nicht bestätigt (siehe Anleitung: „Auto Confirm“).";
    if (code === "user_banned") return "Dieses Konto ist gesperrt.";
    if (code === "weak_password") return "Das Passwort ist zu schwach. Nimm mindestens 10 Zeichen.";
    if (code === "same_password") return "Das neue Passwort muss anders sein als das alte.";
    if (e && /fetch|network/i.test(String(e.message || ""))) return "Keine Verbindung. Prüfe dein Internet.";
    return "Anmeldung nicht möglich" + (code ? " (" + code + ")" : "") + ".";
  }
  function boot() {
    var cfg = window.APP_CONFIG;
    if (!cfg || !cfg.supabaseUrl || !cfg.supabaseKey || /HIER/.test(String(cfg.supabaseUrl) + String(cfg.supabaseKey))) { authState("setup"); return; }
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(String(cfg.supabaseUrl))) { authState("setup"); return; }
    if (/service_role|sb_secret_/.test(String(cfg.supabaseKey))) {
      $("authmsg").textContent = "Achtung: In js/config.js steht ein geheimer Schlüssel. Nimm den „Publishable key“ und lösche den geheimen Schlüssel aus der Datei.";
      showView("auth"); return;
    }
    if (typeof supabase === "undefined" || !supabase.createClient || typeof createSupabaseStore !== "function") { authState("sdk"); return; }
    var sb;
    try {
      sb = supabase.createClient(cfg.supabaseUrl.replace(/\/$/, ""), cfg.supabaseKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      });
    } catch (e) { authState("sdk"); return; }
    var store = createSupabaseStore(sb, COLLS);
    var recovering = /type=recovery/.test(location.hash);

    $("loginform").addEventListener("submit", function (e) {
      e.preventDefault();
      var btn = $("loginbtn"), err = $("loginerr");
      err.textContent = ""; btn.disabled = true;
      sb.auth.signInWithPassword({ email: $("lemail").value.trim(), password: $("lpass").value })
        .then(function (r) { if (r.error) throw r.error; $("lpass").value = ""; })
        .catch(function (ex) { err.textContent = loginError(ex); })
        .then(function () { btn.disabled = false; });
    });
    $("resetpw").addEventListener("click", function () {
      var mail = $("lemail").value.trim(), err = $("loginerr");
      if (!mail) { err.textContent = "Gib oben deine E-Mail-Adresse ein."; return; }
      sb.auth.resetPasswordForEmail(mail, { redirectTo: location.origin + location.pathname })
        .then(function (r) { if (r.error) throw r.error; err.textContent = "Wenn es dieses Konto gibt, ist eine E-Mail zum Zurücksetzen unterwegs."; })
        .catch(function (ex) { err.textContent = loginError(ex); });
    });
    $("pwform").addEventListener("submit", function (e) {
      e.preventDefault();
      var err = $("recerr"), btn = $("recbtn"), a = $("rpass").value, b = $("rpass2").value;
      err.textContent = "";
      if (a.length < 10) { err.textContent = "Mindestens 10 Zeichen."; return; }
      if (a !== b) { err.textContent = "Die beiden Passwörter sind nicht gleich."; return; }
      btn.disabled = true;
      sb.auth.updateUser({ password: a })
        .then(function (r) {
          if (r.error) throw r.error;
          $("rpass").value = ""; $("rpass2").value = "";
          recovering = false;
          history.replaceState(null, "", location.pathname);
          enter(r.data && r.data.user);
        })
        .catch(function (ex) { err.textContent = loginError(ex); })
        .then(function () { btn.disabled = false; });
    });
    $("dologout").addEventListener("click", function () {
      store.stop();
      sb.auth.signOut().then(function () { location.reload(); }).catch(function () { location.reload(); });
    });
    function enter(user) {
      $("whoami").textContent = (user && user.email) || "Konto";
      showView("app");
      if (!dataStarted) { dataStarted = true; startData(store); setTimeout(showChangelog, 600); }
    }
    sb.auth.onAuthStateChange(function (event, session) {
      if (event === "PASSWORD_RECOVERY") { recovering = true; authState("recover"); return; }
      if (event === "SIGNED_OUT") { if (dataStarted) { location.reload(); return; } authState("login"); return; }
      if (recovering) { authState("recover"); return; }
      if (session && session.user) enter(session.user);
    });
    sb.auth.getSession().then(function (r) {
      if (recovering) return;
      if (r.data && r.data.session) enter(r.data.session.user); else authState("login");
    }).catch(function () { authState("sdk"); });
  }

  window.addEventListener("error", function (e) { try { toast("Ein Fehler ist aufgetreten: " + String(e && e.message || "unbekannt").slice(0, 140), null, null, true); } catch (x) {} });
  window.addEventListener("unhandledrejection", function (e) { try { toast("Ein Fehler ist aufgetreten: " + String(e && e.reason && e.reason.message || "unbekannt").slice(0, 140), null, null, true); } catch (x) {} });
  $("doexport").addEventListener("click", exportData);
  $("doimport").addEventListener("click", function () { $("importfile").click(); });
  $("importfile").addEventListener("change", function (e) { readImportFile(e.target.files && e.target.files[0]); e.target.value = ""; });
  $("doexample").addEventListener("click", loadExamples);

  boot();
})();
