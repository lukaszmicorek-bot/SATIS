# SATIS

Wspólna ewidencja aparatów, serwisu i zamówień, z dokumentami i cennikiem. Po zalogowaniu Aparaty i Serwis są pobierane w pierwszej kolejności. Można je przeglądać, zanim wczytają się pozostałe moduły. Zapis jest dostępny po potwierdzeniu danych potrzebnych do sprawdzenia powiązań i duplikatów. Awaria odczytu APD lub PCPR nie blokuje zapisu aparatów i dokumentów.

## Szybkie poprawki i publikacja

Ten katalog jest katalogiem roboczym Git dla SATIS. Edytuj pliki aplikacji tutaj; katalog `deploy-satis` nie jest już potrzebny do kopiowania zmian.

```sh
python3 scripts/release_satis.py check
python3 scripts/release_satis.py publish
```

`check` uruchamia testy i weryfikuje paczkę bez publikacji. `publish` dodatkowo nadaje wersję, buduje paczkę według ścisłej listy zasobów, tworzy commit i wysyła go na GitHub. GitHub Pages może pokazać zmianę z opóźnieniem. Skrypt wymaga lokalnych testów, narzędzi budowania i plików migracji; nie należy zastępować ich danymi produkcyjnymi. Kopie bazy, arkusze, eksporty i pozostałe pliki prywatne nie są dodawane do repozytorium.

Workflow `.github/workflows/quality.yml` uruchamia na GitHubie testy syntetyczne po każdej zmianie i dla pull requestów. Po zmianie na `main` sprawdza też sumy plików wydania i publikuje wyłącznie zasoby z manifestu, ale tylko gdy wszystkie kontrole przejdą. Aby publikacja była naprawdę blokowana przez testy, ustaw w GitHub `Settings` → `Pages` → `Build and deployment` → `Source` na **GitHub Actions**. Dopóki źródłem Pages pozostaje gałąź `main`, stary mechanizm może opublikować pliki mimo czerwonego wyniku testów. Do repozytorium trafia tylko wybrany zestaw testów na danych syntetycznych.

Formularze offline nie wymagają osobnego hasła. Zobacz [pierwsze włączenie, wydruki robocze i synchronizację](OFFLINE.md).

Zapisane online oferty, umowy, zamówienia i reklamacje są wspólne dla stanowisk. SATIS odbiera zmiany na bieżąco; w formularzach i Historii dodatkowo co minutę sprawdza, czy nie przegapił zmian. Aktualizacja historii nie zastępuje otwartego formularza. Dokument staje się widoczny na innych stanowiskach dopiero po potwierdzonym zapisie na serwerze.

W **PCPR → PCPR Żywiec** sekcja **Przed złożeniem wniosku** zapisuje wewnętrzną checklistę dokumentów i kontakt w sprawie skierowania. Wszystkie pięć potwierdzeń jest wymaganych do wydruku wypełnionego wniosku, także z listy. Checklista nie trafia do PDF i nie blokuje zapisu ani wydruku pustego wzoru. Do zapisywania checklisty potrzebny jest `supabase-mail-merge.sql` w wersji 10 lub nowszej, a do wyświetlania numerów zleceń NFZ w tabeli potrzebna jest wersja 11.

W obu polach numeru zlecenia wpisz identyfikator z dokumentu, bez PIN-u i PESEL-u. Zapis i wydruk sprawdzają format według [specyfikacji eZWM NFZ](https://www.nfz.gov.pl/download/gfx/nfz/pl/defaultstronaopisowa/1220/2/1/specyfikacja_identyfikatora_zlecenia.pdf). Szkic można zapisać bez numeru. Aplikacja nie sprawdza statusu ani istnienia zlecenia w NFZ.

Kolumna **Złożono wniosek** pozwala odnotować złożenie wniosku do PCPR bez otwierania formularza. Ptaszek zapisuje datę zaznaczenia według czasu w Polsce; odznaczenie usuwa datę. To ręczne oznaczenie, nie wysyłka wniosku. Status z datą jest wspólny dla SATIS i gabinetu i wymaga pliku `supabase-mail-merge.sql` w wersji 13 lub nowszej. Dotychczasowe oznaczenia bez daty pozostają bez daty.

Poprzedni roboczy widok listy obecności został zastąpiony przez Ewidencję. Plik `supabase-attendance.sql` pozostał wyłącznie jako ślad wcześniejszej migracji; nie uruchamiaj go dla nowej ewidencji i nie usuwaj istniejącej tabeli bez sprawdzenia danych.

## Ewidencja czasu pracy

Rozwijany **Grafik** pod wybraną osobą przechowuje tygodniowe godziny pracy i datę obowiązywania; zmienia go SATIS. Przy dacie wpisu zielony pasek oznacza zgodność z grafikiem, pomarańczowy spóźnienie, fioletowy dodatkowy czas ponad grafik. Możliwe są oba oznaczenia jednocześnie. Podpowiedź podaje godziny planowane i różnicę w minutach. Dzień niezakończony nie dostaje zielonego paska, a brak grafiku nie oznacza zgodności. Porównanie nie zastępuje zatwierdzenia nadgodzin przez SATIS. Zapisany wpis zachowuje przypisany grafik, także po zmianie przyszłych godzin pracy.

Osobna zakładka **Ewidencja** znajduje się obok Urlopu i pokazuje z jego rocznej listy tylko Oliwię, Justynę oraz Iwonę. Kalendarz oznacza weekendy i święta. Pole **Od** podpowiada godziny 07:00–11:00, a pole **Do** godziny 14:00–17:00; obie godziny można też wpisać ręcznie. Rano przycisk **Zapisz rozpoczęcie** tworzy otwarty wpis; przy wyjściu przycisk **Dokończ** pozwala zapisać godzinę końca w tym samym wpisie. Czas pracy (od–do, opcjonalnie drugi przedział) jest liczony w minutach, a nadgodziny wpisuje się oddzielnie. Gabinet otwiera własne wpisy po indywidualnym, sześciocyfrowym PIN-ie i może zapisać rozpoczęcie oraz zakończenie tylko bieżącego dnia. SATIS ustawia PIN-y, poprawia starsze wpisy i może usunąć wpis z bieżącej listy; operacja pozostaje w historii zmian. Można też zapisać tytuł dnia wolnego i rodzaj oraz wymiar nieobecności. Dane nie są automatycznie przepisywane z wniosków urlopowych.

Przed użyciem wykonaj kolejno `supabase-work-time.sql` oraz `supabase-work-time-pin.sql` w SQL Editor, po kopii zapasowej i teście na projekcie testowym. Samo opublikowanie plików strony nie tworzy funkcji PIN. Bez nich zapis gabinetu jest zablokowany i aplikacja pokaże komunikat. Bezpośredni dostęp do tabeli i historii zmian ma tylko SATIS; PIN-y są haszowane w bazie, a po pięciu błędnych próbach dostęp jest blokowany na 15 minut. To funkcja robocza: przed przyjęciem jej jako jedynej dokumentacji pracowniczej zweryfikuj z osobą prowadzącą kadry kompletność wpisów, sposób korekt, retencję i kopie zapasowe. Jeśli pojawią się nocna praca, dyżury lub zatrudnienie młodocianego, należy rozszerzyć ewidencję o te dane wymagane przez § 6 rozporządzenia.

## Supabase: wspólna baza przez internet

Supabase jest zalecanym trybem dla kilku użytkowników pracujących z różnych miejsc. Komputer główny nie musi być wtedy włączony. Każdy użytkownik loguje się własnym adresem e-mail i hasłem, a zmiany są synchronizowane automatycznie.

Ochronę przed sprzedażą wypożyczonego aparatu osobie innej niż wypożyczający włącz raz w SQL Editor plikiem `supabase-device-loan-sale-guard.sql`, po wdrożeniu wspólnej bazy. To oddzielna aktualizacja: samo wydanie aplikacji daje walidację w formularzu, ale dopiero SQL egzekwuje regułę przy równoczesnej pracy kilku stanowisk oraz przy imporcie. Plik nie modyfikuje zapisanych rekordów.

### Konfiguracja

Aktualizacja `20260908-267`: obowiązuje instrukcja `WDROZENIE-AUDYTU.md`.
Najpierw kopia i test odtworzenia, następnie komplet migracji oraz skoordynowana publikacja aplikacji.
Samo wykonanie podstawowego schematu nie wystarcza.

1. Utwórz projekt na [supabase.com](https://supabase.com/).
2. W `SQL Editor` wykonaj wymagane migracje w kolejności z `WDROZENIE-AUDYTU.md`, najpierw w projekcie testowym.
3. Dodaj konta logowania oraz uprawnienia w `app_authorized_users`. Prywatne urlopy wymagają przypisania imiennych kont do pracowników.
4. W `Project Settings` / `API` skopiuj:
   - `Project URL`,
   - klucz `Publishable key` albo starszy klucz `anon public`.
5. Wpisz je do pliku `supabase-config.js`:

```js
window.SUPABASE_CONFIG = {
  "url": "https://twoj-projekt.supabase.co",
  "publishableKey": "sb_publishable_..."
};
```

6. Zbuduj i zweryfikuj wydanie narzędziem `scripts/build_dist.py`. Publikuj wyłącznie zawartość wydania, nie cały katalog projektu.
7. Otwórz stronę i zaloguj się kontem utworzonym w kroku 3.

Rekordy Demo są logicznie oddzielone od Bazy, ale korzystają z tej samej zabezpieczonej tabeli Supabase. Zwykłe odświeżanie nie wykonuje zbiorczych korekt istniejących danych.

Nie wpisuj do `supabase-config.js` klucza `service_role`. Klucz publiczny nie zastępuje uprawnień: dostęp chronią wymagane polityki RLS oraz zabezpieczone funkcje zapisu. Brak wymaganej wersji zabezpieczeń blokuje uruchomienie nowej aplikacji.

### Pierwszy import danych

Po zalogowaniu użyj przycisku importu w odpowiednim zeszycie. Import zastępujący zmienia jego zawartość w transakcji. Najpierw wykonaj prywatną kopię zgodnie z `docs/deployment-backups.md`; eksport jednego widoku JSON/CSV nie jest pełną kopią wszystkich modułów i załączników.

Gdy pola w `supabase-config.js` pozostaną puste, aplikacja nadal działa w dotychczasowym trybie lokalnym albo przez `server.py`.

## Uruchomienie dla wielu użytkowników

Uruchom wspólny serwer na komputerze, na którym ma być zapisywana baza:

```text
python3 server.py --host 0.0.0.0 --port 5173
```

Z hasłem:

```text
python3 server.py --host 0.0.0.0 --port 5173 --user admin --password mocne-haslo
```

Na tym komputerze wejdź na:

```text
http://127.0.0.1:5173/
```

Inni użytkownicy w tej samej sieci wchodzą przez adres IP tego komputera, np.:

```text
http://192.168.1.25:5173/
```

Adres IP komputera można sprawdzić w ustawieniach sieci macOS albo poleceniem:

```text
ipconfig getifaddr en0
```

## Dostęp zdalny przez Cloudflare Tunnel

Cloudflare Tunnel pozwala pokazać zeszyt w internecie bez przekierowania portów na routerze. Cloudflare tworzy połączenie wychodzące z komputera z zeszytem do swojej sieci i kieruje ruch do lokalnego serwera.

### Szybki link testowy

1. Zainstaluj `cloudflared`.
2. Uruchom:

```text
ZESZYT_USER=admin ZESZYT_PASSWORD=mocne-haslo ./start-cloudflare-quick.sh
```

3. W terminalu pojawi się publiczny adres w domenie `trycloudflare.com`.
4. Udostępnij adres oraz login i hasło zaufanym osobom.

Ten tryb jest dobry na szybkie użycie i testy. Link może się zmienić po ponownym uruchomieniu tunelu.

### Stały adres pod domeną

Do stałego adresu, np. `https://zeszyt.twojadomena.pl`, potrzebujesz konta Cloudflare i domeny dodanej do Cloudflare.

1. W Cloudflare przejdź do `Zero Trust` / `Networks` / `Tunnels`.
2. Utwórz tunel, np. `zeszyt-aparatow`.
3. Dodaj aplikację/public hostname:
   - hostname: `zeszyt.twojadomena.pl`,
   - service: `http://localhost:5173`.
4. Na komputerze z zeszytem uruchom lokalny serwer:

```text
python3 server.py --host 0.0.0.0 --port 5173 --user admin --password mocne-haslo
```

5. Uruchom connector `cloudflared` zgodnie z komendą podaną w panelu Cloudflare.

Nie wystawiaj portu `5173` na routerze, jeżeli korzystasz z Cloudflare Tunnel.

## Inne opcje zdalne

Możesz też użyć Tailscale, ZeroTier albo firmowego VPN. Przekierowanie portu na routerze jest najmniej bezpieczną opcją i nie jest potrzebne przy Cloudflare Tunnel.

## Uruchomienie pojedyncze

Możesz też otworzyć `index.html` bez serwera, ale wtedy dane będą zapisane tylko w tej jednej przeglądarce.

## Funkcje

- dodawanie, edycja i usuwanie rekordów,
- osobny zeszyt serwisu i zamówień,
- wspólna baza dla kilku użytkowników w tej samej sieci,
- osobna zakładka z aktualną ilością aparatów na stanie,
- podpowiadanie nazwy aparatu na podstawie wcześniejszych rekordów,
- wyszukiwanie po nazwie, numerze seryjnym, kliencie, fakturze i uwagach,
- filtrowanie po typie: `NA STANIE`, `SPRZEDANY`, `REZERWACJA`, `ZWROT`,
- filtr FIFO: najstarsze pierwsze, `90+ dni`, `180+ dni`,
- kolor żółty dla rekordów starszych niż 90 dni i czerwony dla starszych niż 180 dni,
- sortowanie po kliknięciu nagłówka tabeli,
- eksport do CSV i JSON,
- import danych z JSON,
- drukowanie aktualnego widoku tabeli.

## Dane

Dane przy uruchomieniu przez `server.py` są zapisywane w `data/records.json` oraz `data/repair-records.json`. Eksport JSON jest dodatkową kopią zapasową bazy i można go później zaimportować.
