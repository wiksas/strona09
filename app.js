"use strict";

(() => {
  const DAYS = 24;
  const PULL_TOTAL = 1000;
  const PUSH_PER_DAY = 10;
  // Wspólny zapis bez logowania: publiczny obiekt na restful-api.dev (50 zapytań dziennie na urządzenie).
  const STORE_URL = "https://api.restful-api.dev/objects/ff808181a2289a8e01a23d34793473d9";
  const STORE_NAME = "kalendarz-adwentowy";
  const CACHE_KEY = "adwent-podciagniecia-v1";
  const OLD_TOKEN_KEY = "adwent-github-token";
  // Rzadko, bo każde odświeżenie zużywa zapytanie z dziennego limitu.
  const REFRESH_AFTER_MS = 2 * 60 * 1000;
  // Rozrzucona kolejność jak w kartonowym kalendarzu; stała, żeby okienka nie skakały.
  const ORDER = [14, 3, 21, 8, 1, 17, 11, 24, 6, 19, 2, 13, 9, 22, 5, 16, 12, 4, 20, 7, 23, 10, 15, 18];

  const plan = buildPlan();
  const PUSH_TOTAL = plan.reduce((s, d) => s + d.push, 0);

  const $ = (id) => document.getElementById(id);
  const board = $("board");
  const dialog = $("day-dialog");
  const doors = new Map();
  let openDay = 0;
  let done = new Set(readCache());
  let sync = { state: "loading" };
  let lastPull = 0;

  // Podciągnięcia: floor(10n/3) daje 3, 6, 10, 13...; brakującą resztę do 1000 dostają ostatnie dni po 1.
  function buildPlan() {
    const base = [];
    for (let n = 1; n <= DAYS; n++) base.push(Math.floor((10 * n) / 3));
    const extra = PULL_TOTAL - base.reduce((s, p) => s + p, 0);
    let pullSum = 0;
    let pushSum = 0;
    return base.map((p, i) => {
      const day = i + 1;
      const pull = p + (i >= DAYS - extra ? 1 : 0);
      const push = day * PUSH_PER_DAY;
      pullSum += pull;
      pushSum += push;
      return { day, pull, push, pullSum, pushSum };
    });
  }

  function plural(n, one, few, many) {
    if (n === 1) return one;
    const d = n % 10;
    const h = n % 100;
    return d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
  }
  const pullWord = (n) => plural(n, "podciągnięcie", "podciągnięcia", "podciągnięć");
  const pushWord = (n) => plural(n, "pompka", "pompki", "pompek");

  function now() {
    const d = new Date();
    return { december: d.getMonth() === 11, date: d.getDate() };
  }
  // Blokada działa tylko w grudniu: można odhaczyć dzisiejsze i wcześniejsze okienka.
  function isLocked(day, t) {
    return t.december && day > t.date;
  }

  const cleanDays = (arr) => (Array.isArray(arr) ? arr.filter((d) => Number.isInteger(d) && d >= 1 && d <= DAYS) : []);
  const sortedDays = (set) => [...set].sort((a, b) => a - b);

  /* Pamięć urządzenia: ostatni stan z serwera, pokazywany zanim przyjdzie świeży. */
  function readCache() {
    try {
      // Token z poprzedniej wersji strony nie jest już potrzebny, więc nie zostaje w przeglądarce.
      localStorage.removeItem(OLD_TOKEN_KEY);
      return cleanDays(JSON.parse(localStorage.getItem(CACHE_KEY) || "[]"));
    } catch {
      return [];
    }
  }
  function writeCache() {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(sortedDays(done)));
    } catch {
      // Bez pamięci podręcznej strona dalej działa, tylko po starcie czeka na serwer.
    }
  }

  /* Serwer */
  class SyncError extends Error {
    constructor(kind, status) {
      super(kind);
      this.kind = kind;
      this.status = status;
    }
  }

  async function request(method, body) {
    try {
      return await fetch(STORE_URL, {
        method,
        headers: body ? { "Content-Type": "application/json" } : {},
        body: body && JSON.stringify(body),
        cache: "no-store",
      });
    } catch {
      throw new SyncError("network");
    }
  }

  function failFor(res) {
    if (res.status === 429) return new SyncError("limit", 429);
    if (res.status === 404) return new SyncError("gone", 404);
    return new SyncError("http", res.status);
  }

  async function fetchRemote() {
    const res = await request("GET");
    if (!res.ok) throw failFor(res);
    try {
      const data = await res.json();
      return cleanDays(data.data.days);
    } catch {
      throw new SyncError("data");
    }
  }

  // Zmiana nakładana na świeży stan z serwera, więc nie nadpisuje tego, co zapisało inne urządzenie.
  async function pushChange(change) {
    const next = new Set(await fetchRemote());
    change(next);
    const res = await request("PUT", { name: STORE_NAME, data: { days: sortedDays(next) } });
    if (!res.ok) throw failFor(res);
    return next;
  }

  function errorText(err) {
    switch (err.kind) {
      case "network": return "brak połączenia z internetem albo serwer nie odpowiada.";
      case "limit": return "wyczerpany dzienny limit darmowego serwera (50 zapytań z jednego urządzenia). Jutro zadziała znowu.";
      case "gone": return "serwer nie ma już zapisanego postępu.";
      case "data": return "serwer zwrócił dane w nieznanym formacie.";
      default: return `serwer odpowiedział kodem ${err.status}.`;
    }
  }

  async function pull() {
    if (sync.state === "saving") return;
    sync = { state: "loading" };
    render();
    try {
      done = new Set(await fetchRemote());
      writeCache();
      lastPull = Date.now();
      sync = { state: "ready" };
    } catch (err) {
      sync = { state: "error", text: `Nie udało się pobrać postępu: ${errorText(err)} Pokazuję ostatni stan zapamiętany na tym urządzeniu.` };
    }
    render();
  }

  async function save(change) {
    if (sync.state === "saving" || sync.state === "loading") return;
    const before = new Set(done);
    change(done);
    sync = { state: "saving" };
    render();
    try {
      done = await pushChange(change);
      lastPull = Date.now();
      const time = new Date().toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });
      sync = { state: "saved", text: `Zapisano o ${time}. Widać to na każdym urządzeniu.` };
    } catch (err) {
      done = before;
      sync = { state: "error", text: `Nie zapisano zmiany: ${errorText(err)}` };
    }
    writeCache();
    render();
  }

  /* Widok */
  function buildBoard() {
    for (const day of ORDER) {
      const p = plan[day - 1];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "door";
      btn.innerHTML =
        `<span class="door-inside" aria-hidden="true"><b>${p.pull}</b>podc.<b>${p.push}</b>pomp.</span>` +
        `<span class="door-leaf" aria-hidden="true"><span class="door-num">${day}</span><span class="door-tag"></span></span>`;
      btn.addEventListener("click", () => openDialog(day));
      board.append(btn);
      doors.set(day, btn);
    }
  }

  function render() {
    const t = now();
    let pullDone = 0;
    let pushDone = 0;

    for (const p of plan) {
      const btn = doors.get(p.day);
      const isDone = done.has(p.day);
      const locked = isLocked(p.day, t);
      const today = t.december && t.date === p.day;
      btn.classList.toggle("is-done", isDone);
      btn.classList.toggle("is-locked", locked);
      btn.classList.toggle("is-today", today);
      btn.querySelector(".door-tag").textContent = today ? "dziś" : "";

      let state = "";
      if (isDone) state = ", zrobione";
      else if (locked) state = `, otwiera się ${p.day} grudnia`;
      else if (today) state = ", dzisiaj";
      btn.setAttribute("aria-label", `${p.day} grudnia: ${p.pull} ${pullWord(p.pull)}, ${p.push} ${pushWord(p.push)}${state}`);

      if (isDone) {
        pullDone += p.pull;
        pushDone += p.push;
      }
    }

    $("pull-done").textContent = pullDone;
    $("push-done").textContent = pushDone;
    $("pull-bar").value = pullDone;
    $("push-bar").value = pushDone;
    $("days-done").textContent = done.size;
    $("empty-hint").hidden = done.size > 0;

    renderToday(t);
    renderSync();
    if (dialog.open) fillDialog();
  }

  function renderToday(t) {
    const text = $("today-text");
    const btn = $("today-btn");
    btn.hidden = true;

    if (!t.december) {
      text.textContent = "Poza grudniem wszystkie okienka są odblokowane. W grudniu okienko otwiera się w swój dzień.";
      return;
    }
    if (t.date > DAYS) {
      text.textContent = `Adwent za Tobą. Odhaczone okienka: ${done.size} z ${DAYS}.`;
      return;
    }
    const p = plan[t.date - 1];
    if (done.has(t.date)) {
      const next = plan[t.date];
      text.textContent = next
        ? `Dzisiejsze okienko odhaczone. Jutro: ${next.pull} ${pullWord(next.pull)} i ${next.push} ${pushWord(next.push)}.`
        : "Ostatnie okienko odhaczone. Komplet.";
      return;
    }
    text.innerHTML = `Dziś ${t.date} grudnia: <strong>${p.pull} ${pullWord(p.pull)} i ${p.push} ${pushWord(p.push)}</strong>.`;
    btn.textContent = `Otwórz okienko ${t.date}`;
    btn.hidden = false;
  }

  function renderSync() {
    const busy = sync.state === "saving" || sync.state === "loading";
    $("sync-status").classList.toggle("is-error", sync.state === "error");
    $("sync-retry").hidden = sync.state !== "error";

    let text = sync.text || "Postęp jest aktualny na każdym urządzeniu.";
    if (sync.state === "loading") text = "Wczytuję postęp…";
    else if (sync.state === "saving") text = "Zapisuję…";
    $("sync-text").textContent = text;

    $("reset-btn").disabled = done.size === 0 || busy;
  }

  function openDialog(day) {
    openDay = day;
    fillDialog();
    if (!dialog.open) dialog.showModal();
  }

  function fillDialog() {
    const p = plan[openDay - 1];
    const isDone = done.has(openDay);
    const locked = isLocked(openDay, now());
    const toggle = $("dlg-toggle");
    const status = $("dlg-status");

    $("dlg-title").textContent = `${openDay} grudnia`;
    $("dlg-pull").textContent = p.pull;
    $("dlg-pull-label").textContent = pullWord(p.pull);
    $("dlg-push").textContent = p.push;
    $("dlg-push-label").textContent = pushWord(p.push);
    $("dlg-sum").textContent = `Razem z poprzednimi dniami: ${p.pullSum} z ${PULL_TOTAL} podciągnięć i ${p.pushSum} z ${PUSH_TOTAL} pompek.`;

    if (locked && !isDone) {
      status.textContent = `To okienko otworzysz ${openDay} grudnia.`;
      toggle.hidden = true;
      return;
    }

    status.textContent = isDone ? "Zrobione." : "";
    toggle.hidden = false;
    toggle.classList.toggle("btn-primary", !isDone);
    if (sync.state === "loading" || sync.state === "saving") {
      toggle.textContent = sync.state === "loading" ? "Wczytuję postęp…" : "Zapisuję…";
      toggle.disabled = true;
    } else {
      toggle.textContent = isDone ? "Cofnij odhaczenie" : "Zrobione, odhacz";
      toggle.disabled = false;
    }
  }

  function onDialogToggle() {
    const day = openDay;
    dialog.close();
    if (isLocked(day, now()) && !done.has(day)) return;
    const add = !done.has(day);
    save((set) => (add ? set.add(day) : set.delete(day)));
  }

  function resetAll() {
    if (!confirm("Usunąć cały postęp? Zniknie na wszystkich urządzeniach.")) return;
    save((set) => set.clear());
  }

  $("pull-total").textContent = PULL_TOTAL;
  $("push-total").textContent = PUSH_TOTAL;
  $("pull-bar").max = PULL_TOTAL;
  $("push-bar").max = PUSH_TOTAL;

  buildBoard();
  render();
  // Bez animacji przy pierwszym wczytaniu: już odhaczone okienka mają być po prostu otwarte.
  requestAnimationFrame(() => requestAnimationFrame(() => board.classList.add("animate")));
  pull();

  $("today-btn").addEventListener("click", () => openDialog(now().date));
  $("dlg-toggle").addEventListener("click", onDialogToggle);
  $("dlg-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
  $("sync-retry").addEventListener("click", pull);
  $("reset-btn").addEventListener("click", resetAll);
  // Telefon często wraca do karty po czasie: odśwież blokady, "dziś" i stan z innych urządzeń.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    if (Date.now() - lastPull > REFRESH_AFTER_MS) pull();
    else render();
  });
})();
