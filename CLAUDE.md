# CLAUDE.md – WebFrontline

Istruzioni per Claude Code su questo progetto. **Leggi anche [STATO.md](STATO.md)** per sapere a che punto è il
lavoro; **aggiornalo a fine sessione**.

## Il progetto
Strategico in tempo reale a volo d'uccello, nel browser (grafica «realistica» predefinita, pixel art a scelta), ispirato al genere degli RTS anni '90 (non una
copia: fazioni *Concordia* e *Dominio*, nomi, grafica, suoni e musica originali). Nato dalle esperienze di WebSoccer.

- **Lingua**: l'utente scrive in italiano → rispondi in italiano. Testi dell'interfaccia e commenti in italiano.
- **Nessuna dipendenza e nessuna build**: HTML/CSS/JS con `<script>` classici globali; server Node con soli moduli standard.
- **Stile UI**: GNOME/Adwaita con vetro (`backdrop-filter`), come WebSoccer; sotto i menù gira una battaglia CPU contro CPU.

## Avvio
```sh
node server.js                 # http://127.0.0.1:8090  (PORT, HOST, WF_DATA, REGISTRATION=open|closed)
node tools/sim.js [min] [giocatori] [tipo] [seme]   # partita CPU in node:vm; DET=1 controlla il determinismo
```
Pagine di prova: `tools/preview.html` (sprite), `tools/overlap.html?b=officina&z=3` (ordine di disegno attorno a un edificio), `tools/rtest.html?t=…&theme=…&type=…&seed=…&z=…&focus=fight|edificio&rev=1` (resa di una partita avanzata). `server.js` non
serve `tools/`: per queste pagine usare un server statico qualsiasi sulla cartella (es. `python3 -m http.server`).

## Architettura (ordine degli script in index.html)
| File | Ruolo |
|---|---|
| `js/util.js` | `CELL` 24 px, `TICKS` 15/s, `TURN_TICKS` 2, `mulberry32`, `hashStr`, trigonometria deterministica (`fatan2`, `fsin`, `fcos`, 32 direzioni) |
| `js/data.js` | `FACTIONS`, `PLAYER_COLORS`, tabella `ARMOR`, `WEAPONS`, `UNITS`, `BUILDINGS`, `SUPERWEAPONS`, schede `TABS`, `BUILD_ORDER`, costanti economiche |
| `js/map.js` | `MapGen.generate({seed,type,size,theme,players})`: terreno, minerale, cristalli, pozzi, basi di partenza |
| `js/path.js` | `PathFinder`: A* con heap e spareggi deterministici, `nearest` (BFS) |
| `js/engine.js` | `Game`: **simulazione deterministica** (`create(setup)`, `step(g, cmds)`, `hash`). Mai `Math.random`, `Math.sin`, `Math.atan2` nel motore; si scorrono array, non insiemi/oggetti con ordine incerto. Eventi in `g.ev` per suoni e grafica. I fanti hanno un posto nella cella (`u.sp`) e `separate(g)` li tiene distanziati |
| `js/ai.js` | `AI.think(g, p)` ogni 10 passi **dentro la simulazione** (gira uguale su tutti i client) |
| `js/sprites.js` | sprite in **3D isometrico**: piccolo motore a raggi (`render3`, `shadow3`) che disegna modelli fatti di scatole con tagli, cilindri/coni ed ellissoidi (`VM` mezzi, `TM` torrette, `BM` edifici) in proiezione isometrica 2:1 (`ISO`: sx = x − y, sy = (x + y)/2 − z; si vedono tetto, lato sud e lato est), sole da sud-ovest, ombre proprie e a terra (verso destra), contorno. Ogni sprite ha il punto d'appoggio `ax`/`ay` (mezzi: centro a terra; edifici: angolo nord dell'impronta, `HT` = 58 px sopra); edifici con `top` (prima riga piena) e `A` (opacità dei pixel, per i clic); `SMOKE` = camini. Fanteria e cane anch'essi in 3D (`infModel`, `dogModel`, `inf(t, ci, dir, posa)` con la direzione del mondo a 32 passi disegnata in 16; pose `stand`, `walk0`…`walk3`, `fire`, `die0`…`die2`); icone della barra |
| `js/render.js` | `Renderer`: **vista isometrica** (`toS` mondo→schermo, `toW` schermo→mondo a terra, `cam` in coordinate dello schermo). Le cose a terra (terreno, acqua, macerie, crateri, tracce, mine, nebbia, impronta di posa) si disegnano con la trasformazione affine `GT()`, quelle in piedi (edifici, mezzi, fanti, alberi `treeList`, minerale, casse, effetti) dritte con `UT()` nel punto proiettato, ordinate con `depthSort` (impronte rettangolari + ordinamento topologico); barre e riquadri di selezione in una passata finale (`late`). Particelle in coordinate dello schermo (`addPart` proietta, `h` = altezza). `pick(wx, wy)` = oggetto sotto il puntatore (edifici guardando i pixel dello sprite). Minimappa a rombo. Interpolazione con `alpha` |
| `js/sound.js` | `SFX`: effetti sintetizzati, annunci con `speechSynthesis`, due brani FM originali (menù e battaglia) |
| `js/avatars.js` | `Avatars`: 24 avatar 16×16 disegnati dal codice (SVG) |
| `js/i18n.js` | `I18n`: lingue it (originale), en, pt, es. Il gioco resta scritto in italiano; `js/lang-<xx>.js` sono generati da `node tools/i18n.mjs` a partire da `i18n/<xx>.json`. **Dopo aver cambiato o aggiunto testi: rilanciare lo strumento e tradurre i mancanti** (`--mancanti xx`). Email: `i18n/mail.json` |
| `js/net.js` | `Net`: trasporto a richieste HTTP (`POST api/sync`, vedi «Online»), `Session` (local/online/replay, turni, avanzamento veloce per caricamenti e rientri), `zip`/`unzip` |
| `js/ui.js` | menù (`screens`), schermaglia, lobby e stanze, replay/salvataggi (localStorage `wf.*`), classifica, impostazioni, aiuto; in partita barra laterale, comandi da mouse/tastiera/tocco (a tocco: `body.touch`, barra contestuale `updateTouchBar`, riquadro tenendo premuto), tutorial (`TUT`, `startTutorial`), chat, pausa, fine |
| `server.js` | file statici con `?v=BUILD`, API account e giocatori (`api/config`, `me`, `register`, `login`, `logout`, `account/delete`, `account/password`, `account/email`, `password/forgot`, `password/reset`, `profile`, `players`, `friend`, `ranking`) e `api/sync` (stanze, turni, chat, pausa, rientro, risultati, inviti, presenza). **Niente WebSocket.** |
| `wordpress/` | plugin: `webfrontline.php` (impostazioni, inviti, instradamento, API account), `sync.php` (**copia in PHP della parte in tempo reale di `server.js`: se si cambia uno, cambiare l'altro**), `rt.php` (risposta veloce: carica WordPress con SHORTINIT), `uninstall.php` |
| `tools/icon.html`, `tools/make-icons.mjs` | disegno dell'icona e creazione dei PNG/ICO in `img/` (serve Playwright; i file prodotti stanno nel repository) |
| `tools/build-wp.mjs` | crea `dist/webfrontline/` e `dist/webfrontline-wordpress.zip` (`dist/` non va nel repository) |

## Online
Lockstep senza connessione permanente. Il client chiama `POST api/sync {cur, out}`: `out` sono i suoi messaggi
(create, join, resume, leave, priv, slot, opts, chat, start, cmd, hash, pause, result, invite, decline), `cur` è un
cursore opaco che rimanda indietro; la risposta è `{msgs, cur, invites?, declined?, online?}` con gli stessi tipi di
messaggio di sempre (room, rooms, start, turn, chat, presence, paused, desync, recorded, err, left, invited, gone).
**Collegamento diretto (WebRTC)**: sopra a questo, `P2P` in `js/net.js` apre canali diretti a stella verso un giocatore
«centro» scelto dal server (messaggi `sig`, `hubOn`/`hubGo`, `ht`, `hubOff`, `hub`, `have`, `pc`; `GET api/ice` per i server
STUN/TURN, ponte Cloudflare come in WebSoccer). Con il centro attivo i turni li crea lui e li riporta al server; se
sparisce il server riprende a scandirli. `api/sync` resta sempre la riserva: vedi la nota in STATO.md prima di toccarlo.
I turni non hanno un orologio sul server: l'ultimo turno chiuso è `floor(((pauseAt||ora) − t0)/133 ms)` e un comando
finisce nel turno successivo. Ritmo delle richieste: 200 ms in partita, 1 s in stanza, 2,5 s nell'elenco, 20 s
altrove. Il client tiene 2 turni di scorta (`s.starved`) per non scattare. Impronta `hash` ogni 30 turni (avviso
`desync`). Chi ricarica la pagina riceve setup + registro dei turni e si rimette in pari; dopo 2 minuti di assenza il
posto passa alla CPU. Giocatori: elenco con presenza (`online` true/false/null se nascosta, `st` menu|room|play),
preferiti con la stella (`api/friend`), «Sfida» = stanza privata + `invite` (vale 2 minuti).
Nel plugin: stanza = opzione `webfrontline_room_<CODICE>` letta e scritta sotto `GET_LOCK` (mai due lucchetti insieme),
comandi nella tabella `<prefisso>webfrontline_turns`, sessione nel cookie `wcq_session`.

Prova con WordPress vero: MariaDB + WordPress in una cartella di prova, `php -S` con `PHP_CLI_SERVER_WORKERS=8`, plugin
copiato da `dist/webfrontline` in `wp-content/plugins/`; le stesse prove da browser valgono per Node e per WordPress.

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

## Salvataggi e grafica (note per chi modifica)
- `api/data` esiste in `server.js` e in `wordpress/webfrontline.php`: se si cambia uno, cambiare l'altro.
- Salvataggi: `savesGet/savesSet/savesPull`, `snap`, `autoSave`, `slotsHTML/slotsBind`, `screens.saves`, `slotsDialog` in `js/ui.js`.
- Grafica: `Sprites.REAL` e `Sprites.Q` in `js/sprites.js`; le tele degli sprite hanno `q`, `lw`, `lh` (misure logiche) e
  `render.js` avvolge `ctx.drawImage`/`setTransform` per disegnarle alla misura giusta. Provare sempre anche `?real=0`.
- `js/sprw.js` gira in un Worker e importa `util.js`, `data.js`, `sprites.js`: questi tre file non devono toccare `document`/`window` al caricamento.
