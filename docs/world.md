---
description: Projekt świata Goldenhour — ogród jako miejsce do bycia razem: wejście, zamknięcie, zakątki, życie, światło w ciągu dnia, dźwięk i budżet wydajności (GTX 1050, 3,5 GB VRAM). Czytać przed dodaniem czegokolwiek do świata.
---

# Świat Goldenhour

## Jedno zdanie

Ukryty ogród na skraju lasu, do którego przychodzi się nie po to, żeby coś zrobić,
tylko żeby być razem. Każde miejsce w nim ma zaproszenie: „usiądź tu ze mną”.

## Czego brakowało w pierwszej wersji

Pierwszy ogród był ładny na zrzucie, ale z wysokości wyglądał jak pole golfowe:
duży trawnik, kilka drzew i płaski horyzont. Brakowało trzech rzeczy.

- **Zamknięcia.** Spotkanie we dwoje potrzebuje poczucia „jesteśmy u siebie”. Otwarta
  równina daje odwrotne poczucie: jak na pustym boisku.
- **Miejsc.** Ławki stały przy alejce, ale żadna nie była *miejscem*, do którego chce się iść.
- **Życia.** Nic się nie ruszało poza trawą i liśćmi.

## Układ

```
                 las (pas drzew dookoła, ciemna zieleń i mgiełka)
        ┌──────────────────────────────────────────────────────────┐
        │  wzgórze z ławką         łąka z kwiatami      staw       │
        │  (zachód słońca)          i kocem            z altanką    │
        │        \                     |              i pomostem   │
        │   zagajnik z ogniskiem — trawnik z dębem i huśtawką      │
        │                              |                           │
        │                     rabaty, ławki, latarnie              │
        └──────────────── furtka w żywopłocie (wejście) ──────────┘
```

- **Wejście przez furtkę w żywopłocie.** Krótka alejka z latarniami i rabatami, a potem
  żywopłot się rozstępuje i widać cały ogród ze słońcem nad wzgórzem. To pierwsze
  ujęcie po wczytaniu gry i zdjęcie do README.
- **Las dookoła** zamyka horyzont: gęsty pas drzew w kilku planach, coraz bardziej
  zamglony. Nad nim tylko niebo. Nigdzie nie widać końca świata.
- **Trawnik z wielkim dębem w środku** to serce ogrodu. Wszystkie alejki do niego prowadzą.

## Zakątki (miejsca na dwoje lub troje)

| Miejsce | Co się tam robi | Kiedy jest najpiękniej |
| --- | --- | --- |
| Huśtawka na dębie | huśtać się we dwoje, jedna osoba może bujać drugą | złota godzina, światło przez liście |
| Ławka na wzgórzu | patrzeć na zachód słońca nad lasem | zachód, potem pierwsze gwiazdy |
| Altanka nad stawem | siedzieć w cieniu, rozmawiać | wieczór, latarenki pod dachem |
| Pomost | siedzieć z nogami nad wodą, patrzeć na odbicia | złota godzina: słońce w wodzie |
| Ognisko w zagajniku | siedzieć na pieńkach przy ogniu | wieczór i noc |
| Koc na łące | leżeć i patrzeć w chmury, potem w gwiazdy | każda pora |
| Mostek nad strumykiem | zatrzymać się na chwilę | rano, mgiełka nad wodą |

Każdy zakątek ma **miejsce do usiadnięcia dla dwóch osób obok siebie**: to warunek,
nie ozdoba. Przy siedzeniu kamera ustawia się sama, tak żeby obie postacie były w kadrze.

## Życie

- Ptaki: przelatują nad ogrodem, siadają na gałęziach, śpiewają rano i wieczorem.
- Motyle nad rabatami, ważki nad stawem, świetliki wieczorem przy trawie.
- Kaczki na stawie (Rocketbox ma modele kaczek), ryby robiące kręgi na wodzie.
- Nasiona mniszka i drobinki kurzu w smugach słońca, czasem spadający liść.
- Nic z tego nie jest głośne ani nachalne: życie jest w tle, nie w centrum uwagi.

## Światło w ciągu dnia

Na start jedna pora: **późne popołudnie pod koniec lata, złota godzina**. Potem wieczór.

- **Słońce nisko nad wzgórzem**, długie cienie, światło prześwitujące przez trawę i liście.
- **Smugi słońca** (god rays) między drzewami, kiedy patrzy się pod słońce.
- **Mgiełka zabarwiona od słońca:** w stronę słońca ciepła i złota, w przeciwną chłodniejsza, niebieskawa.
- **Odbicia w stawie:** drzewa, niebo, altanka. Zachodzące słońce zostawia na wodzie złotą ścieżkę.
- **Wieczór:** latarnie i latarenki w altance świecą ciepło, świetliki, niebo granatowe z pierwszymi gwiazdami.

## Dźwięk

Wiatr w liściach (głośniejszy przy drzewach), ptaki, woda przy stawie, trzaskające
ognisko przy zagajniku, kroki inne na żwirze i na trawie. Muzyka Michała w menu,
w ogrodzie cicho albo wcale (ustawienie).

## Budżet wydajności

Cel: preset **Wysokie płynnie na GTX 1050 Ti** (60 kl./s w 1080p), Ultra z zapasem na
mocniejszych kartach, **Niskie na grafice zintegrowanej Intela 13. generacji** (Iris Xe / UHD).

Gra to dopiero połowa: obok ma się zmieścić **śledzenie ciała z kamerki** (stoisz w pokoju,
postać robi to samo — głaszcze, przytula). Dlatego świat nie może zjadać całej klatki:

- **Świat: zwykła klatka do 10 ms, najgorsze 5% klatek do 13 ms** (`FRAME_BUDGET_MS` i
  `SPIKE_BUDGET_MS` w `src/render/benchmark.ts`), a w ruchu mniej niż 5% spóźnionych klatek.
  Przy 60 kl./s klatka ma 16,7 ms; reszta to zapas na kamerkę, głos i przeglądarkę. Test
  wydajności sprawdza to w siedmiu miejscach o różnych porach i pogodzie i poleca najwyższy
  preset, który się mieści.
- **Śledzenie (plan):** MediaPipe Pose (`@mediapipe/tasks-vision` 0.10.35, jak w CutWave)
  w Web Workerze, na procesorze (nie na karcie, która rysuje świat), 15–30 razy na sekundę,
  tylko gdy gracz włączy kamerkę. Pozy są wygładzane i doklejane do szkieletu postaci, więc
  rzadsze pomiary nie szarpią ruchem.
- **Limit klatek 60** domyślnie: mocny komputer nie pali prądu na klatki, których nie widać.
- **Automatyczna rozdzielczość:** gdy klatek brakuje, obraz jest rysowany mniejszy (do 70%).

| Rzecz | Wysokie | Uwagi |
| --- | --- | --- |
| Trójkąty na klatkę (z cieniami i odbiciem) | do ok. 4,5 mln | drzewa w 3 poziomach szczegółów, modele w wersji bliskiej i dalekiej, daleki las jako obrazki (2 trójkąty na drzewo); dziś ok. 4,0–4,3 mln |
| Wywołania rysowania | do ok. 400 | wszystko, co się powtarza, jest instancjonowane |
| VRAM | do 3,5 GB (twardy limit 4 GB) | tekstury 2K na Ultra, 1K na Wysokich |
| Cienie | jedna mapa 4096 przy graczu, odświeżana co drugą klatkę (Ultra: co klatkę) | dalej tylko okluzja otoczenia i mgiełka |
| Okluzja otoczenia | połowa rozdzielczości (Ultra: pełna) | po wygładzeniu N8AO nie widać różnicy |
| Rozdzielczość | automatyczna: do 70% wybranej, tylko gdy brakuje klatek | wraca, gdy jest stałe 60 |
| Ziemia | czyta tylko warstwy, które naprawdę są pod pikselem; dalej niż 70 m bez map rzeźby | dalekiej rzeźby i tak nie widać |
| Trawa | od 1/3 promienia coraz mniej kępek (do 60% mniej), za to szersze | z daleka źdźbło ma 1–2 piksele |
| Smugi słońca | liczone tylko, gdy słońce jest przed kamerą i nie za chmurami | znikają płynnie |
| Odbicia w stawie | osobny render sceny w 1/2 rozdzielczości, bez trawy, tylko gdy staw jest na ekranie | tylko Wysokie i Ultra; niżej odbija się samo niebo |

## Kolejność prac

1. ✅ Las dookoła i drzewa w poziomach szczegółów (zamknięcie + budżet).
2. ✅ Światło: mgiełka od słońca, smugi słońca, odbicia w stawie, świecące latarnie, drobinki w słońcu.
3. Zakątki: huśtawka, altanka, pomost, koc, mostek ze strumykiem, furtka i żywopłoty.
4. Życie: ✅ motyle, ✅ świetliki; dalej ptaki i kaczki.
5. Dźwięk.
6. ✅ Pory dnia i pogoda (Qwantani: świt → noc, pochmurno, deszcz, mgła; panel `T`).
