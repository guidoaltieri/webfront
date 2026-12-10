# CLAUDE.md – WebFront

Istruzioni per Claude Code su questo progetto. **Leggi anche [STATO.md](STATO.md)** per sapere a che punto è il
lavoro; **aggiornalo a fine sessione**.

## Il progetto
Strategico in tempo reale a volo d'uccello in pixel art, nel browser, ispirato al genere degli RTS anni '90 (non una
copia: fazioni *Concordia* e *Dominio*, nomi, grafica, suoni e musica originali). Nato dalle esperienze di WebSoccer.

- **Lingua**: l'utente scrive in italiano → rispondi in italiano. Testi dell'interfaccia e commenti in italiano.
- **Nessuna dipendenza e nessuna build**: HTML/CSS/JS con `<script>` classici globali; server Node con soli moduli standard.
- **Stile UI**: GNOME/Adwaita con vetro (`backdrop-filter`), come WebSoccer; sotto i menù gira una battaglia CPU contro CPU.

## Avvio
```sh
node server.js                 # http://127.0.0.1:8090  (PORT, HOST, WF_DATA, REGISTRATION=open|closed)
node tools/sim.js [min] [giocatori] [tipo] [seme]   # partita CPU in node:vm; DET=1 controlla il determinismo
```
Pagine di prova: `tools/preview.html` (sprite), `tools/rtest.html?t=…&theme=…&type=…&seed=…&z=…&focus=fight|edificio&rev=1` (resa di una partita avanzata). `server.js` non
serve `tools/`: per queste pagine usare un server statico qualsiasi sulla cartella (es. `python3 -m http.server`).

## Architettura (ordine degli script in index.html)
| File | Ruolo |
|---|---|
| `js/util.js` | `CELL` 24 px, `TICKS` 15/s, `TURN_TICKS` 2, `mulberry32`, `hashStr`, trigonometria deterministica (`fatan2`, `fsin`, `fcos`, 32 direzioni) |
| `js/data.js` | `FACTIONS`, `PLAYER_COLORS`, tabella `ARMOR`, `WEAPONS`, `UNITS`, `BUILDINGS`, `SUPERWEAPONS`, schede `TABS`, `BUILD_ORDER`, costanti economiche |
| `js/map.js` | `MapGen.generate({seed,type,size,theme,players})`: terreno, minerale, cristalli, pozzi, basi di partenza |
| `js/path.js` | `PathFinder`: A* con heap e spareggi deterministici, `nearest` (BFS) |
| `js/engine.js` | `Game`: **simulazione deterministica** (`create(setup)`, `step(g, cmds)`, `hash`). Mai `Math.random`, `Math.sin`, `Math.atan2` nel motore; si scorrono array, non insiemi/oggetti con ordine incerto. Eventi in `g.ev` per suoni e grafica |
| `js/ai.js` | `AI.think(g, p)` ogni 10 passi **dentro la simulazione** (gira uguale su tutti i client) |
| `js/sprites.js` | sprite in **3D finto**: piccolo motore a raggi (`render3`, `shadow3`) che disegna modelli fatti di scatole con tagli, cilindri/coni ed ellissoidi (`VM` mezzi, `TM` torrette, `BM` edifici) in proiezione obliqua (`K3` = 0,75 px di schermo per px di altezza), luce da in alto a sinistra, ombre proprie e sul terreno, contorno. Ogni sprite ha il punto d'appoggio `ax`/`ay` (mezzi: centro a terra; edifici: angolo dell'impronta, `HT` = 40 px sopra); `top` = prima riga piena degli edifici (barre e selezione); `SMOKE` = camini. Fanteria ancora a mano (`inf`); icone della barra |
| `js/render.js` | `Renderer`: terreno per tema, nebbia, effetti, barre, anteprima di posa, cursori, minimappa; interpolazione con `alpha` |
| `js/sound.js` | `SFX`: effetti sintetizzati, annunci con `speechSynthesis`, due brani FM originali (menù e battaglia) |
| `js/net.js` | `Net`: WebSocket, `Session` (local/online/replay, turni, avanzamento veloce per caricamenti e rientri), `zip`/`unzip` |
| `js/ui.js` | menù (`screens`), schermaglia, lobby e stanze, replay/salvataggi (localStorage `wf.*`), classifica, impostazioni, aiuto; in partita barra laterale, comandi da mouse/tastiera/tocco, chat, pausa, fine |
| `server.js` | file statici con `?v=BUILD`, API account (`api/config`, `me`, `register`, `login`, `logout`, `account/delete`, `ranking`), WebSocket `/ws` scritto a mano (stanze, turni, chat, pausa, rientro, risultati) |

## Online
Lockstep: il server raccoglie i comandi (`cmd`) e ogni 133 ms manda `turn {n, c}` a tutti; i client eseguono il turno
quando lo ricevono. Impronta `hash` ogni 30 turni (avviso `desync`). Chi ricarica la pagina riceve setup + registro dei
turni e recupera ad alta velocità. Dopo 2 minuti di assenza il posto passa alla CPU. Classifica: risultato accettato se lo
dichiara la maggioranza dei giocatori umani. Si gioca solo con la stessa versione (`build`).

## Come verificare
- **Motore**: `node tools/sim.js 30 4 lago 777` e `DET=1 …` (due partite identiche devono dare la stessa impronta).
- **Interfaccia**: server su porta di prova con `WF_DATA` in una cartella temporanea e Playwright (Chromium già installato):
  schermaglia, posa degli edifici, salvataggio/caricamento (stessa impronta allo stesso passo), replay.
- **Online**: due contesti Playwright, registrazione, stanza, ingresso col codice, CPU e squadre, avvio; confrontare
  `Game.hash(S.g)` allo stesso `S.g.tick`; ricaricare una pagina e controllare il rientro.
- Non usare mai `pkill -f`: chiudere i server di prova con il PID del processo (`ss -ltnp | grep PORTA`, o `/proc/*/cmdline` dove `ss` manca) e `kill PID`.

## Regole
- Non committare `data/`. Messaggi di commit in italiano.
- Niente risorse esterne nella pagina (carattere Inter in `css/`).
- Musica ed effetti solo sintetizzati e originali; nomi e grafica originali.
- Audio sbloccato solo in `pointerup`, `touchend`, `click`, `keydown`.
