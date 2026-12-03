"use strict";

(() => {
  const DAYS = 24;
  const PULL_TOTAL = 1000;
  const PUSH_PER_DAY = 10;
  // Postęp leży w osobnej gałęzi, żeby zapisy nie przebudowywały strony na GitHub Pages.
  const GH = { owner: "wiksas", repo: "strona09", branch: "postep", path: "postep.json" };
  const API = `https://api.github.com/repos/${GH.owner}/${GH.repo}/contents/${GH.path}`;
  const CACHE_KEY = "adwent-podciagniecia-v1";
  const TOKEN_KEY = "adwent-github-token";
  const REFRESH_AFTER_MS = 20000;
  // Rozrzucona kolejność jak w kartonowym kalendarzu; stała, żeby okienka nie skakały.
  const ORDER = [14, 3, 21, 8, 1, 17, 11, 24, 6, 19, 2, 13, 9, 22, 5, 16, 12, 4, 20, 7, 23, 10, 15, 18];

  const plan = buildPlan();
  const PUSH_TOTAL = plan.reduce((s, d) => s + d.push, 0);

  const $ = (id) => document.getElementById(id);
  const board = $("board");
  const dialog = $("day-dialog");
  const doors = new Map();
  let openDay = 0;
  let token = storageGet(TOKEN_KEY);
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

  /* Pamięć urządzenia: token i ostatni stan z GitHuba (pokazywany, zanim przyjdzie świeży). */
  let storageWarned = false;
  function storageWarn() {
    if (storageWarned) return;
    storageWarned = true;
    const el = $("storage-error");
    el.textContent = "Ta przeglądarka nie pozwala zapisywać danych (np. tryb prywatny). Token trzeba będzie wkleić ponownie po zamknięciu strony.";
    el.hidden = false;
  }
  function storageGet(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      storageWarn();
      return null;
    }
  }
  function storageSet(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      storageWarn();
    }
  }
  function readCache() {
    try {
      return cleanDays(JSON.parse(storageGet(CACHE_KEY) || "[]"));
    } catch {
      return [];
    }
  }
  const writeCache = () => storageSet(CACHE_KEY, JSON.stringify(sortedDays(done)));

  /* GitHub */
  class SyncError extends Error {
    constructor(kind, status) {
      super(kind);
      this.kind = kind;
      this.status = status;
    }
  }

  async function gh(method, body) {
    const headers = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body) headers["Content-Type"] = "application/json";
    const url = method === "GET" ? `${API}?ref=${GH.branch}` : API;
    try {
      return await fetch(url, { method, headers, body: body && JSON.stringify(body), cache: "no-store" });
    } catch {
      throw new SyncError("network");
    }
  }

  function failFor(res) {
    if (res.status === 401) return new SyncError("auth", 401);
    if (res.status === 403 || res.status === 429) return new SyncError(token ? "auth" : "limit", res.status);
    return new SyncError("http", res.status);
  }

  async function fetchRemote() {
    const res = await gh("GET");
    if (res.status === 404) return { days: [], sha: undefined };
    if (!res.ok) throw failFor(res);
    const data = await res.json();
    try {
      return { days: cleanDays(JSON.parse(atob(data.content.replace(/\s/g, ""))).days), sha: data.sha };
    } catch {
      throw new SyncError("data");
    }
  }

  // Zmiana nakładana na świeży stan z GitHuba, więc nie nadpisuje tego, co zapisało inne urządzenie.
  async function pushChange(change, message) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const remote = await fetchRemote();
      const next = new Set(remote.days);
      change(next);
      const content = btoa(JSON.stringify({ days: sortedDays(next) }) + "\n");
      const res = await gh("PUT", { message, content, sha: remote.sha, branch: GH.branch });
      if (res.ok) return next;
      // 409/422: plik zmienił się między odczytem a zapisem, więc ponów na nowym stanie.
      if (res.status !== 409 && res.status !== 422) throw failFor(res);
    }
    throw new SyncError("conflict");
  }

  function errorText(err) {
    switch (err.kind) {
      case "network": return "brak połączenia z internetem albo z GitHubem.";
      case "auth": return "token nie działa (wygasł albo nie ma uprawnienia Contents: Read and write). Odłącz urządzenie i wklej nowy token.";
      case "limit": return "GitHub chwilowo ogranicza zapytania bez tokena. Spróbuj za kilka minut.";
      case "data": return `plik ${GH.path} w gałęzi ${GH.branch} ma nieprawidłową treść.`;
      case "conflict": return "inne urządzenie zapisywało w tym samym czasie. Spróbuj jeszcze raz.";
      default: return `GitHub odpowiedział kodem ${err.status}.`;
    }
  }

  async function pull() {
    if (sync.state === "saving") return;
    sync = { state: "loading" };
    render();
    try {
      const remote = await fetchRemote();
      done = new Set(remote.days);
      writeCache();
      lastPull = Date.now();
      sync = { state: "ready" };
    } catch (err) {
      sync = { state: "error", text: `Nie udało się pobrać postępu: ${errorText(err)} Pokazuję ostatni stan zapamiętany na tym urządzeniu.` };
    }
    render();
  }

  async function save(change, message) {
    if (!token || sync.state === "saving" || sync.state === "loading") return;
    const before = new Set(done);
    change(done);
    sync = { state: "saving" };
    render();
    try {
      done = await pushChange(change, message);
      lastPull = Date.now();
      const time = new Date().toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });
      sync = { state: "saved", text: `Zapisano na GitHubie o ${time}.` };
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
    const line = $("sync-status");
    const msg = $("sync-text");
    line.classList.toggle("is-error", sync.state === "error");
    $("sync-retry").hidden = sync.state !== "error";

    if (sync.state === "loading") msg.textContent = "Wczytuję postęp z GitHuba…";
    else if (sync.state === "saving") msg.textContent = "Zapisuję na GitHubie…";
    else if (sync.text) msg.textContent = sync.text;
    else if (token) msg.textContent = "Postęp z GitHuba jest aktualny.";
    else msg.innerHTML = 'Postęp z GitHuba. To urządzenie tylko podgląda: <a href="#github">połącz je</a>, żeby odhaczać.';

    $("gh-connected").hidden = !token;
    $("gh-connect").hidden = Boolean(token);
    $("reset-btn").disabled = done.size === 0 || sync.state === "saving" || sync.state === "loading";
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

    toggle.hidden = false;
    toggle.disabled = false;
    toggle.classList.add("btn-primary");

    if (locked && !isDone) {
      status.textContent = `To okienko otworzysz ${openDay} grudnia.`;
      toggle.hidden = true;
    } else if (!token) {
      status.textContent = isDone ? "Zrobione. Żeby coś zmienić, połącz to urządzenie z GitHubem." : "Żeby odhaczać, połącz to urządzenie z GitHubem.";
      toggle.textContent = "Połącz z GitHubem";
    } else if (sync.state === "loading" || sync.state === "saving") {
      status.textContent = isDone ? "Zrobione." : "";
      toggle.textContent = sync.state === "loading" ? "Wczytuję postęp…" : "Zapisuję…";
      toggle.disabled = true;
    } else {
      status.textContent = isDone ? "Zrobione." : "";
      toggle.textContent = isDone ? "Cofnij odhaczenie" : "Zrobione, odhacz";
      toggle.classList.toggle("btn-primary", !isDone);
    }
  }

  function onDialogToggle() {
    const day = openDay;
    dialog.close();
    if (!token) {
      $("gh-connect").scrollIntoView({ block: "center" });
      $("token-input").focus({ preventScroll: true });
      return;
    }
    if (isLocked(day, now()) && !done.has(day)) return;
    const add = !done.has(day);
    save(
      (set) => (add ? set.add(day) : set.delete(day)),
      `Dzień ${day}: ${add ? "zrobione" : "cofnięte"}`,
    );
  }

  async function connect(event) {
    event.preventDefault();
    const input = $("token-input");
    const status = $("connect-status");
    const button = $("connect-btn");
    const fail = (text) => {
      status.textContent = text;
      status.classList.add("is-error");
      input.setAttribute("aria-invalid", "true");
      input.focus();
    };

    const value = input.value.trim();
    if (!value) return fail("Wklej najpierw token.");

    status.classList.remove("is-error");
    status.textContent = "Sprawdzam token…";
    button.disabled = true;
    token = value;
    try {
      await fetchRemote();
    } catch (err) {
      token = null;
      button.disabled = false;
      return fail(err.kind === "auth"
        ? "GitHub nie przyjął tego tokena. Sprawdź, czy skopiowałeś go w całości i czy ma dostęp do repozytorium strona09."
        : `Nie udało się połączyć: ${errorText(err)}`);
    }
    button.disabled = false;
    storageSet(TOKEN_KEY, token);
    input.value = "";
    input.removeAttribute("aria-invalid");
    status.textContent = "";
    await pull();
    $("disconnect-btn").focus();
  }

  function disconnect() {
    token = null;
    storageSet(TOKEN_KEY, null);
    sync = { state: "ready" };
    $("connect-status").classList.remove("is-error");
    $("connect-status").textContent = "Urządzenie odłączone, token usunięty z tej przeglądarki.";
    render();
    $("token-input").focus();
  }

  function resetAll() {
    if (!confirm("Usunąć cały postęp z GitHuba? Zniknie na wszystkich urządzeniach.")) return;
    save((set) => set.clear(), "Wyczyszczenie postępu");
  }

  $("pull-total").textContent = PULL_TOTAL;
  $("push-total").textContent = PUSH_TOTAL;
  $("pull-bar").max = PULL_TOTAL;
  $("push-bar").max = PUSH_TOTAL;
  $("repo-name").textContent = `${GH.owner}/${GH.repo}`;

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
  $("connect-form").addEventListener("submit", connect);
  $("disconnect-btn").addEventListener("click", disconnect);
  $("reset-btn").addEventListener("click", resetAll);
  // Telefon często wraca do karty po czasie: odśwież blokady, "dziś" i stan z innych urządzeń.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    if (Date.now() - lastPull > REFRESH_AFTER_MS) pull();
    else render();
  });
})();
