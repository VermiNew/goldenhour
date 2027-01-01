# Goldenhour

Spokojny ogród 3D do spotkań z ludźmi, za którymi tęsknisz. Spacer razem, ławka, rozmowa i trzymanie się za ręce, nawet gdy mieszkacie setki kilometrów od siebie.

> **English version:** [README.md](README.md)

> **Stan:** wczesny etap. Ogród, postacie, pory dnia, pogoda, menu i pierwsze wspólne pokoje (widzicie się, gesty, wspólne niebo) już są; następny jest głos.

## Czym ma być

- **Jeden ogród, późne lato, złota godzina.** Alejki, ławki, staw i małe wzgórze z widokiem.
- **Od 2 do 16 osób** w tym samym pokoju, z rozmową głosową i spokojnym panelem, który pokazuje, kto mówi.
- **Postacie, które ruszają się jak ludzie.** Prawdziwe nagrania ruchu do chodzenia i siadania, stopy na ziemi, głowa zwrócona do osoby, która mówi.
- **Kamerka, jeśli chcesz.** Gdy stoisz, postać odwzorowuje Twoje ręce i twarz. Chodzisz normalnie klawiaturą.
- **Drobne gesty:** pogłaskanie po głowie, przytulenie, trzymanie za rękę, piątka. Każdy wymaga zgody drugiej osoby.
- **Działa na zwykłym komputerze.** Presety grafiki od Niskich do Ultra, dostrojone do GTX 1050 Ti i laptopów z grafiką zintegrowaną.

## Szybki start

Potrzebny jest Node.js 22.18 lub nowszy.

```bash
npm install
npm run dev
```

Otwórz `http://localhost:5180`.

## Gra razem

Serwer działa na Twoim komputerze i podaje grę oraz pokoje pod jednym adresem.

1. W folderze gry (PowerShell 7): `pwsh scripts/serve.ps1`. Skrypt buduje grę i uruchamia serwer na `http://localhost:6610`.
2. W drugim oknie terminala tunel dla znajomych: `ssh -p 443 -R0:127.0.0.1:6610 free.pinggy.io`. Na pytanie o hasło naciśnij Enter. Okno musi zostać otwarte.
3. Otwórz adres `https://…` z pinggy, wpisz imię, w części **Razem** kliknij **Stwórz pokój**, wybierz nazwę i liczbę osób (2–16).
4. Skopiuj **Link do zaproszenia** i wyślij go znajomym. Zaproszenie znajdziesz też później: `Esc` → **Pokój i zaproszenie**.

Darmowy pinggy daje nowy adres przy każdym tunelu (i działa do 60 minut). Pokój zostaje ten sam: kto już w nim był, po otwarciu nowego adresu znajdzie go w części **Razem**. Porę dnia i pogodę w pokoju ustawia jego założyciel. Pokoje zapisują się w `%LOCALAPPDATA%\VermiNew\Goldenhour`.

Przy programowaniu: `npm run build` raz, potem `npm run server` obok `npm run dev`. Vite przekazuje `/ws` do serwera.

## Dla programistów

- `npm run verify` uruchamia wszystkie sprawdzenia (skrypty, TypeScript, testy, build). Przed każdym commitem.
- [docs/vision.md](docs/vision.md): po co jest ta gra i jakie decyzje za nią stoją.
- [docs/design-system.md](docs/design-system.md): kolory, czcionki i zasady ruchu.
- [docs/world.md](docs/world.md): ogród, światło i budżet wydajności.
- [docs/multiplayer.md](docs/multiplayer.md): plan pokoi, serwera, głosu i dotyku za zgodą.
- [docs/development.md](docs/development.md): jak zbudowany jest projekt.
- [docs/assets-and-licenses.md](docs/assets-and-licenses.md): skąd pochodzi każdy model, tekstura i dźwięk i na jakiej licencji.

## Licencja

Kod jest na licencji MIT, patrz [LICENSE](LICENSE). Zasoby zewnętrzne mają własne licencje, spisane w [docs/assets-and-licenses.md](docs/assets-and-licenses.md).
