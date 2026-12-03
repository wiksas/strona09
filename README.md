# Kalendarz adwentowy: 1000 podciągnięć i 3000 pompek

24 okienka, od 1 do 24 grudnia. Dzień 1: 3 podciągnięcia i 10 pompek, dzień 2: 6 i 20, dzień 3: 10 i 30, i tak dalej, aż do 1000 podciągnięć i 3000 pompek.

- Pompki: numer dnia × 10.
- Podciągnięcia: rosną o 3, 3, 4 (3, 6, 10, 13, 16, 20…); dni 17–24 mają po jednym więcej, żeby suma wyszła 1000.
- W grudniu da się odhaczyć tylko dzisiejsze i wcześniejsze okienka. Poza grudniem wszystkie są odblokowane.
- Postęp zapisuje się bez logowania na darmowym serwerze [restful-api.dev](https://restful-api.dev/) (publiczny obiekt, adres w `app.js`, stała `STORE_URL`). Każde urządzenie widzi ten sam stan.
- Limit serwera: 50 zapytań dziennie z jednego urządzenia. Wejście na stronę to 1 zapytanie, odhaczenie 2.

## Publikacja na GitHub Pages

1. Wypchnij pliki na gałąź `main`.
2. W repozytorium: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, gałąź `main`, folder `/ (root)`.
3. Po minucie strona działa pod `https://<użytkownik>.github.io/<repozytorium>/`.
