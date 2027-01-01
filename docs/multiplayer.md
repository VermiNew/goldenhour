---
description: Plan pełnego trybu dla kilku osób w Goldenhour — pokoje z linkiem, serwer na desktopie Michała, co i jak często się wysyła, głos, zgoda na dotyk, bezpieczeństwo i kolejne kroki. Czytać przed pisaniem czegokolwiek sieciowego.
---

# Razem w ogrodzie: plan trybu dla kilku osób

Stan na 1.01.2027: kroki 1 i 2 są zrobione (serwer, pokoje, widzimy się); reszta przed nami. Ten plan mówi, jak z tego zrobić
miejsce, w którym spotykają się dwie albo trzy osoby z różnych miast, i w jakiej kolejności to budować.
Podstawy są w [vision.md](vision.md) (sekcja „Multiplayer i głos”); tutaj szczegóły.

## Jak to wygląda dla koleżanek (cel)

1. Michał wysyła link, np. `https://goldenhour.<tailnet>.ts.net/#pokoj=Kq3…`.
2. Klik: ogród się wczytuje. „Jak masz na imię?”, wybór postaci i kolorów.
3. Prośba o mikrofon z prostym wyjaśnieniem; test mikrofonu (pasek reaguje na głos).
4. Są w ogrodzie obok siebie. Po lewej panel z osobami, nad głowami imiona.
5. Następnym razem ten sam link prowadzi do tego samego ogrodu: imię i postać są zapamiętane.

Nic do instalowania, żadnych kont ani haseł.

## Pokoje

- **Pokój** to jeden ogród z osobami w środku. Ma nazwę (np. „Nasz ogród”), link z tajnym
  kluczem i limit osób wybierany przy tworzeniu: **od 2 do 16** (domyślnie 3).
- **Założyciel pokoju** (ten, kto go stworzył) zmienia porę dnia i pogodę dla wszystkich; pozostali
  widzą panel `T` tylko do podglądu.
- **Stały link**: pokój zostaje na serwerze także po wyjściu wszystkich (zapisany w pliku
  JSON w `%LOCALAPPDATA%\VermiNew\Goldenhour`), więc ten sam link działa jutro i za miesiąc.
  Razem z pokojem zapisują się pora dnia i pogoda.
- **Klucz w linku** ma 128 losowych bitów (22 znaki base64url). Jest za znakiem `#`, więc przeglądarka
  nie wysyła go w adresie strony ani w nagłówku Referer: trafia tylko do naszego serwera,
  w pierwszej wiadomości po połączeniu.
- **Kto tworzy pokoje**: każdy, kto wejdzie na adres serwera (Michał uruchamia serwer i tunel pinggy
  i wysyła adres). Kto stworzy pokój, jest jego założycielem. Później: zmiana linku (stary przestaje
  działać), zmiana limitu, usunięcie pokoju, wyproszenie kogoś.
- **Założyciel bez kont**: przy tworzeniu pokoju jego przeglądarka dostaje tajny token założyciela
  (serwer trzyma tylko jego skrót SHA-256). Na drugi komputer przenosi go „Twój link założyciela”
  w oknie pokoju (`#pokoj=…&zalozyciel=…`; token znika z paska adresu zaraz po otwarciu).
- **Adres serwera się zmienia** (darmowy pinggy daje nowy przy każdym tunelu), klucz pokoju nie:
  przeglądarka pamięta pokoje, w których była (`goldenhour.rooms` w localStorage), i pokazuje je
  w części „Razem” na ekranie startowym razem z liczbą osób w środku.
- **Bez serwera** gra działa jak dziś, w pojedynkę (np. z GitHub Pages albo z `npm run dev`).

## Serwer

- W tym samym repo, folder `server/`: Node 22.18+ (uruchamia TypeScript bez budowania), `ws`
  (WebSocket, MIT) i zwykły serwer plików dla zbudowanej gry (`dist/`, z kompresją gzip). Jeden proces,
  jeden port (domyślnie 6610). `server/rooms.ts`: zapisane pokoje; `server/hub.ts`: kto jest w którym
  pokoju i przekazywanie ruchu; `src/net/protocol.ts`: wspólny opis wiadomości dla gry i serwera.
- Uruchamianie na desktopie Michała: `pwsh scripts/serve.ps1` (build i start). Dane w
  `%LOCALAPPDATA%\VermiNew\Goldenhour\rooms.json`.
- Na zewnątrz przez **pinggy** (`ssh -p 443 -R0:127.0.0.1:6610 free.pinggy.io`), jak „Serwer gry” w CutWave.
  Tailscale Funnel (stały adres) zostaje jako możliwość na później; serwer przyjmuje oba.
- Serwer jest **przekaźnikiem**: każdy gracz sam liczy swoją postać i wysyła jej stan, serwer
  rozsyła go pozostałym w pokoju. To zwykła gra w gronie przyjaciół, nie turniej: nie trzeba
  sprawdzać fizyki po stronie serwera, a opóźnienie jest najmniejsze. Serwer pilnuje za to granic
  (rozmiary, częstotliwość, poprawność danych), żeby zepsuty albo złośliwy klient nie wywrócił innym gry.

## Co się wysyła i jak często

| Co | Jak często | Rozmiar | Uwagi |
| --- | --- | --- | --- |
| Ruch postaci: pozycja, kierunek, prędkość, wysokość skoku, postawa (stoi, siada, siedzi, wstaje) | 15 razy na sekundę | ok. 24 B (binarnie) | odbiorca rysuje z opóźnieniem ok. 100 ms i płynnie wygładza między paczkami |
| Zdarzenia: gest, pomachanie, skok, usiadł na ławce nr N | gdy się dzieją | kilkadziesiąt B (JSON) | pewne dostarczenie (ta sama kolejka co reszta) |
| Wygląd: postać, kolory ubrań, imię | przy wejściu i zmianie | JSON | serwer czyści imię jak gra (`cleanName`) |
| Pora dnia i pogoda pokoju | przy zmianie | JSON | zmienia tylko założyciel pokoju (serwer odrzuca od innych), wszyscy widzą to samo, przejście jak dziś (kilka sekund) |
| Poza ciała z kamerki (później) | 15–20 razy na sekundę | ok. 150–250 B | tylko obroty kości górnej połowy ciała i kilka wartości mimiki, nigdy obraz z kamerki |

Dla trzech osób to kilka kilobajtów na sekundę, dla szesnastu kilkadziesiąt: Funnel to udźwignie bez problemu.

**Przy 16 osobach** liczy się też grafika: każda cudza postać to ok. 1 MB do wczytania i animacja
szkieletu w każdej klatce. Dalsze postacie (ponad ok. 25 m) liczą animację rzadziej, a bardzo dalekie
mają prostszą wersję; test wydajności dostanie scenę z pełnym pokojem.

**Wygładzanie**: każda cudza postać jest rysowana ok. 100 ms „w przeszłości”, między dwoma ostatnimi
paczkami; animacje (chód, bieg, siadanie) liczy odbiorca sam z prędkości i postawy, tak jak dla Twojej
postaci, więc kroki są równie płynne. Gdy paczka się spóźni, postać idzie dalej tym samym krokiem przez
chwilę, zamiast stanąć.

## Głos

- **WebRTC bezpośrednio** między graczami, każdy z każdym, sygnalizacja przez nasz serwer.
  STUN publiczny do ustalenia adresów. Tak jest dobrze do ok. 5–6 osób.
- **Większe pokoje (do 16)**: każdy z każdym to już 15 połączeń i 15 wysyłek własnego głosu na osobę,
  za dużo dla domowego internetu. Wtedy każdy wysyła swój głos raz, do serwera na desktopie Michała,
  a serwer rozsyła go dalej (jak małe SFU). Przy głosie przestrzennym serwer może pomijać osoby,
  których i tak nie słychać (daleko w ogrodzie).
- Gdy bezpośrednie połączenie się nie uda (niektóre routery, internet z telefonu): **głos przez nasz serwer**,
  kodowany w Opus (WebCodecs), w małych paczkach przez ten sam WebSocket. Tak jak w CutWave, tylko lepsza jakość.
- **Głos przestrzenny**: ciszej z daleka, z kierunku postaci (Web Audio, PannerNode). Przełącznik
  „zawsze słychać wszystkich jednakowo”.
- **Usta** ruszają się w rytm głosu (głośność), także bez kamerki.
- **Panel po lewej, na środku wysokości**, w duchu Discorda: portret, imię, poświata przy mówieniu,
  wyciszenie mikrofonu i słuchawek, głośność każdej osoby osobno.

## Dotyk za zgodą

Głaskanie po głowie, przytulanie, trzymanie za rękę (także w marszu), piątka, siadanie na kolanach:

1. Podchodzisz do kogoś; pojawia się podpowiedź, np. „`F` przytul”.
2. Druga osoba widzi prośbę („Michał chce Cię przytulić”) i przyjmuje klawiszem albo kliknięciem.
   Bez odpowiedzi prośba znika po kilku sekundach. Można włączyć „zawsze zgadzaj się na … od tej osoby”.
3. Obie postacie ustawiają się względem siebie i grają ruch razem (ręce trafiają w ramiona, głowę,
   dłoń dzięki IK).
4. Każda strona może przerwać w dowolnej chwili (ruch albo `Esc`).

## Bezpieczeństwo

- Klucze pokoi losowe (`crypto.randomBytes(16)`), porównywane w stałym czasie; nigdy w logach.
- Limity: rozmiar wiadomości, liczba wiadomości na sekundę, limit osób w pokoju, limit pokoi.
- Każda liczba od klienta sprawdzana (zakresy, NaN), tekst czyszczony; nic od klienta nie trafia do HTML
  bez ucieczki znaków (imiona wstawiamy przez `textContent`, jak dziś).
- Nagłówek `Origin` sprawdzany przy połączeniu WebSocket.
- Żadnych sekretów w repo; klucz gospodarza tylko lokalnie.

## Kolejność prac

1. ✅ **Serwer i pokoje**: `server/`, tworzenie pokoju, dołączanie z linku, lista osób po lewej,
   wejścia i wyjścia, powrót do pokoju po zerwanym połączeniu. Testy `tests/hub.test.ts`.
2. ✅ **Widzimy się**: ruch cudzych postaci z wygładzaniem, imiona nad głowami, gesty, skoki, siadanie,
   wspólna pora dnia i pogoda (zmienia założyciel). Sprawdzone dwiema przeglądarkami bez okna.
3. ✅ **Menu**: „Razem” na ekranie startowym (zaproszenie na górze, znane pokoje, „Stwórz pokój”),
   „Pokój i zaproszenie” w menu `Esc`, krótkie informacje „… przychodzi do ogrodu”.
4. **Głos i panel po lewej**.
5. **Dotyk za zgodą**.
6. **Kamerka**: poza górnej połowy ciała i twarz (MediaPipe `@mediapipe/tasks-vision` 0.10.35, jak w CutWave,
   w Web Workerze na procesorze).

## Decyzje Michała (1.01.2027)

- Limit osób wybierany przy tworzeniu pokoju: od 2 do 16.
- Porę dnia i pogodę zmienia założyciel pokoju.
- Link jest stały: ten sam na zawsze (dopóki założyciel go nie zmieni).
