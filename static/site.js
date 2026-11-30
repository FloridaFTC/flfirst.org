"use strict";

document.documentElement.classList.add("js");

const navToggle = document.querySelector("[data-nav-toggle]");
const siteNav = document.querySelector("[data-nav]");

if (navToggle && siteNav) {
  const setMenuOpen = (open) => {
    siteNav.classList.toggle("is-open", open);
    navToggle.setAttribute("aria-expanded", String(open));
    navToggle.querySelector(".sr-only").textContent = open ? "Close menu" : "Open menu";
  };

  navToggle.addEventListener("click", () => {
    setMenuOpen(navToggle.getAttribute("aria-expanded") !== "true");
  });
  siteNav.addEventListener("click", (event) => {
    if (event.target.closest("a")) setMenuOpen(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") setMenuOpen(false);
  });
  window.addEventListener("resize", () => {
    if (window.innerWidth > 820) setMenuOpen(false);
  });
}

function parseIsoDate(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function floridaToday() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day)));
}

function mondayOf(date) {
  const daysSinceMonday = (date.getUTCDay() + 6) % 7;
  return new Date(date.getTime() - daysSinceMonday * 24 * 60 * 60 * 1000);
}

function formatWeek(start) {
  const end = new Date(start.getTime() + 6 * 24 * 60 * 60 * 1000);
  const monthDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const year = new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone: "UTC" });
  return `${monthDay.format(start)}–${monthDay.format(end)}, ${year.format(end)}`;
}

const homeEventList = document.querySelector("[data-home-event-list]");
if (homeEventList) {
  const cards = Array.from(homeEventList.querySelectorAll("[data-home-event-card]"));
  const status = document.querySelector("[data-home-event-status]");
  const emptyState = document.querySelector("[data-home-event-empty]");
  const today = floridaToday();
  const upcoming = cards
    .map((card) => {
      const start = parseIsoDate(card.dataset.eventDateStart);
      const end = parseIsoDate(card.dataset.eventDateEnd);
      const firstUpcomingDay = start < today ? today : start;
      return { card, end, firstUpcomingDay };
    })
    .filter(({ end }) => end >= today);

  if (upcoming.length === 0) {
    cards.forEach((card) => { card.hidden = true; });
    emptyState.hidden = false;
    status.textContent = "There are no upcoming events in the current season.";
  } else {
    const nextWeek = mondayOf(upcoming.reduce(
      (earliest, event) => event.firstUpcomingDay < earliest ? event.firstUpcomingDay : earliest,
      upcoming[0].firstUpcomingDay,
    ));
    let visibleCount = 0;
    const upcomingCards = new Set(upcoming.map(({ card }) => card));
    upcoming.forEach((event) => {
      const visible = mondayOf(event.firstUpcomingDay).getTime() === nextWeek.getTime();
      event.card.hidden = !visible;
      if (visible) visibleCount += 1;
    });
    cards.filter((card) => !upcomingCards.has(card)).forEach((card) => { card.hidden = true; });
    emptyState.hidden = true;
    status.textContent = `Showing ${visibleCount} ${visibleCount === 1 ? "event" : "events"} for the week of ${formatWeek(nextWeek)}.`;
  }
}

const eventList = document.querySelector("[data-event-list]");
if (eventList) {
  const controls = document.querySelector("[data-event-controls]");
  const leagueFilter = controls.querySelector("[data-event-league-filter]");
  const viewControls = Array.from(controls.querySelectorAll("[name='event-view']"));
  const cards = Array.from(eventList.querySelectorAll("[data-event-card]"));
  const status = document.querySelector("[data-event-filter-status]");
  const emptyState = document.querySelector("[data-event-filter-empty]");

  const renderEvents = () => {
    const selectedLeague = leagueFilter.value;
    const visibleCards = cards.filter((card) => selectedLeague === "all" || card.dataset.eventLeague === selectedLeague);
    const view = viewControls.find((control) => control.checked).value;
    const groups = new Map();

    if (view === "date") {
      const today = floridaToday();
      groups.set("Upcoming events", []);
      groups.set("Past events", []);
      visibleCards.forEach((card) => {
        const group = parseIsoDate(card.dataset.eventDateEnd) < today ? "Past events" : "Upcoming events";
        groups.get(group).push(card);
      });
    } else {
      const names = [...new Set(visibleCards.map((card) => card.dataset.eventLeague))]
        .sort((a, b) => a === "Statewide" ? -1 : b === "Statewide" ? 1 : a.localeCompare(b));
      names.forEach((name) => {
        groups.set(name === "Statewide" ? "Statewide events" : `${name} League`,
          visibleCards.filter((card) => card.dataset.eventLeague === name));
      });
    }

    const sections = [];
    groups.forEach((groupCards, title) => {
      if (!groupCards.length) return;
      const section = document.createElement("section");
      section.className = "event-group";
      const heading = document.createElement("h2");
      heading.textContent = title;
      const grid = document.createElement("div");
      grid.className = "event-grid event-grid--full";
      grid.append(...groupCards);
      section.append(heading, grid);
      sections.push(section);
    });
    eventList.replaceChildren(...sections);
    status.textContent = `Showing ${visibleCards.length} of ${cards.length} events.`;
    emptyState.hidden = visibleCards.length > 0;
  };

  leagueFilter.addEventListener("change", renderEvents);
  viewControls.forEach((control) => control.addEventListener("change", renderEvents));
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) renderEvents();
  });
  renderEvents();
  controls.hidden = false;
}

const teamList = document.querySelector("[data-team-list]");
if (teamList) {
  const controls = document.querySelector("[data-team-controls]");
  const leagueFilter = controls.querySelector("[data-team-league-filter]");
  const cards = Array.from(teamList.querySelectorAll("[data-team-card]"));
  const status = document.querySelector("[data-team-filter-status]");
  const emptyState = document.querySelector("[data-team-filter-empty]");

  const filterTeams = () => {
    let visibleCount = 0;
    cards.forEach((card) => {
      const visible = leagueFilter.value === "" || card.dataset.teamLeague === leagueFilter.value;
      card.hidden = !visible;
      if (visible) visibleCount += 1;
    });
    status.textContent = `Showing ${visibleCount} of ${cards.length} teams.`;
    emptyState.hidden = visibleCount > 0;
  };

  leagueFilter.addEventListener("change", filterTeams);
  filterTeams();
  controls.hidden = false;
}
