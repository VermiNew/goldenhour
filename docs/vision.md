---
description: Wizja i założenia Goldenhour — gry do spotkań na odległość: czego Michał chce, podjęte decyzje, jak to zbudujemy, skąd weźmiemy assety i na jakich licencjach, etapy pracy. Czytać przed każdą większą decyzją.
---

# Goldenhour — wizja i założenia (wersja 0.2)

Repozytorium: `VermiNew/goldenhour`.

## Decyzje (1.01.2027)

| Temat | Decyzja |
| --- | --- |
| Nazwa | **Goldenhour** (po angielsku, jak CutWave) |
| Pora dnia | złota godzina późnym latem; później dochodzi wieczór z lampionami |
| Świat | ogród-park z naszego klimatu: alejki, klomby, ławki, staw z altanką, ścieżka do lasku i na wzgórze z widokiem |
| Kamera | trzecia osoba, klawisz `V` przełącza na pierwszą |
| Postacie | gotowe postacie + kolory; wybór po porównaniu obrazów |
| Serwer | desktop Michała; tunel: **Tailscale Funnel** (darmowy, stały adres, bez limitu czasu), pinggy jako zapas |
| Dołączanie | link w przeglądarce, później aplikacja desktopowa |
| Kamerka | opcjonalna; bez niej gra ma być w pełni przyjemna |
| Interakcje | głaskanie po głowie, przytulanie, trzymanie za rękę (także spacer), piątka, siadanie na kolanach |
| Muzyka | odgłosy natury zawsze; muzyka Michała w menu; cicha muzyka w ogrodzie do włączenia w ustawieniach (domyślnie wyłączona) |

## Po co to jest

Żeby móc „spotkać się” z kimś, kto jest setki kilometrów dalej, i poczuć, że jesteśmy
w tym samym miejscu: usiąść obok siebie na ławce, pogadać, pochodzić, pogłaskać po głowie.
To nie jest gra o wygrywaniu. Liczy się obecność drugiej osoby.

## Czego ma nie być

- Nic nie krzyczy: żadnych neonów, migających powiadomień, jaskrawych przycisków, głośnych dźwięków interfejsu.
- Żadnego wrażenia „zrobione przez AI w 5 minut”: domyślnego wyglądu Three.js, przypadkowych darmowych modeli, które do siebie nie pasują, ani ogólnikowych tekstów.
- Żadnych surowych elementów przeglądarki: każdy suwak, przełącznik, lista, pole i pasek przewijania ma własny wygląd.
- Żadnych animacji interfejsu opartych na `transform` (podskoki przy najechaniu, powiększanie, obracanie, „wjeżdżanie” kart). Stan zmienia się kolorem i przezroczystością, spokojnie (ok. 150–250 ms).
- Nic, co wymaga od koleżanek technicznej wiedzy.
- Nic na styk: ma działać stabilnie, z zapasem, bez nerwów.

## Lekcje z CutWave (obowiązują od pierwszego commita)

- Żadnych ozdobnych animacji CSS (kaskadowe wjazdy, „oddychające” przyciski, podskakujące liczby, pierścienie).
  Intro, menu i tła to **prawdziwa scena gry**.
- Czytelność przede wszystkim: tekst min. 14 px, zwykły krój do małych napisów, kontrast; Michał ma wrażliwe oczy.
- Poświata (bloom) domyślnie delikatna; za mocna prześwietla obraz.
- Żadnych dudniących basów w dźwiękach interfejsu.
- Przytulanie pokazywane przez ramię drugiej postaci, nigdy twarzą prosto w kamerę z bliska.
- Postacie chodzą nogami (IK stóp), dłonie naprawdę chwytają; nic nie sunie po ziemi.
- Shadery, tekstury i efekty przygotowują się na ekranie ładowania; jakość nie skacze po starcie.
- Każda opcja w ustawieniach ma swój reset ↺; cała gra działa z klawiatury i pada.
- MediaPipe zostaje na `@mediapipe/tasks-vision` 0.10.35: nowsze wersje wysyłają statystyki do Google.
- Teksty dla gracza w wersji desktopowej mówią „okno”, nie „karta”.

## Bazowe wymagania (przejęte z CutWave)

- Three.js + TypeScript + Vite, serwer Node (Express + WebSocket), testy i `npm run verify` przed każdym commitem.
- Wydajność: maksymalne ustawienia na i5-4590 + GTX 1050 Ti + 16 GB RAM; grywalnie na laptopie ze zintegrowaną grafiką (Intel UHD w IdeaPadzie).
- MediaPipe na GPU.
- Wersja desktopowa w Electronie (po wersji przeglądarkowej).
- PL i EN, bez polglish. Kod, nazwy plików i komentarze po angielsku; wszystko, co widzi gracz, po polsku.
- Rejestr assetów i licencji jak `docs/assets-and-licenses.md` w CutWave.
- Dane aplikacji desktopowej w `%LOCALAPPDATA%\VermiNew\<Nazwa>`.
- Commity bezpośrednio na `main`, autor: VermiNew <werminew@gmail.com>, z dopiskiem `Proudly cooperated with Claude`.

## Jak to ma wyglądać

**Kierunek: realizm gier z lat 2016–2018, zrobiony technikami z 2027**, na komputer, który nie kosztuje 10 tysięcy.
Ciepło, spokojnie, miękkie światło.

Techniki, które dają ten efekt:

- materiały PBR (kolor, normal, roughness, AO) na wszystkim,
- niebo i oświetlenie z HDRI, do tego słońce z miękkimi cieniami kaskadowymi,
- okluzja otoczenia (GTAO), delikatny bloom, tone mapping AgX/ACES, lekka korekcja koloru (LUT),
- lekka mgła w oddali i światło prześwitujące przez liście,
- trawa z instancji, kołysząca się na wietrze i uginająca pod stopami,
- drzewa proceduralne z kilkoma poziomami szczegółów (LOD),
- antyaliasing (SMAA albo TAA w zależności od presetu).

Renderer: **WebGL2** (`WebGLRenderer` z Three.js). Działa u każdego w Chrome, Edge, Firefoksie i w Electronie,
także na starszych sterownikach, a wszystkie efekty z listy wyżej mają w nim sprawdzone, lekkie odpowiedniki.
WebGPU rozważymy później jako dodatek dla najwyższego presetu, nie jako podstawę.

### Ustawienia grafiki (jak w zwykłych grach)

Presety: **Niskie / Średnie / Wysokie / Ultra / Własne** oraz automatyczny wybór przy pierwszym uruchomieniu (krótki test wydajności).

W „Własnych”: rozdzielczość renderowania, jakość cieni, okluzja otoczenia, antyaliasing, bloom, gęstość trawy,
zasięg widzenia, jakość roślin, jakość tekstur, odbicia, limit FPS, synchronizacja pionowa, pole widzenia (FOV),
rozmycie ruchu (domyślnie wyłączone).

Dźwięk: głośność ogólna, głosy, otoczenie, muzyka; wybór mikrofonu i słuchawek; głośność każdej osoby osobno.

## Świat

Jeden świat na start: **ogród-park z naszego klimatu o złotej godzinie późnym latem**, plus mała mapa do zwiedzania.

Układ, żeby było co odkrywać, ale żeby nikt się nie zgubił:

- środek: ogród z alejkami, klombami i kilkoma ławkami w różnych miejscach (w słońcu, w cieniu drzewa, przy wodzie),
- mały staw albo fontanna, bo woda i jej dźwięk bardzo uspokajają,
- ścieżka do lasku albo na małe wzgórze z widokiem,
- kilka „zakątków” na dwie–trzy osoby: altanka, huśtawka, miejsce przy ognisku,
- żywe tło: ptaki, motyle, liście na wietrze, odgłosy natury.

## Postacie

**Gotowe postacie + kolory.** Każdy wybiera postać z kilku dopracowanych i dobiera kolory
(włosy, ubrania; tam, gdzie model na to pozwala, także fryzurę). Żadnych suwaków twarzy.

Kierunek: postacie, które zrobią „WOW”, a jednocześnie dobrze znoszą śledzenie z kamerki.
Zanim wybierzemy, zrobię **porównanie**: te same kandydatki i ci sami kandydaci w tym samym ogrodzie i tym samym świetle.
Michał wybiera na podstawie obrazów, nie opisów.

Kandydaci (szczegóły licencji niżej):

1. **Microsoft Rocketbox**: realistyczni ludzie (ok. 40 dorosłych), profesjonalny rig, wersje z mimiką twarzy,
   kilkaset animacji z motion capture (oddychanie, rozglądanie się, siadanie na krześle, siedzenie, machanie, śmiech, rozmowa).
   Najbliżej „gier 2016–2018”. Minus: modele mają już kilka lat, trzeba dopracować materiały skóry i włosów.
2. **Quaternius Universal Base Characters**: stylizowane, czyste, 20 fryzur, łatwe kolory.
   Bardzo spójne, ale bardziej „growe” niż realistyczne.
3. **MakeHuman / MPFB 2** (Blender): postacie generowane samodzielnie, realistyczne proporcje, ubrania z biblioteki.
   Dużo pracy w Blenderze, ale pełna kontrola nad wyglądem.

## Ruch i zachowanie postaci (najważniejsze dla „bycia tam”)

- **Chodzenie**: prawdziwe nagrania motion capture (100STYLE, styl neutralny: chód, bieg, kroki w bok, tył,
  przejścia), płynne mieszanie kierunków, naturalne zatrzymywanie i ruszanie, obroty w miejscu (Rocketbox).
- **Stopy na ziemi**: odwrotna kinematyka (IK) nóg, żeby stopy nie „pływały” na krawężnikach i pagórkach.
- **Bezczynność**: postać oddycha, czasem przestąpi z nogi na nogę, rozejrzy się, poprawi włosy. Nigdy nie stoi jak manekin.
- **Spojrzenie**: głowa i oczy naturalnie kierują się na osobę, która mówi.
- **Mówienie**: usta ruszają się w rytm głosu, także bez kamerki.
- **Kamerka (opcjonalna)**: gdy gracz się zatrzyma, górna połowa ciała i twarz podążają za nim
  (MediaPipe: postura, dłonie, 52 parametry mimiki). Nogi zostają w spokojnej pozie. Wygładzanie bez opóźnień,
  które czuć. Po ruszeniu klawiszami postać płynnie wraca do animacji.
- **Siadanie**: podchodzisz do ławki, klawisz, postać naturalnie siada (Rocketbox: siadanie, siedzenie, wstawanie).
- **Interakcje**: pogłaskanie po głowie, przytulenie, trzymanie za rękę, przybicie piątki.
  Z kamerką: Twoją ręką. Bez kamerki: klawiszem, a dłoń trafia we właściwe miejsce dzięki IK.
  Druga postać reaguje (przymyka oczy, lekko przechyla głowę). Każda interakcja z drugą osobą wymaga jej zgody
  (może ją jednym ustawieniem wyłączyć).
- **Siadanie na kolanach**: gdy ktoś siedzi na ławce, druga osoba może (za zgodą) usiąść mu na kolanach;
  obie postacie dopasowują pozę, ręce mogą objąć. Ciepło i niewinnie.

## Multiplayer i głos

- Domyślnie **3 miejsca**: Michał i dwie koleżanki.
- Serwer: **desktop Michała** wystawiony przez **Tailscale Funnel**: darmowy w planie osobistym, stały adres
  `https://<komputer>.<tailnet>.ts.net`, bez limitu czasu. Koleżanki nie instalują niczego, to zwykły link.
  Funnel ma nieujawnione limity przepustowości, ale nasz ruch jest mały (ruch postaci; głos idzie zwykle bezpośrednio
  między graczami). Pinggy zostaje jako zapas, tak jak „Serwer gry” w CutWave.
- Dołączanie: **link w przeglądarce** (zero instalacji), później aplikacja desktopowa.
- Pokój chroniony niezgadywalnym tokenem w linku. Bez kont.
- Synchronizacja: pozycje, kierunek, stan animacji i (jeśli ktoś ma kamerkę) skompresowana poza ciała i mimika,
  kilkanaście razy na sekundę, z interpolacją po stronie odbiorcy. Nigdy obraz z kamerki.
- **Głos**: WebRTC bezpośrednio między graczami (STUN), a gdy się nie da (router, sieć komórkowa),
  przez serwer gry, jak w CutWave. Do rozważenia lepsza jakość zapasowego kanału (Opus zamiast mu-law).
- Głos przestrzenny w świecie (ciszej z daleka) z możliwością przełączenia na „zawsze słychać wszystkich”.
- **Panel po lewej, na środku wysokości**, w duchu Discorda: awatar (portret wyrenderowany z modelu), imię,
  spokojna poświata, gdy ktoś mówi, ikony wyciszenia mikrofonu i słuchawek, głośność każdej osoby.
  Nie zasłania świata; gdy nikt nie mówi, lekko przygasa.

## Wejście do gry dla osób nietechnicznych

1. Klik w link.
2. „Jak masz na imię?”
3. Wybór postaci i kolorów (podgląd w ogrodzie).
4. Prośba o mikrofon z prostym wyjaśnieniem; kamera jako osobne, opcjonalne pytanie.
5. Test mikrofonu: pasek reaguje na głos.
6. Jesteś w ogrodzie obok reszty.

Krótka, niezobowiązująca podpowiedź sterowania na początku, potem znika. Zapamiętane ustawienia przy kolejnym wejściu.

## Assety i licencje (sprawdzone 1.01.2027)

Zasada: do repozytorium trafia tylko to, co wolno **rozpowszechniać** (repo jest publiczne).
Wszystko jest wpisane do rejestru z linkiem, autorem, licencją i listą zmian. To nie jest opinia prawna,
ale każda pozycja ma źródło, które można sprawdzić.

| Źródło | Co bierzemy | Licencja | Uwagi |
| --- | --- | --- | --- |
| [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) | postacie, mimika, animacje (oddychanie, siadanie, gesty, machanie), zwierzęta (np. wróbel, kaczki) | MIT | trzeba dołączyć tekst licencji MIT; repo jest zarchiwizowane (tylko do odczytu), więc nic się w nim już nie zmieni |
| [100STYLE](https://ianxmason.github.io/100style) (Zenodo) | nagrania chodu i biegu z motion capture | CC BY 4.0 | wymagane podanie autorów (napisy i rejestr) |
| [Quaternius: Universal Animation Library 1 i 2](https://quaternius.com/packs/universalanimationlibrary.html) | animacje uzupełniające | CC0 | bez obowiązków |
| [Quaternius: Universal Base Characters](https://quaternius.com/packs/universalbasecharacters.html) | kandydat na postacie | CC0 | bez obowiązków |
| [MakeHuman / MPFB 2](https://static.makehumancommunity.org/about/license.html) | kandydat na postacie | eksport i assety bazowe CC0 | ubrania od społeczności mają własne licencje (część CC BY): sprawdzać każdą |
| [Poly Haven](https://polyhaven.com) | HDRI nieba, tekstury (ścieżki, żwir, kora, ziemia), ławki (`painted_wooden_bench`, `wooden_picnic_table`), krzewy, kwiaty, kamienie, latarnie, donice | CC0 | modele roślin są bardzo szczegółowe: zmniejszamy je i robimy LOD-y |
| [EZ-Tree](https://github.com/dgreenheck/ez-tree) | drzewa generowane proceduralnie | MIT | tekst licencji do dołączenia |
| [CMU Motion Capture](http://mocap.cs.cmu.edu/) | ewentualnie pojedyncze ruchy, których brakuje | darmowe, także w produktach komercyjnych, ale nie wolno sprzedawać samych danych | tylko jeśli coś będzie naprawdę potrzebne |

Czego **nie** bierzemy:

- **Mixamo**: wolno używać w grach, ale rozpowszechnianie surowych plików postaci i animacji
  (a publiczne repo to właśnie takie rozpowszechnianie) jest co najmniej niejasne.
- Zbiorów z licencją „tylko niekomercyjnie” (CC BY-NC, np. Bandai Namco, AMASS, LaFAN1):
  gdybyś kiedyś chciał grę wydać albo sprzedać, byłby problem.
- Modeli ze sklepów z licencją „royalty free” bez prawa do redystrybucji źródeł (CGTrader, Fab itp.).
  Gdyby jakiś był konieczny, trzymamy go poza publicznym repo.
- Postaci i elementów z cudzych gier (w tym z Overwatch).

## Etapy

Każdy etap kończy się wersją, którą odpalasz i oceniasz. Następny zaczynamy po Twoim „tak”.

1. **Fundament**: repo, struktura, CI, `verify`, rejestr licencji, narzędzia do przygotowania assetów
   (konwersja FBX → glTF, kompresja, LOD-y). README PL/EN, które nie wstydzi się w internecie.
2. **Ogród**: sam świat, światło, trawa, drzewa, ławki, woda, dźwięki otoczenia, presety grafiki.
   Cel: zrzut ekranu, na który mówisz „WOW”.
3. **Porównanie postaci** → wybór → **ruch**: chodzenie, zatrzymywanie, obroty, IK stóp, bezczynność,
   siadanie na ławce, kamera z trzeciej osoby.
4. **Razem**: serwer (wzorem CutWave), pokój z linkiem, 3 miejsca, synchronizacja ruchu, głos, panel po lewej.
   Pierwszy prawdziwy test z koleżankami.
5. **Kamerka i dotyk**: górna połowa ciała i twarz z kamerki, głaskanie, przytulanie, trzymanie za rękę,
   reakcje drugiej postaci.
6. **Szlif**: wejście dla osób nietechnicznych, pełne ustawienia, Twoja muzyka z FL Studio, aplikacja desktopowa,
   testy wydajności na 1050 Ti i integrze.

## Otwarte sprawy

- Nazwa „Golden Hour” jest popularna (kilka małych gier na itch.io i „Eternal Hour: Golden Hour” na Steamie).
  Do prywatnego repo to bez znaczenia; gdyby kiedyś gra miała trafić na Steam, warto wrócić do nazwy.
- Wybór postaci po porównaniu (etap 3).
