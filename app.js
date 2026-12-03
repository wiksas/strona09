"use strict";

(() => {
  const DAYS = 24;
  const PULL_TOTAL = 1000;
  const PUSH_PER_DAY = 10;
  const STORAGE_KEY = "adwent-podciagniecia-v1";
  // Rozrzucona kolejność jak w kartonowym kalendarzu; stała, żeby okienka nie skakały.
  const ORDER = [14, 3, 21, 8, 1, 17, 11, 24, 6, 19, 2, 13, 9, 22, 5, 16, 12, 4, 20, 7, 23, 10, 15, 18];

  const plan = buildPlan();
  const PUSH_TOTAL = plan.reduce((s, d) => s + d.push, 0);

  const $ = (id) => document.getElementById(id);
  const board = $("board");
  const dialog = $("day-dialog");
  const doors = new Map();
  let openDay = 0;
  let done = new Set(loadDays());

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

  function showStorageError(text) {
    const el = $("storage-error");
    el.textContent = text;
    el.hidden = false;
  }

  function loadDays() {
    let raw;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch {
      showStorageError("Ta przeglądarka nie pozwala zapisywać danych (np. tryb prywatny). Odhaczenia znikną po zamknięciu strony.");
      return [];
    }
    if (!raw) return [];
    try {
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) throw new Error("not an array");
      return arr.filter((d) => Number.isInteger(d) && d >= 1 && d <= DAYS);
    } catch {
      showStorageError("Zapisany postęp był uszkodzony i nie dało się go odczytać. Jeśli masz kod z innego urządzenia, wklej go niżej.");
      return [];
    }
  }

  function saveDays() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(sortedDays()));
    } catch {
      showStorageError("Nie udało się zapisać postępu w tej przeglądarce. Skopiuj kod niżej, żeby go nie stracić.");
    }
  }

  const sortedDays = () => [...done].sort((a, b) => a - b);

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

    const code = sortedDays().join(",");
    $("export-code").value = code;
    $("copy-btn").disabled = code === "";

    renderToday(t);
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

    $("dlg-title").textContent = `${openDay} grudnia`;
    $("dlg-pull").textContent = p.pull;
    $("dlg-pull-label").textContent = pullWord(p.pull);
    $("dlg-push").textContent = p.push;
    $("dlg-push-label").textContent = pushWord(p.push);
    $("dlg-sum").textContent = `Razem z poprzednimi dniami: ${p.pullSum} z ${PULL_TOTAL} podciągnięć i ${p.pushSum} z ${PUSH_TOTAL} pompek.`;

    if (locked && !isDone) {
      $("dlg-status").textContent = `To okienko otworzysz ${openDay} grudnia.`;
      toggle.hidden = true;
    } else {
      $("dlg-status").textContent = isDone ? "Zrobione." : "";
      toggle.hidden = false;
      toggle.textContent = isDone ? "Cofnij odhaczenie" : "Zrobione, odhacz";
      toggle.classList.toggle("btn-primary", !isDone);
    }
  }

  function toggleOpenDay() {
    if (isLocked(openDay, now()) && !done.has(openDay)) return;
    if (done.has(openDay)) done.delete(openDay);
    else done.add(openDay);
    saveDays();
    dialog.close();
    render();
  }

  async function copyCode() {
    const input = $("export-code");
    const status = $("copy-status");
    status.classList.remove("is-error");
    try {
      await navigator.clipboard.writeText(input.value);
      status.textContent = "Skopiowano. Wklej kod na drugim urządzeniu.";
    } catch {
      input.focus();
      input.select();
      status.textContent = "Kod jest zaznaczony, skopiuj go ręcznie.";
    }
  }

  function importCode(event) {
    event.preventDefault();
    const input = $("import-code");
    const status = $("import-status");
    const tokens = input.value.split(/[\s,;]+/).filter(Boolean);
    const fail = (msg) => {
      status.textContent = msg;
      status.classList.add("is-error");
      input.setAttribute("aria-invalid", "true");
      input.focus();
    };

    if (tokens.length === 0) return fail("Wklej najpierw kod, np. 1,2,3.");
    const bad = tokens.find((tok) => !/^\d+$/.test(tok) || +tok < 1 || +tok > DAYS);
    if (bad !== undefined) return fail(`Nie rozpoznaję „${bad}”. Kod to numery dni od 1 do ${DAYS} oddzielone przecinkami.`);

    const t = now();
    const days = [...new Set(tokens.map(Number))];
    const skipped = days.filter((d) => isLocked(d, t) && !done.has(d));
    const before = done.size;
    for (const d of days) if (!skipped.includes(d)) done.add(d);
    const added = done.size - before;
    saveDays();
    render();
    input.value = "";
    input.removeAttribute("aria-invalid");
    status.classList.remove("is-error");
    const skipNote = skipped.length ? ` Pominięte, bo jeszcze zamknięte: ${skipped.sort((a, b) => a - b).join(", ")}.` : "";
    status.textContent = (added
      ? `Dodano ${added} ${plural(added, "dzień", "dni", "dni")}. Masz teraz ${done.size} z ${DAYS}.`
      : "Nic nowego do dodania.") + skipNote;
  }

  function resetAll() {
    if (!confirm("Usunąć cały zapisany postęp z tej przeglądarki?")) return;
    done = new Set();
    saveDays();
    render();
    $("import-status").textContent = "";
    $("copy-status").textContent = "Postęp wyczyszczony.";
  }

  $("pull-total").textContent = PULL_TOTAL;
  $("push-total").textContent = PUSH_TOTAL;
  $("pull-bar").max = PULL_TOTAL;
  $("push-bar").max = PUSH_TOTAL;

  buildBoard();
  render();
  // Bez animacji przy pierwszym wczytaniu: już odhaczone okienka mają być po prostu otwarte.
  requestAnimationFrame(() => requestAnimationFrame(() => board.classList.add("animate")));

  $("today-btn").addEventListener("click", () => openDialog(now().date));
  $("dlg-toggle").addEventListener("click", toggleOpenDay);
  $("dlg-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
  $("copy-btn").addEventListener("click", copyCode);
  $("import-form").addEventListener("submit", importCode);
  $("reset-btn").addEventListener("click", resetAll);
  // Telefon często wraca do karty następnego dnia: odśwież blokady i "dziś".
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) render();
  });
})();
