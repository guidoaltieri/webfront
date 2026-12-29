# WebFrontline

Strategia in tempo reale a volo d'uccello, nel browser, con grafica 3D disegnata dal codice (o in pixel art, a scelta): costruisci la base, raccogli il minerale,
crea l'esercito e distruggi i nemici. Ispirato al genere degli strategici anni '90, ma con fazioni, nomi, grafica,
suoni e musica **originali**.

Si gioca **contro la CPU**, **online contro altre persone**, oppure in squadre miste di umani e CPU (fino a 8
giocatori, tutti contro tutti o fino a 4 squadre).

## Avvio

```sh
node server.js                       # http://127.0.0.1:8090 (account, classifica in ./data)
PORT=80 HOST=0.0.0.0 node server.js  # in rete
REGISTRATION=closed node server.js   # niente nuove registrazioni
```

Nessuna dipendenza e nessuna compilazione: HTML, CSS e JavaScript puro, server Node con i soli moduli standard.
Aprendo `index.html` direttamente da file si gioca solo contro la CPU.

## Cosa c'è

- **Due fazioni**: *Concordia* (tecnologia e mobilità: elicotteri, teletrasporto, generatore di disturbo, infiltrato,
  incursore) e *Dominio* (corazze pesanti: colosso, torre ad arco, sottomarini, paracadutisti, missile atomico,
  campo di stasi).
- **Economia**: minerale e cristalli raccolti dai raccoglitori, raffinerie e silos, pozzi di petrolio da catturare,
  energia (con poca energia tutto rallenta, il radar si spegne e le difese più potenti si fermano), vendita e
  riparazione degli edifici.
- **Albero tecnologico**: cantiere, centrali, caserma, officina, radar, officina riparazioni, centro tecnologico,
  eliporto/aeroporto, cantiere navale, edifici delle superarmi.
- **26 unità**: fanteria (fante, razziere, geniere che cattura e ripara, medico, cane, lanciafiamme, infiltrato,
  incursore con cariche esplosive), veicoli (esploratore, carri, artiglieria, blindato per trasporto, lanciamissili,
  contraerea, posamine), aerei con munizioni che si riforniscono alla base, navi (motovedetta, incrociatore,
  sottomarino che si immerge, mezzo da sbarco).
- **Difese**: muri, bunker, torrette, contraerea, SAM, torri lanciafiamme e ad arco, generatore di disturbo.
- **Cinque superarmi**: satellite spia, teletrasporto, paracadutisti, missile atomico, campo di stasi.
- Nebbia di guerra, minimappa (col radar), casse con sorprese, mine, schiacciamento della fanteria, catture,
  punti di raccolta, fabbrica primaria, code di produzione, gruppi `Ctrl+1…9`, avanzata in attacco, guardia,
  sparpaglia, fuoco forzato.
- **CPU a quattro livelli** (facile, normale, difficile, brutale) che costruisce, raccoglie, si difende, attacca a
  ondate, usa aerei, ingegneri e superarmi.
- Mappe generate: pianura, fiume, lago, valli; tre dimensioni; ambienti temperato, deserto e inverno.
- **Online**: stanze con codice e link d'invito, posti aperti/chiusi/CPU, squadre, fazione e colore, chat (anche di
  squadra), pausa condivisa, rientro dopo una caduta della linea, CPU al posto di chi esce, classifica.
- **Giocatori**: elenco di tutti gli iscritti con chi è online, amici segnati con una stella, «Sfida» con un tocco,
  stanze private (fuori dall'elenco pubblico), classifica, avatar in pixel art, account (avatar, password,
  eliminazione). Registrazioni aperte, solo su invito o chiuse.
- **Plugin WordPress**: lo stesso gioco, con online e classifica, dentro un sito WordPress (vedi sotto).
- **Replay** di tutte le partite e **salvataggi** delle schermaglie.
- Si gioca con mouse e tastiera o col **touch** (telefoni e tablet).

## Come funziona l'online

Il motore è **deterministico** (solo aritmetica intera e frazionaria sempre uguale, trigonometria fatta in casa,
generatore casuale a seme): il server raccoglie i comandi dei giocatori in turni da 133 ms e li consegna a tutti
(i browser li chiedono con normali richieste HTTP, senza connessione permanente: così funziona anche su WordPress); ogni
browser fa girare la stessa partita, CPU comprese. Ogni 30 turni i giocatori confrontano un'impronta dello stato. Le
stesse proprietà rendono possibili i replay (seme + comandi) e i salvataggi.

## Plugin WordPress

```sh
node tools/build-wp.mjs      # crea dist/webfrontline-wordpress.zip
```

1. In WordPress: **Plugin → Aggiungi nuovo → Carica plugin**, scegli lo zip e attivalo.
2. **Impostazioni → Permalink** non deve essere su «Semplice».
3. **Impostazioni → WebFrontline**: dove mostrare il gioco (pagina iniziale del sito oppure un indirizzo a scelta, es.
   `/gioca`), registrazioni (aperte, solo su invito con i codici creati lì, chiuse), dati per l'informativa privacy,
   risposta veloce per le partite.

I giocatori sono utenti WordPress con il ruolo «Giocatore WebFrontline» (senza accesso alla bacheca): si gestiscono da
**Utenti**, dove l'amministratore può anche reimpostare una password. Serve PHP 7.4+ e MySQL/MariaDB. Disinstallando
il plugin si cancellano stanze, tabella dei turni e impostazioni.

**Donazioni** (come in WebSoccer): in Impostazioni → WebFrontline si incolla il proprio link PayPal; in cima al menù
del gioco compare la voce «Sostieni WebFrontline», che spiega che il gioco è gratuito e apre PayPal in un'altra
scheda. Senza link la voce non c'è.

**Email**: chi vuole può collegare un'email all'account (alla registrazione o da Account → «Email e avvisi»). Serve
per ricevere l'**invito a una partita** quando non si ha il gioco aperto (email con grafica, pulsante «Entra in
battaglia» e codice della partita) e per la **password dimenticata** (link valido un'ora). Pochi messaggi: uno all'ora
dalla stessa persona, al massimo 6 al giorno; si spengono da «Email per gli inviti». In WordPress partono con la posta
del sito, dal mittente scelto in Impostazioni → WebFrontline; con Node serve un server SMTP (`SMTP_HOST`, `SMTP_PORT`,
`SMTP_SECURE=1`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`) e `PUBLIC_URL` con l'indirizzo del sito.

**Icone**: `img/` contiene favicon e icone per telefoni (192, 512 e 180 per iPhone); si rifanno con
`node tools/make-icons.mjs` dal disegno in `tools/icon.html`.

Opzioni del server Node: `REGISTRATION=open|invite|closed`, `INVITE_CODES=AAAA-BBBB,…`, `PRIVACY_OWNER`,
`PRIVACY_EMAIL`, `DONATE_URL`.

Collegamento diretto tra i giocatori (WebRTC, riduce il ritardo dei comandi online): attivo di base, `P2P=0` lo spegne.
Ponte TURN di Cloudflare (consigliato, gli stessi valori di WebSoccer): `CF_TURN_KEY_ID`, `CF_TURN_TOKEN`; in alternativa
`ICE_SERVERS` con un elenco JSON di server STUN/TURN. Nel plugin WordPress gli stessi campi sono in Impostazioni → WebFrontline.

## Salvataggi
La schermaglia in corso si salva da sola e si riprende con «Continua la partita» in cima al menù. In «Salva e carica»
ci sono 6 slot; con un account i salvataggi seguono il giocatore su ogni dispositivo. I replay restano sul dispositivo.

## Grafica
Di serie il gioco usa la grafica «realistica» (modelli 3D ombreggiati, disegnati dal codice). In Preferenze → Grafica si
può tornare alla pixel art, più leggera sui dispositivi lenti.
