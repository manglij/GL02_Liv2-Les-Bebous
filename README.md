# AdomCli — Outil de gestion et de visualisation de plannings VPF

Application en ligne de commande (CLI) développée en Node.js permettant d'analyser, manipuler, générer et visualiser des plannings d'intervention et de domiciles au format VPF (`.pla`).

---

## 1. Installation et dépendances

### Prérequis
* **Node.js** (version 18 ou supérieure recommandée)
* **npm**

### Dépendances principales
D'après le fichier `package.json`, le projet repose sur les bibliothèques suivantes :
* `@caporal/core` : création de l'interface en ligne de commande (commandes, options, aide intégrée).
* `vega` / `vega-lite` (ou bibliothèque de rendu graphique selon configuration) : génération des graphiques et visualisations statistiques (EF6).
* `jasmine` (dépendance de développement) : exécution des tests unitaires.

### Installation
1. Cloner le dépôt ou extraire l'archive du projet.
2. Se placer à la racine du répertoire contenant `package.json` :
```bash
   cd gl02_liv2-les-bebous 
```
3. Installer les dépendances :
```bash
npm install
```



<<<<<<< HEAD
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
=======
---

## 2. Utilisation et aide

L'application s'exécute via Node.js à partir du point d'entrée `adomCli.js`.

### Afficher l'aide générale et la liste des commandes

```bash
node adomCli.js --help

```

### Afficher l'aide d'une commande spécifique

```bash
node adomCli.js <nom_commande> --help

```

### Exemples de commandes disponibles

* **Vérifier / parser un fichier planning :**
```bash
node adomCli.js check data_SujetA/planningDom/S1_19_Dom_Alberti.pla

```


* **Générer un fichier planning / export (EF5) :**
```bash
node adomCli.js generate --help

```


* **Générer un graphique de statistiques / répartition (EF6) :**
```bash
node adomCli.js chart --help

```



---

## 3. Jeux de données fournis

Le dossier `data_SujetA/` contient les jeux de données de test au format `.pla` répartis en deux catégories :

* **`data_SujetA/planningDom/`** (Plannings par domicile) :
* `S1_19_Dom_Alberti.pla` (semaines 1 à 19)
* `S20_Dom_Alberti.pla` (semaine 20)
* `S21_52_Dom_Alberti.pla` (semaines 21 à 52)


* **`data_SujetA/planningInterv/`** (Plannings par intervenant) :
* `S1_19_Int_Gros.pla` (semaines 1 à 19)
* `S20_Int_Gross.pla` (semaine 20)
* `S21_52_Int_Gross.pla` (semaines 21 à 52)



---

## 4. Tests unitaires

Les tests sont implémentés avec **Jasmine** dans le répertoire `spec/` (`spec/ef5_generate_spec.js` et `spec/ef6_chart_spec.js`).

Pour lancer l'ensemble de la suite de tests :

```bash
npm test

```

*(ou directement via `npx jasmine`)*

---

## 5. Écarts éventuels au cahier des charges

* **Format de sortie des graphiques (EF6) :** Selon l'environnement d'exécution (absence de serveur graphique), les graphiques générés par `src/services/ef6_chart.js` sont exportés sous forme de fichiers image/HTML/SVG locaux plutôt qu'affichés directement dans le terminal.
* **Tolérance syntaxique du parseur (`VpfParser.js`) :** Le parseur gère les variations mineures de formatage présentes dans les jeux de données fournis (ex. : casse ou orthographe des noms de fichiers/intervenants comme `Gros` / `Gross`) et signale les anomalies sans interrompre brutalement l'exécution lorsque cela est récupérable.
* **Organisation modulaire :** Les fonctionnalités d'extension ont été isolées dans `src/services/` (`ef5_generate.js`, `ef6_chart.js`) afin de séparer la logique métier de l'interface CLI (`adomCli.js`) et faciliter les tests unitaires.


>>>>>>> d2cca946507d7ec120404f136ee8a634b9cf2131
