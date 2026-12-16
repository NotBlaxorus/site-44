"use strict";

function scheduleLabels() {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const formatter = (options) => new Intl.DateTimeFormat(undefined, { timeZone, ...options });
  return {
    timeZone, day: formatter({ dateStyle: "full" }), shortDate: formatter({ dateStyle: "medium" }),
    month: formatter({ year: "numeric", month: "long" }), weekday: formatter({ weekday: "short" }),
    time: formatter({ hour: "numeric", minute: "2-digit", timeZoneName: "short" }),
    clock: formatter({ hour: "numeric", minute: "2-digit" }),
  };
}
const operationResponses = [
  { value: "none", label: "No response" }, { value: "going", label: "Going" },
  { value: "maybe", label: "Maybe" }, { value: "declined", label: "Declined" },
];
const operationAttendance = [
  { value: "pending", label: "Pending" }, { value: "present", label: "Present" },
  { value: "absent", label: "Absent" }, { value: "excused", label: "Excused" },
];

function scheduleDayKey(date) {
  const pad = (number) => String(number).padStart(2, "0");
  return `${String(date.getFullYear()).padStart(4, "0")}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function scheduleDate(text) {
  if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(text ?? "")) return null;
  const result = new Date(`${text}T00:00:00`);
  return Number.isNaN(result.getTime()) || scheduleDayKey(result) !== text ? null : result;
}

function scheduleAddDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  result.setHours(0, 0, 0, 0);
  return result;
}

function scheduleAddMonths(date, months) {
  const result = new Date(date);
  result.setMonth(result.getMonth() + months, 1);
  result.setHours(0, 0, 0, 0);
  return result;
}

function scheduleWeekStart(date) {
  return scheduleAddDays(date, -date.getDay());
}

function operationEnd(event) {
  return new Date(event.ends_at);
}

function operationOverlaps(event, start, end) {
  return new Date(event.starts_at) < end && operationEnd(event) > start;
}

async function scheduleList(start, end) {
  const utcDay = (date) => date.toISOString().slice(0, 10);
  const lower = new Date(start);
  lower.setUTCHours(0, 0, 0, 0);
  const upper = new Date(end);
  upper.setUTCHours(0, 0, 0, 0);
  if (upper < end) upper.setUTCDate(upper.getUTCDate() + 1);
  // A local range can overlap 367 UTC dates, while one API request accepts 366.
  const split = new Date(lower);
  split.setUTCDate(split.getUTCDate() + 366);
  const read = (from, to) => api(`/operations?from=${utcDay(from)}&to=${utcDay(to)}`);
  const snapshots = upper > split ? await Promise.all([read(lower, split), read(split, upper)]) : [await read(lower, upper)];
  const events = new Map();
  for (const snapshot of snapshots) for (const event of snapshot.events) {
    if (operationOverlaps(event, start, end)) events.set(event.id, event);
  }
  return { events: [...events.values()], can_create: snapshots[0].can_create ?? snapshots[0].can_manage };
}

function operationState(event, now = new Date()) {
  if (event.status === "cancelled") return "Cancelled";
  if (operationEnd(event) <= now) return "Complete";
  if (new Date(event.starts_at) <= now) return "In progress";
  return "Scheduled";
}

function operationStateBadge(event) {
  const state = operationState(event);
  return badge(state, { Cancelled: "error", Complete: "account", "In progress": "personnel", Scheduled: "mint" }[state]);
}

function operationEventCard(event, labels, calendarDay) {
  const href = `#operations/${event.id}${calendarDay ? `/calendar/${calendarDay}` : ""}`;
  const start = new Date(event.starts_at);
  const end = operationEnd(event);
  const from = el("time", "", `${labels.shortDate.format(start)} · ${labels.time.format(start)}`);
  const until = el("time", "", `${scheduleDayKey(start) === scheduleDayKey(end) ? "" : `${labels.shortDate.format(end)} · `}${labels.time.format(end)}`);
  from.dateTime = event.starts_at;
  until.dateTime = event.ends_at;
  return el("li", "list-item chrome schedule-event-card stack", el("div", "row",
    link(event.title, href, "schedule-event-title"), operationStateBadge(event)),
    el("div", "row schedule-event-meta", el("span", "", from, " – ", until), badge(roleLabel(event.branch), "account"),
      badge(`Level ${event.clearance}`, "files"), event.location ? el("span", "muted", event.location) : null));
}

function operationEventList(events, empty, labels, date) {
  return events.length ? el("ul", "list", ...events.map((event) => operationEventCard(event, labels, date))) : el("p", "muted", empty);
}

async function showCalendar(view, id, mode) {
  const labels = scheduleLabels();
  let selected = scheduleDate(id) ?? scheduleDate(scheduleDayKey(new Date()));
  const isWeek = mode === "week";
  const monthStart = scheduleDate(`${scheduleDayKey(selected).slice(0, 7)}-01`);
  const gridStart = scheduleWeekStart(isWeek ? selected : monthStart);
  const nextMonth = scheduleAddMonths(monthStart, 1);
  const gridEnd = isWeek ? scheduleAddDays(gridStart, 7) : scheduleWeekStart(scheduleAddDays(nextMonth, 6));
  const { events, can_create: canCreate } = await scheduleList(gridStart, gridEnd);
  if (!view.isConnected) return;
  const ordered = events.slice().sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
  const eventsOn = (date) => {
    const end = scheduleAddDays(date, 1);
    return ordered.filter((event) => operationOverlaps(event, date, end));
  };
  const rangeTitle = isWeek ? labels.day.formatRange(gridStart, scheduleAddDays(gridEnd, -1)) : labels.month.format(monthStart);
  const toCalendar = (date, week = isWeek) => `calendar/${scheduleDayKey(date)}${week ? "/week" : ""}`;
  function goPeriod(offset) {
    go(toCalendar(isWeek ? scheduleAddDays(selected, offset * 7) : scheduleAddMonths(monthStart, offset)));
  }
  const dates = el("div", "schedule-dates");
  const weekdays = el("div", "schedule-weekdays", ...Array.from({ length: 7 }, (_, index) =>
    el("span", "", labels.weekday.format(scheduleAddDays(gridStart, index)))));
  const agenda = el("section", "panel chrome stack schedule-agenda");
  const monthButton = link("Month", `#${toCalendar(selected, false)}`, `button ghost${!isWeek ? " active" : ""}`);
  const weekButton = link("Week", `#${toCalendar(selected, true)}`, `button ghost${isWeek ? " active" : ""}`);
  (isWeek ? weekButton : monthButton).setAttribute("aria-current", "page");
  const jump = input("date", "date", { required: true, value: scheduleDayKey(selected) });
  const jumpForm = el("form", "row schedule-jump", field("Jump to date", jump));
  submitForm(jumpForm, () => {
    const date = scheduleDate(jump.value);
    if (date) go(toCalendar(date));
  }, "Go", "", "ghost");
  function draw(focusDay = false) {
    const today = scheduleDayKey(new Date());
    const key = scheduleDayKey(selected);
    jump.value = key;
    monthButton.href = `#${toCalendar(selected, false)}`;
    weekButton.href = `#${toCalendar(selected, true)}`;
    dates.replaceChildren();
    for (let day = gridStart; day < gridEnd; day = scheduleAddDays(day, 1)) {
      const dayKey = scheduleDayKey(day);
      const daily = eventsOn(day);
      const count = daily.filter((event) => event.status !== "cancelled").length;
      const cancelled = daily.length - count;
      const cell = button(String(day.getDate()), () => {
        if (!isWeek && day.getMonth() !== monthStart.getMonth()) { go(toCalendar(day)); return; }
        selected = scheduleDate(dayKey);
        history.replaceState(null, "", `#${toCalendar(selected)}`);
        draw(true);
      }, `schedule-day${count ? " has-plans" : ""}${dayKey === key ? " active" : ""}${!isWeek && day.getMonth() !== monthStart.getMonth() ? " outside" : ""}`);
      cell.dataset.date = dayKey;
      cell.setAttribute("aria-label", `${labels.day.format(day)}, ${count} planned ${count === 1 ? "operation" : "operations"}${cancelled ? `, ${cancelled} cancelled` : ""}`);
      cell.setAttribute("aria-pressed", String(dayKey === key));
      if (today === dayKey) cell.setAttribute("aria-current", "date");
      if (count) cell.append(el("span", "schedule-day-count", String(count)));
      else if (cancelled) cell.append(el("span", "schedule-day-count cancelled", String(cancelled)));
      const card = el("div", "schedule-cell", cell);
      for (const event of daily.slice(0, 3)) {
        const title = el("strong", "", event.title);
        const meta = el("small", "", labels.clock.format(new Date(event.starts_at)),
          event.going_count ? ` · ${event.going_count} going` : null);
        const entry = link("", `#operations/${event.id}/calendar/${dayKey}`,
          `schedule-calendar-event${event.status === "cancelled" ? " cancelled" : ""}`);
        entry.append(title, meta);
        card.append(entry);
      }
      if (daily.length > 3) card.append(button(`+${daily.length - 3} more`, () => {
        cell.click();
        agenda.scrollIntoView({ block: "nearest" });
      }, "schedule-more"));
      dates.append(card);
      if (focusDay && dayKey === key) cell.focus();
    }
    const dailyEvents = eventsOn(selected);
    agenda.replaceChildren(panelTitle(labels.day.format(selected), "document"),
      ...(canCreate ? [link("New operation", `#operations/new/${key}`, "button primary")] : []),
      operationEventList(dailyEvents, "No operations on this date.", labels, key));
  }
  draw();
  view.replaceChildren(pageTitle("Calendar", `Local time · ${labels.timeZone}`, "book"),
    el("div", "row", monthButton, weekButton, button("Today", () => go(toCalendar(new Date()))), link("Operations", "#operations", "button ghost")),
    el("section", "panel chrome stack schedule-month-panel", el("div", "row schedule-calendar-head", button(`Previous ${isWeek ? "week" : "month"}`, () => goPeriod(-1), "ghost", "back"),
      el("h2", "", rangeTitle), button(`Next ${isWeek ? "week" : "month"}`, () => goPeriod(1))),
      el("div", "schedule-calendar-key", "Planned operations"), el("div", "schedule-calendar-grid", weekdays, dates), jumpForm), agenda);
}

async function showOperations(view, id, mode, context) {
  if (!id || id === "range" || id === "new") {
    const now = new Date();
    const from = id === "range" ? mode : scheduleDayKey(scheduleAddDays(now, -31));
    const to = id === "range" ? context : scheduleDayKey(scheduleAddDays(now, 91));
    const start = scheduleDate(from);
    const end = scheduleDate(to);
    const days = (Date.parse(to) - Date.parse(from)) / 86400000;
    if (!start || !end || !(days >= 1 && days <= 366)) throw new Error("Choose an Operations date range from 1 to 366 days.");
    const data = await scheduleList(start, end);
    if (!view.isConnected) return;
    if (id === "new") {
      if (!data.can_create) throw new Error("You need the Gamemaster MOS or the Discord operations role.");
      operationEditor(view, null, scheduleDate(mode));
    } else operationIndex(view, data, from, to);
    return;
  }
  if (!/^[1-9]\d*$/.test(id)) throw new Error("Operation not found.");
  const data = await api(`/operations/${id}`);
  if (!view.isConnected) return;
  if (mode === "edit") {
    if (!data.can_manage) throw new Error("Administrator access is required to edit an operation.");
    operationEditor(view, data.event);
  } else operationDetail(view, data, mode === "calendar" ? scheduleDate(context) : null);
}

function operationIndex(view, { events, can_create: canCreate }, from, to) {
  const labels = scheduleLabels();
  const search = input("q", "search", { placeholder: "Search title, branch, or location…" });
  const status = select("status", [{ value: "upcoming", label: "Upcoming" }, { value: "complete", label: "Complete" },
    { value: "cancelled", label: "Cancelled" }, { value: "all", label: "All operations" }]);
  const matches = el("div", "stack");
  matches.setAttribute("aria-live", "polite");
  const refresh = () => {
    const now = new Date();
    const term = search.value.trim().toLocaleLowerCase();
    const mode = status.value;
    const filtered = events.filter((event) => {
      const state = operationState(event, now);
      if (mode === "upcoming" && (state === "Cancelled" || state === "Complete")) return false;
      if (mode === "complete" && state !== "Complete") return false;
      if (mode === "cancelled" && state !== "Cancelled") return false;
      return [event.title, roleLabel(event.branch), event.location].join(" ").toLocaleLowerCase().includes(term);
    }).sort((a, b) => (mode === "upcoming" ? 1 : -1) * (new Date(a.starts_at) - new Date(b.starts_at)));
    matches.replaceChildren(operationEventList(filtered, term ? "No operations match your search." : "No operations in this view.", labels));
  };
  status.addEventListener("change", refresh);
  search.addEventListener("input", refresh);
  const first = input("from", "date", { required: true, value: from });
  const last = input("to", "date", { required: true, value: scheduleDayKey(scheduleAddDays(scheduleDate(to), -1)) });
  const range = el("form", "row schedule-inline-form", field("From date", first), field("Through date", last));
  submitForm(range, () => {
    const through = scheduleDate(last.value);
    const days = (Date.parse(last.value) - Date.parse(first.value)) / 86400000 + 1;
    if (!scheduleDate(first.value) || !through || !(days >= 1 && days <= 366)) throw new Error("Choose a date range from 1 to 366 days.");
    go(`operations/range/${first.value}/${scheduleDayKey(scheduleAddDays(through, 1))}`);
  }, "Apply dates", "", "ghost");
  refresh();
  view.replaceChildren(pageTitle("Operations", `Local time · ${labels.timeZone}`, "document"),
    el("div", "row", link("Calendar", "#calendar", "button ghost", "book"),
      canCreate ? link("New operation", "#operations/new", "button primary") : null),
    panel(range, el("div", "row schedule-index-filters", field("Search operations", search, "search"), field("Show", status)), matches));
}

function operationDetail(view, { event, can_manage: canManage }, calendarDay) {
  const labels = scheduleLabels();
  const endpoint = `/operations/${event.id}`;
  const labelFor = (choices, value) => choices.find((option) => option.value === value)?.label;
  const fromCalendar = calendarDay ? `#calendar/${scheduleDayKey(calendarDay)}` : "#operations";
  const eventDate = scheduleDayKey(new Date(event.starts_at));
  const briefing = event.brief ? archiveCopy(event.brief, "markdown") : el("p", "muted", "No brief has been posted.");
  let saving = false;
  const update = async (action, payload, success) => {
    if (saving) throw new Error("An operation update is already in progress.");
    saving = true;
    try {
      const updated = await api(`${endpoint}/${action}`, "POST", payload);
      if (!view.isConnected) return;
      operationDetail(view, updated, calendarDay);
      view.querySelector("h1").focus();
      view.querySelector(".schedule-feedback").replaceChildren(notice(success));
    } finally {
      saving = false;
    }
  };
  const response = el("div", "row",
    badge(labelFor(operationResponses, event.rsvp) || "No response", "account"),
    badge(`${event.going_count} going`, "mint"),
    event.attendance !== "pending" ? badge(labelFor(operationAttendance, event.attendance), "personnel") : null);
  const responsePanel = panel(panelTitle("Your response", "personnel"), response);
  if (event.can_rsvp) {
    const status = select("status", operationResponses, event.rsvp ?? "none");
    const form = el("form", "row schedule-inline-form", field("RSVP", status));
    submitForm(form, (values) => update("rsvp", { status: values.get("status") }, "Response saved."), "Save response", "", "ghost");
    responsePanel.append(form);
  } else responsePanel.append(el("p", "muted", "RSVP is closed for this operation."));

  const actions = el("div", "row", link(calendarDay ? "Back to Calendar" : "Back to Operations", fromCalendar, "button ghost", "back"),
    calendarDay ? null : link("View on Calendar", `#calendar/${eventDate}`, "button ghost", "book"));
  if (canManage) {
    actions.append(link("Edit operation", `#operations/${event.id}/edit`, "button ghost", "edit"));
    if (event.status !== "cancelled") {
      actions.append(button("Cancel operation", () => {
        const form = el("form", "stack", el("p", "", `Cancel ${event.title}? The operation will remain in the schedule as cancelled.`));
        const dialog = el("dialog", "schedule-dialog panel chrome stack", el("h2", "", "Cancel operation"), form);
        dialog.setAttribute("aria-label", "Cancel operation");
        submitForm(form, () => update("cancel", {}, "Operation cancelled."), "Confirm cancellation");
        form.querySelector('button[type="submit"]').parentElement.append(button("Keep operation", () => dialog.close()));
        dialog.addEventListener("close", () => dialog.remove(), { once: true });
        view.append(dialog);
        dialog.showModal();
      }, "ghost theme-error"));
    }
  }
  const metadata = el("dl", "schedule-event-fields");
  for (const [label, value] of [
    ["Starts", `${labels.day.format(new Date(event.starts_at))} · ${labels.time.format(new Date(event.starts_at))}`],
    ["Ends", `${labels.day.format(operationEnd(event))} · ${labels.time.format(operationEnd(event))}`],
    ["Branch", roleLabel(event.branch)], ["Clearance", `Level ${event.clearance}`], ["Location", event.location],
  ]) if (value) metadata.append(el("div", "", el("dt", "muted", label), el("dd", "", value)));
  const feedback = el("div", "stack schedule-feedback");
  const sections = [panel(operationStateBadge(event), metadata), panel(panelTitle("Operation brief", "document"), briefing), responsePanel];
  if (canManage) {
    const attendees = event.attendees ?? [];
    const hasExisting = new Set(attendees.map(({ user_id }) => user_id));
    const rows = attendees.map((person) => {
      const details = el("div", "stack", el("strong", "", accountLabel(person)),
        el("span", "muted", labelFor(operationResponses, person.rsvp)));
      if (event.status === "cancelled") return el("li", "list-item chrome schedule-attendee", details,
        badge(labelFor(operationAttendance, person.attendance), "personnel"));
      const status = select("status", operationAttendance, person.attendance);
      status.setAttribute("aria-label", `Attendance for ${accountLabel(person)}`);
      status.classList.add("field");
      const form = el("form", "row schedule-inline-form", status);
      submitForm(form, (values) => update("attendance", { user_id: person.user_id, status: values.get("status") }, "Attendance saved."),
        "Save attendance", "", "ghost");
      return el("li", "list-item chrome schedule-attendee", details, form);
    });
    const extra = el("div", "stack schedule-extra-attendee");
    const add = button("Record attendance for another account", async () => {
      add.disabled = true;
      try {
        const { users } = await api("/admin/users");
        if (!add.isConnected) return;
        const candidates = users.filter((person) => person.active && !hasExisting.has(person.id) &&
          (person.admin || person.level >= event.clearance && (event.branch === "foundation" || person.roles.includes(event.branch))));
        if (!candidates.length) {
          extra.replaceChildren(notice("No other eligible accounts are available."));
          return;
        }
        const personControl = select("user_id", [{ value: "", label: "Choose an account…" }, ...candidates.map((account) =>
          ({ value: account.id, label: `${accountLabel(account)} (${account.username})` }))]);
        personControl.required = true;
        const mark = select("status", operationAttendance.filter(({ value }) => value !== "pending"));
        const form = el("form", "row schedule-inline-form", field("Attendee", personControl), field("Attendance", mark));
        submitForm(form, (values) => update("attendance", { user_id: Number(values.get("user_id")), status: values.get("status") }, "Attendance saved."),
          "Save attendance", "", "ghost");
        extra.replaceChildren(form);
        personControl.focus();
      } catch (error) {
        if (add.isConnected) extra.replaceChildren(notice(error.message, true));
      } finally {
        add.disabled = false;
      }
    });
    sections.push(panel(panelTitle("Attendance", "personnel"), rows.length ? el("ul", "list", ...rows) : el("p", "muted", "No attendance or RSVP entries yet."),
      event.status === "cancelled" ? null : add, extra));
  }
  view.replaceChildren(pageTitle(event.title, `Local time · ${labels.timeZone}`, "document"), actions, feedback, ...sections);
}

function scheduleClock(date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function scheduleWallTimes(day, time) {
  if (!scheduleDate(day) || !/^\d{2}:\d{2}$/.test(time)) return [];
  const first = new Date(`${day}T${time}`);
  if (scheduleDayKey(first) !== day || scheduleClock(first) !== time) return [];
  // Date chooses the first occurrence of a repeated hour; the offset change locates the second.
  const offsetChange = scheduleAddDays(first, 1).getTimezoneOffset() - first.getTimezoneOffset();
  const later = new Date(first.valueOf() + offsetChange * 60000);
  return offsetChange > 0 && scheduleDayKey(later) === day && scheduleClock(later) === time ? [first, later] : [first];
}

function operationTimeInputs(prefix, label, initial, labels) {
  const date = input(`${prefix}_date`, "date", { required: true });
  const time = input(`${prefix}_time`, "time", { required: true });
  const occurrence = select(`${prefix}_occurrence`, []);
  const repeatedTime = field(`${label} time occurrence`, occurrence);
  const section = el("fieldset", "stack schedule-time-fields", el("legend", "", label),
    el("div", "grid", field(`${label} date`, date), field(`${label} time`, time)), repeatedTime);
  const minute = (value) => Math.floor(value / 60000);
  function refresh(preferred = new Date(Number(occurrence.value))) {
    const choices = scheduleWallTimes(date.value, time.value);
    occurrence.replaceChildren(...choices.map((choice, index) => Object.assign(
      el("option", "", `${index === 0 ? "First" : "Second"} · ${labels.time.format(choice)}`), { value: choice.valueOf() })));
    const chosen = choices.find((choice) => minute(choice) === minute(preferred)) ?? choices[0];
    occurrence.value = chosen ? String(chosen.valueOf()) : "";
    repeatedTime.hidden = occurrence.disabled = choices.length < 2;
  }
  const set = (value) => {
    date.value = scheduleDayKey(value);
    time.value = scheduleClock(value);
    refresh(value);
  };
  const read = () => {
    if (!occurrence.value) return null;
    const choice = new Date(Number(occurrence.value));
    return minute(choice) === minute(initial) ? initial : choice;
  };
  for (const control of [date, time]) for (const type of ["input", "change"]) {
    control.addEventListener(type, () => refresh());
  }
  set(initial);
  return { section, set, read };
}

function operationEditor(view, event, selectedDate) {
  const labels = scheduleLabels();
  const initial = selectedDate ?? new Date();
  initial.setHours(selectedDate ? 18 : initial.getHours() + 1, 0, 0, 0);
  const selectedKey = selectedDate ? scheduleDayKey(selectedDate) : null;
  const start = event ? new Date(event.starts_at) : initial;
  const end = event ? new Date(event.ends_at) : new Date(start.valueOf() + 3600000);
  const title = input("title", "text", { required: true, maxLength: 120, value: event?.title ?? "" });
  const startsAt = operationTimeInputs("start", "Start", start, labels);
  const endsAt = operationTimeInputs("end", "End", end, labels);
  let endEdited = false;
  const duration = end - start;
  const syncEnd = () => {
    const chosen = startsAt.read();
    if (chosen && !endEdited) endsAt.set(new Date(chosen.valueOf() + duration));
  };
  for (const type of ["input", "change"]) {
    startsAt.section.addEventListener(type, syncEnd);
    endsAt.section.addEventListener(type, () => { endEdited = true; });
  }
  const audience = [{ value: "foundation", label: "Foundation" }, ...metadata.roles.filter(({ id }) => id !== "foundation" &&
    (user.admin || user.roles.includes(id)) && (id !== "mtf" || event?.branch === "mtf")).map(({ id, label }) => ({ value: id, label }))];
  const branch = select("branch", audience, event?.branch ?? "foundation");
  const clearance = select("clearance", levelOptions(user.admin ? 5 : user.level), event?.clearance ?? 1);
  const location = input("location", "text", { maxLength: 160, value: event?.location ?? "" });
  const brief = el("textarea");
  Object.assign(brief, { name: "brief", rows: 9, maxLength: 8000, value: event?.brief ?? "" });
  const form = el("form", "stack", field("Title", title), el("div", "grid", field("Branch", branch), field("Clearance", clearance)),
    el("div", "grid schedule-time-grid", startsAt.section, endsAt.section),
    field("Location (optional)", location), field("Operation brief (Markdown supported)", brief));
  if (!event) {
    const repeat = select("repeat", [{ value: "none", label: "Does not repeat" },
      { value: "daily", label: "Daily" }, { value: "weekly", label: "Weekly" }]);
    const count = input("repeat_count", "number", { min: 2, max: 12, step: 1, required: true, value: 2, disabled: true });
    const recurring = el("div", "stack", field("Total occurrences", count), el("p", "muted", "Each occurrence is scheduled separately at a fixed UTC interval."));
    recurring.hidden = true;
    repeat.addEventListener("change", () => { recurring.hidden = count.disabled = repeat.value === "none"; });
    form.append(el("div", "grid", field("Repeat", repeat), recurring));
  }
  submitForm(form, async (values) => {
    const startDate = startsAt.read();
    const endDate = endsAt.read();
    if (!startDate || !endDate) throw new Error("Choose start and end times that exist in your local time zone.");
    if (!(startDate < endDate)) throw new Error("End time must be after the start time.");
    const repeat = values.get("repeat");
    const result = await api(event ? `/operations/${event.id}` : "/operations", event ? "PATCH" : "POST", {
      title: values.get("title").trim(), branch: values.get("branch"), clearance: Number(values.get("clearance")),
      starts_at: startDate.toISOString(), ends_at: endDate.toISOString(), location: values.get("location").trim(), brief: values.get("brief"),
      ...(repeat && repeat !== "none" ? { repeat, repeat_count: Number(values.get("repeat_count")) } : {}),
    });
    if (view.isConnected) go(`operations/${result.event.id}${selectedKey ? `/calendar/${selectedKey}` : ""}`);
  }, "Save operation");
  view.replaceChildren(pageTitle(event ? "Edit operation" : "New operation", `Local time · ${labels.timeZone}`, "document"),
    link("Cancel", event ? `#operations/${event.id}` : selectedKey ? `#calendar/${selectedKey}` : "#operations", "button ghost"), panel(form));
}
