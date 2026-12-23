# TotorTool

Collaudo e calibrazione dei controller direttamente dal browser.

**Apri il tool → https://profsasy.github.io/totortool/**

Funziona su Chrome ed Edge per PC (Windows, Linux, macOS). Dopo la prima apertura va anche senza internet e da Chrome si può installare come app.

## Cosa fa

| Controller | Test | Calibrazione |
|---|---|---|
| DualShock 4 (PS4) | pulsanti, analogici, grilletti, vibrazione, giroscopio, touchpad, barra luminosa, audio, cavo USB | centro, range, riparazione stick bloccati – permanente |
| DualSense (PS5) | tutti i precedenti + grilletti adattivi, LED giocatore e microfono | centro, range, fine-tuning automatico – permanente |
| DualSense Edge | tutti + pulsanti Fn e palette | come il DualSense, salvata nei moduli stick (serve il ponticello sui moduli) |
| Switch Pro / Joy-Con | pulsanti, analogici, vibrazione HD, giroscopio, LED | calibrazione utente in memoria, ripristinabile |
| Xbox e generici | pulsanti, analogici, grilletti, vibrazione | analisi e zone morte consigliate |

Test sugli analogici: drift a riposo, circolarità, ritorno al centro (isteresi), punti morti del potenziometro, zona morta consigliata. Alla fine il collaudo guidato produce un report da salvare o stampare.

Sui controller Sony la calibrazione resta **temporanea** finché non premi “Salva in modo permanente”; “Annulla” riavvia il controller e ripristina lo stato precedente. Prima di salvare TotorTool controlla che gli stick siano centrati e proporzionali; se una procedura si interrompe a metà, il salvataggio resta bloccato finché non riavvii il controller.

Altre funzioni di calibrazione:

- **Circolarità su misura**: scegli l’errore medio di circolarità (per esempio 7–9%, come i Sony nuovi). TotorTool misura la forma dello stick e calcola di quanto deve sforare il bordo. Sul DualSense regola i parametri da solo; sul DualShock 4 ti guida a fare il range dentro un anello disegnato sullo schermo; sullo Switch lo calcola dai giri che fai.
- **Ultima calibrazione**: i controller non salvano la data delle calibrazioni, quindi TotorTool la registra (nel browser, legata al MAC del controller) e la mostra quando lo ricolleghi. Su DualSense e Switch controlla anche che i valori nel controller siano ancora quelli salvati. Lo storico si può esportare e importare su un altro PC.
- **Reset**: sullo Switch cancella tutte le calibrazioni utente (stick e sensori di movimento) e torna a quelle di fabbrica; sul DualSense riscrive i valori copiati al primo collegamento con TotorTool. Sul DualShock 4 non è possibile ripristinare i valori di fabbrica.

## Linux

Il browser deve poter leggere `/dev/hidraw*`. Crea `/etc/udev/rules.d/70-totortool.rules`:

```
KERNEL=="hidraw*", ATTRS{idVendor}=="054c", MODE="0666"
KERNEL=="hidraw*", ATTRS{idVendor}=="057e", MODE="0666"
KERNEL=="hidraw*", KERNELS=="*054C:*", MODE="0666"
KERNEL=="hidraw*", KERNELS=="*057E:*", MODE="0666"
```

poi `sudo udevadm control --reload-rules && sudo udevadm trigger` e ricollega il controller.

## Sviluppo

Il codice è in `src/`. `python3 build.py` lo assembla in un unico `index.html` (con i font incorporati) e genera `sw.js` con un numero di versione nuovo. Le novità si scrivono in `src/changelog.json`. Dopo commit e push i test girano da soli e, se passano, il sito si aggiorna: chi ha TotorTool aperto vede il banner con le novità.

```
src/        sorgenti (stile, pagina, driver dei controller, test, calibrazione, report, aggiornamenti)
fonts/      font usati (con licenze)
build.py    genera index.html, sw.js e changelog.json
tests/      controller simulati e test automatici
.github/    workflow: test e pubblicazione
```

## Test automatici

`tests/` contiene controller simulati (DualShock 4, DualSense, DualSense Edge, Switch Pro, Xbox) e `tests/run.py`, che prova collegamento, test, calibrazioni, log diagnostico e aggiornamenti in Chromium con Playwright:

```
pip install playwright && python -m playwright install chromium
python tests/run.py            # tutti gli scenari
python tests/run.py ds4 edge   # solo alcuni
```

A ogni push su `main`, GitHub Actions (`.github/workflows/test-e-pubblica.yml`) esegue i test e pubblica il sito **solo se passano tutti**.

## Crediti

- I comandi di calibrazione dei controller Sony derivano da [DualShock Calibration GUI](https://github.com/dualshock-tools/dualshock-tools.github.io) e [ds4-tools](https://github.com/dualshock-tools/ds4-tools) di the_al (licenza MIT).
- Il protocollo Nintendo è documentato dalla comunità ([dekuNukem/Nintendo_Switch_Reverse_Engineering](https://github.com/dekuNukem/Nintendo_Switch_Reverse_Engineering)).
- Font: [Barlow Semi Condensed](https://github.com/jpt/barlow) e [DSEG](https://github.com/keshikan/DSEG), entrambi con licenza SIL Open Font License 1.1 (vedi `fonts/`).

TotorTool non è affiliato a Sony, Nintendo o Microsoft. Si usa a proprio rischio.
