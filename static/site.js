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

const leagueSelectors = Array.from(document.querySelectorAll("[data-league-select]"));
if (leagueSelectors.length > 0) {
  const previewName = document.querySelector("[data-league-preview-name]");
  const previewLocation = document.querySelector("[data-league-preview-location]");
  const previewTeams = document.querySelector("[data-league-preview-teams]");
  const previewEvents = document.querySelector("[data-league-preview-events]");
  const previewLink = document.querySelector("[data-league-preview-link]");

  const selectLeague = (index) => {
    const card = document.getElementById(`league-${index}`);
    if (!card) return;
    leagueSelectors.forEach((selector) => {
      selector.setAttribute("aria-pressed", String(selector.dataset.leagueSelect === String(index)));
    });
    previewName.textContent = card.querySelector("h3").textContent;
    previewLocation.textContent = card.querySelector(".league-card__location").textContent;
    previewTeams.textContent = card.dataset.teamCount;
    previewEvents.textContent = card.dataset.eventCount;
    previewLink.href = `#league-${index}`;
  };

  leagueSelectors.forEach((selector) => {
    selector.addEventListener("click", () => selectLeague(selector.dataset.leagueSelect));
    if (selector.matches("g[role='button']")) {
      selector.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          selectLeague(selector.dataset.leagueSelect);
        }
      });
    }
  });
}

const leagueFilter = document.querySelector("[data-event-league-filter]");
if (leagueFilter) {
  const eventList = document.querySelector("[data-event-list]");
  const cards = Array.from(eventList.querySelectorAll("[data-event-card]"));
  const status = document.querySelector("[data-event-filter-status]");
  const emptyState = document.querySelector("[data-event-filter-empty]");

  const applyFilter = () => {
    const selectedLeague = leagueFilter.value;
    const visibleCards = cards.filter((card) => {
      const visible = selectedLeague === "all" || card.dataset.eventLeague === selectedLeague;
      card.hidden = !visible;
      return visible;
    });
    status.textContent = `Showing ${visibleCards.length} of ${cards.length} events.`;
    emptyState.hidden = visibleCards.length > 0;
  };

  leagueFilter.addEventListener("change", applyFilter);
  applyFilter();
}
