# GL02_Liv2-Les-Bebous
GL02 

## Imports de plannings

`VpfParser` expose `parsePla(data)`, `importPla(path, options)` et `importIcal(path, options)`.
Un planning parsé est retourné dans `planImport`, une matrice de 48 créneaux par 7 jours
(lundi à dimanche). Les cellules libres contiennent `vide`.

```js
const VpfParser = require('./VpfParser');

const parsed = VpfParser.parsePla(contenuPla);
const pla = VpfParser.importPla(cheminPla, { week: 2 });
const ical = VpfParser.importIcal(cheminIcs, {
  type: 'intervenant',
  name: 'C. Gross -- Infirmière',
  week: 2,
  out: dossierSortie
});
```

`importPla` enregistre le fichier sous `data_SujetA/planningInterv` ou
`data_SujetA/planningDom` selon son nom. `destinationRoot` permet de remplacer
`data_SujetA`. `importIcal` attend un répertoire `out` existant; `profession` et
`address` peuvent fournir les informations du titre. Le planning iCalendar est
sélectionné à partir du numéro de semaine ISO, dans l'année du premier événement.

Les deux imports sont aussi disponibles depuis le client :

```sh
node adomCli.js import-pla chemin/vers/planning.pla --week 2
node adomCli.js import-ical chemin/vers/agenda.ics --type intervenant --nom "C. Gross -- Infirmière" --week 2 --out dossier/sortie
node adomCli.js export-pla chemin/vers/export.pla
node adomCli.js export-ical chemin/vers/export.ics --year 2026
```

`import-pla` choisit le dossier de destination d'après le type indiqué dans le
nom du fichier. `import-ical` écrit le planning dans le dossier passé à `--out`.
Ces imports conservent le dernier planning importé. `export-pla` (alias
`exportPla`) écrit ce planning dans le fichier `.pla` indiqué, sans écraser un
fichier existant. `export-ical` (alias `exportIcal`) écrit le dernier planning
importé dans un fichier `.ics`; `--year` est obligatoire, car le `.pla` ne
contient pas d'année. Les heures sont exportées comme heures locales sans
fuseau explicite, et les créneaux contigus portant le même libellé sont réunis
en un événement.
