# What The Freq : notes pour Claude

Interface web perso (pas une app native, pas de serveur) pour se calibrer les oreilles : reproduire le son d'un artiste avec son propre matériel. L'utilisateur choisit un extrait de référence (instrument isolé), joue le même passage devant le micro du téléphone, et compare les spectres moyens par tiers d'octave, regroupés en 5 zones (graves, bas-médiums, médiums, haut-médiums, aigus), plus l'accordage. Le but n'est pas d'être chirurgical mais de retrouver l'ambiance : on imagine souvent les guitares avec bien trop de graves et d'aigus.

Un seul utilisateur principal, Chrome sur Samsung Galaxy A36 (Android), portrait 412 × 780. 100 % client, pas de compte, pas d'analytics, UI en français (vouvoiement), pas d'emoji. Le mot « SaaS » du pitch veut dire « interface web », pas un service commercial.

Applis sœurs (lecture seule, jamais modifiées d'ici) : Tune That Drum MF (https://github.com/jahnitoo/Tune-That-Drum-MF, la plus proche : spectre, micro, worklet → worker) et Holy Pitch! (https://github.com/jahnitoo/octavia, référence du look and feel, du micro et du mobile).

## Expérience partagée
Mes applications partagent un document d'expérience commun : « XP pour création d'application digitale », https://claude.ai/artifact/SDq6oKBZjYrccqHAzviH3i . C'est un document Claude Docs : le lire et le modifier avec les outils Claude Docs (`read` / `update`), jamais par un téléchargement web ni WebFetch.
- **Début de chaque session** : lire ce document EN ENTIER, en particulier son « Mode d'emploi », avant de proposer quoi que ce soit.
- **Fin de chaque livraison, ou quand l'utilisateur dit « capitalise »** : y ajouter ce qui a été appris, en suivant son Mode d'emploi :
  - ajouter sans rien effacer ni réécrire (une information devenue fausse se corrige par une ligne datée qui la remplace) ;
  - dans la bonne section, préfixé par [What The Freq] ;
  - seulement ce qui servira à une autre app : une décision, un pattern réutilisable, un piège (problème, cause, solution), un chiffre mesuré. Pas de récit de session ;
  - mettre à jour la fiche de l'app dans « Portefeuille » (statut, version, adresse) et ajouter une ligne en haut du « Journal des contributions ».
- **Relire le document juste avant d'écrire** : une autre session a pu le modifier.
- **Aucun secret dans le document** : ni mot de passe, ni clé d'API, ni jeton.
- Si les outils Claude Docs ne sont pas disponibles dans la session : le dire à l'utilisateur et lui donner le texte à ajouter, section par section, prêt à coller.
- Dernière capitalisation : 18/12/2026, jusqu'à la v0.2.0 incluse (révision 21 du document).

## Stack
- Vite 5 + React 18 + TypeScript strict, versions exactes. Canvas 2D pour les graphiques (pas de lib de charting).
- Vitest (`tests/*.test.ts`, logique pure), Playwright Chromium headless (`tests/e2e/e2e.cjs`, gabarit 412 × 780, faux micro).
- Dev : `vite --host` + `@vitejs/plugin-basic-ssl` (HTTPS pour le micro depuis le téléphone en wifi).
- Prod : GitHub Pages via `.github/workflows/pages.yml` (npm ci, npm test, build, deploy), `base: "./"`. URL : https://jahnitoo.github.io/What-The-Freq/
- Pas de `vite-plugin-singlefile` : l'AudioWorklet et le Web Worker restent des fichiers séparés (comme Tune That Drum).
- Version (`package.json`), date de build en heure de Paris et commit injectés par `define`, affichés dans l'en-tête sur deux lignes.

## Architecture
- `src/dsp/` est pur (aucun DOM, aucune API Web Audio) et testé par Vitest :
  - `bands.ts` : 26 bandes en tiers d'octave, 50 Hz à 16 kHz (base 1000 Hz).
  - `analyzer.ts` : spectre moyen (LTAS). Trames de 8192 échantillons (16384 au-delà de 50 kHz), recouvrement de moitié, Hann, FFT zéro-paddée × 4, puissance sommée par bande, moyenne en puissance puis dB. LE MÊME code analyse la référence (`analyzeBuffer`, porte relative : trames à plus de 35 dB sous la plus forte ignorées) et le micro (`Framer`, porte absolue réglable, défaut −50 dBFS, pause pendant l'écoute de la référence). Courbe « récente » = moyenne exponentielle sur ~1,2 s.
  - `tuning.ts` : accordage global en cents par rapport au La 440, moyenne CIRCULAIRE pondérée des écarts au tempérament des 6 pics les plus forts par trame (100 Hz à 2 kHz). Ne distingue pas un accordage un demi-ton plus bas (Mi♭) du standard : on ne lit que le décalage fin. Cohérence < 0,35 = illisible.
  - `compare.ts` : comparaison de FORMES. Bandes comparées = dans les coupures ET non vides dans la référence (plus de 40 dB sous sa bande la plus forte = vide, ex. MP3 coupé à 16 kHz). Alignement de niveau par la MÉDIANE des écarts. Écart par zone = moyenne des bandes de la zone. Verdicts ±2 dB juste, ±5 presque. Proximité = 100 − 10 × écart quadratique moyen des bandes.
  - `segment.ts` : mono, passage le plus fort (blocs de 0,5 s), découpe normalisée à 0,9 de crête.
  - `demo.ts` + `biquad.ts` + `wav.ts` : 3 démos (v0.2) jouées avec de VRAIES notes enregistrées, placées en rythme puis saturation tanh et baffle simulé (biquads RBJ). Notes dans `public/samples/` (24 WAV mono 16 bits 32 kHz, 1,5 Mo), téléchargées par le thread principal et transférées au worker. Source : Karoryfer Lecolds, sfzinstruments `black-and-green-guitars` (Höfner « twang », Gretsch « stac ») et `black-and-blue-basses`, licence CC0 (domaine public). Fabriquées UNE fois par `scripts/build-samples.mjs` (ffmpeg soxr, calage sur l'attaque, fondu, normalisation), jamais par le build. Piège : les fichiers Karoryfer sont nommés une octave AU-DESSUS (twang_e3 = Mi2).
  - RTA (`fineCurveDb`, `Framer.rta`) : courbe fine en direct, un point tous les 1/24 d'octave (40 Hz à 18 kHz), énergie sur 1/12 d'octave + 6 dB = même échelle que les tiers d'octave, moyenne exponentielle ~0,2 s. Calculé même hors enregistrement.
- `src/audio/` : `ctx.ts` (un seul AudioContext, créé dans le clic), `engine.ts` (micro → AudioWorklet `capture` → Web Worker, repris de Tune That Drum, sans AnalyserNode), `dsp.worker.ts` (flux du micro, analyse des références, fabrication des démos), `analysis.ts` (requêtes au worker), `player.ts` (écoute en boucle à travers les mêmes coupures, Butterworth ordre 4), `decode.ts` (OfflineAudioContext à 44,1 kHz, 60 Mo max).
- `src/lib/store.ts` : l'extrait importé vit dans IndexedDB (`whatthefreq` / `extrait` / `courant`), un seul à la fois, avec son spectre et `ANALYSIS_VERSION` (à incrémenter si l'analyse change : recalcul au chargement). Pas localStorage ni sessionStorage : ~5 Mo de texte au plus, et sessionStorage est vidé à la fermeture de l'onglet.
- `src/lib/prefs.ts` : `whatthefreq.prefs.v1`, fusion avec les défauts, bornage, `defaultsVersion` = 1.

## Choix produit (v0.2.0)
- Pas de bibliothèque d'extraits d'artistes dans le dépôt : droits d'auteur. L'utilisateur importe SES extraits (isolés par lui, Moises, Demucs…), qui restent dans le téléphone. Les démos (pop-punk, funk guitare, basse funk) utilisent des notes CC0 et le disent.
- Coupe-bas Aucun / 100 / 150 Hz et coupe-haut Aucun / 8 kHz (v0.2) : filtrage réel des deux spectres (référence, micro, courbe récente, RTA) par le gain Butterworth ordre 4 moyenné sur chaque bande (`cutWeightsDb`), équivalent exact à filtrer le signal pour un spectre moyen, instantané, sans réanalyse. Bandes comparées = centre à plus de 1/6 d'octave à l'intérieur des coupures (100 Hz → dès 125, 150 → dès 200, 8 kHz → jusqu'à 6,3 k) : en v0.1 la bande 8 k, à cheval, faisait croire à « trop d'aigus ». Défaut 100 Hz + 8 kHz.
- Boutons (v0.2) : Référence, Micro On/Off (ouvre le micro, RTA en direct, rien n'est accumulé), « Enregistrer mon son » / « Arrêter l'enregistrement » (ouvre le micro si besoin), Effacer. RTA superposé au graphique, pill « RTA » dans la légende, mémorisé (`rta`, défaut actif), calé sur la référence par la médiane.
- Verdict seulement après 3 s de jeu retenu. La prise s'accumule jusqu'à « Effacer » ; changer de référence garde la prise (comparer un même son à plusieurs références).
- Pas d'analyse pendant l'écoute de la référence (le micro l'entendrait).
- Conseils en mots d'oreille par zone (« Trop de graves (+7 dB). Baissez les basses. »).
- Pistes NON décidées, à ne pas coder sans accord : jouer par-dessus la référence au casque pendant l'analyse ; prise enregistrée pour comparer attaque et sustain ; résonances (pics étroits au-dessus de la courbe lissée) ; calibration du micro du téléphone ; plusieurs extraits mémorisés.

## Chiffres mesurés (Chromium headless, faux micro, pas le téléphone)
- Même son que la référence rejoué par le faux micro : proximité 94 à 96 %, zones à ±0,1 dB, accordage identique.
- +10 dB de low-shelf à 200 Hz : zone Graves à +7 dB, proximité 66 %.
- Démos v0.2 (vraies notes) lues à +13 c environ : les enregistrements Karoryfer sont de +6 à +42 c hauts selon la note. Normal, ne pas « corriger ».
- Une prise plus courte que la boucle de la référence peut fausser une zone (pop-punk : passages étouffés puis ouverts, aigus −8 dB après 7 s, −1 après 16 s).
- Bundle : 180 ko de JS (60 ko gzip) + worker 10 ko.

## Look and feel (identique à Holy Pitch!)
Tokens de la famille à l'identique. Référence en ambre (`--accent`), vous en cyan (`--voice`), verdicts vert / jaune / rouge. Sélecteur de référence à flèches ◀ ▶, pills, boutons ronds, gros bouton micro avec vumètre et trait du seuil. Réglages sous le premier écran. Écran d'import plein, avec entrée d'historique `#import` (le retour Android le ferme).

## Façon de travailler
- Une version semver par livraison, commit en français (ce qui change + comment c'est testé), push sur `main`, vérifier le run GitHub Actions.
- Tester avant de dire fini : `npm test`, puis `npm run build && npm run e2e`.
- Réglages du dépôt (Pages, etc.) : pas modifiables par Claude, donner les clics à faire.
- Réponses courtes : ce qui a changé, comment c'est vérifié, quoi tester sur le téléphone.
