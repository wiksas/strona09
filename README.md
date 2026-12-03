# Kalendarz adwentowy: 1000 podciągnięć i 3000 pompek

24 okienka, od 1 do 24 grudnia. Dzień 1: 3 podciągnięcia i 10 pompek, dzień 2: 6 i 20, dzień 3: 10 i 30, i tak dalej, aż do 1000 podciągnięć i 3000 pompek.

- Pompki: numer dnia × 10.
- Podciągnięcia: rosną o 3, 3, 4 (3, 6, 10, 13, 16, 20…); dni 17–24 mają po jednym więcej, żeby suma wyszła 1000.
- W grudniu da się odhaczyć tylko dzisiejsze i wcześniejsze okienka. Poza grudniem wszystkie są odblokowane.
- Postęp zapisuje się na GitHubie: plik `postep.json` w gałęzi `postep` tego repozytorium. Każde urządzenie widzi ten sam stan.
- Żeby odhaczać na danym urządzeniu, wklej raz token GitHub (fine-grained, tylko repozytorium `strona09`, uprawnienie **Contents: Read and write**). Instrukcja jest na stronie w sekcji „Zapis na GitHubie”. Token zostaje tylko w przeglądarce tego urządzenia.

## Publikacja na GitHub Pages

1. Wypchnij pliki na gałąź `main`.
2. W repozytorium: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, gałąź `main`, folder `/ (root)`.
3. Po minucie strona działa pod `https://<użytkownik>.github.io/<repozytorium>/`.
