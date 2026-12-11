# WebConquest

Strategia in tempo reale a volo d'uccello in **pixel art**, nel browser: costruisci la base, raccogli il minerale,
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
- **Amici**: ricerca dei giocatori per nome, richieste di amicizia, lista con chi è collegato, invito a giocare con un
  tocco, stanze private (fuori dall'elenco pubblico).
- **Replay** di tutte le partite e **salvataggi** delle schermaglie.
- Si gioca con mouse e tastiera o col **touch** (telefoni e tablet).

## Come funziona l'online

Il motore è **deterministico** (solo aritmetica intera e frazionaria sempre uguale, trigonometria fatta in casa,
generatore casuale a seme): il server raccoglie i comandi dei giocatori in turni da 133 ms e li inoltra a tutti; ogni
browser fa girare la stessa partita, CPU comprese. Ogni 30 turni i giocatori confrontano un'impronta dello stato. Le
stesse proprietà rendono possibili i replay (seme + comandi) e i salvataggi.
