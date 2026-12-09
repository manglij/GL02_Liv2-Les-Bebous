const fs = require('fs');
const path = require('path');
const { randomBytes } = require('crypto');
const { program } = require('@caporal/core');
const { creerGrilleVide, genererPlanningsEF5 } = require('./src/services/ef5_generate');
const { genererGraphiqueEF6 } = require('./src/services/ef6_chart');
const VpfParser = require('./VpfParser');

const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const ETAT_IMPORT = path.join(__dirname, '.adomCli-import.json');
const CASE = /^(.+?)\s*\((.+)\)$/;
const norm = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();
const heure = (s) => `${String(Math.floor(s / 2)).padStart(2, '0')}:${s % 2 ? '30' : '00'}`;
const plages = (l) => [...new Set(l)].sort((a, b) => a - b)
  .reduce((r, w) => (w === r.at(-1)?.[1] + 1 ? (r.at(-1)[1] = w, r) : [...r, [w, w]]), [])
  .map(([a, b]) => (a === b ? a : `${a}-${b}`)).join(', ');

function lire(chemin) {
  const m = /^S([1-9]\d?)(?:_([1-9]\d?))?_(Dom|Int)_[\p{L}-]+\.pla$/u.exec(path.basename(chemin));
  if (!m) throw new Error('nom de fichier invalide (ex. S21_52_Int_Gross.pla)');
  const debut = +m[1];
  const fin = +(m[2] || m[1]);
  if (fin > 53 || debut > fin) throw new Error('semaines invalides');
  const lignes = fs.readFileSync(chemin, 'utf8').split(/\r?\n/);
  if (lignes.at(-1) === '') lignes.pop();
  if (lignes.length !== 50) throw new Error(`${lignes.length} lignes au lieu de 50`);
  const titre = /^###\s+(.+?)\s+--\s+(.+)$/.exec(lignes[0]);
  if (!titre) throw new Error('ligne 1 : titre invalide');
  if (lignes[1] !== JOURS.join(';')) throw new Error('ligne 2 : ligne des jours invalide');
  const missions = [];
  lignes.slice(2).forEach((ligne, slot) => {
    const cases = (ligne.endsWith(';') ? ligne.slice(0, -1) : ligne).split(';');
    if (cases.length !== 7) throw new Error(`ligne ${slot + 3} : 7 cases attendues`);
    cases.forEach((c, jour) => {
      if (c === 'vide') return;
      const k = CASE.exec(c);
      if (!k) throw new Error(`ligne ${slot + 3} : case invalide « ${c} »`);
      missions.push(m[3] === 'Dom'
        ? { dom: titre[1], adresse: titre[2], interv: k[2], metier: k[1], jour, slot }
        : { dom: k[1], adresse: k[2], interv: titre[1], metier: titre[2], jour, slot });
    });
  });
  return { type: m[3], debut, fin, proprio: titre[1], adresse: titre[2], missions };
}

function fichiers(chemin) {
  if (!fs.existsSync(chemin)) {
    console.log(`Introuvable : ${chemin}`);
    return [];
  }
  if (fs.statSync(chemin).isDirectory()) return fs.readdirSync(chemin).sort().flatMap((n) => fichiers(path.join(chemin, n)));
  return chemin.endsWith('.pla') ? [chemin] : [];
}

function charger(entrees) {
  const plannings = [];
  for (const f of entrees.flatMap(fichiers)) {
    try {
      plannings.push(lire(f));
    } catch (e) {
      console.log(`Ignoré ${path.basename(f)} : ${e.message}`);
    }
  }
  return plannings;
}

function fusionner(plannings, semaine) {
  const carte = new Map();
  for (const p of plannings) {
    for (let w = Math.max(p.debut, semaine || 1); w <= Math.min(p.fin, semaine || 53); w++) {
      for (const m of p.missions) carte.set(`${w}|${m.jour}|${m.slot}|${norm(m.interv)}|${norm(m.dom)}`, { ...m, semaine: w });
    }
  }
  return [...carte.values()];
}

function conflits(entrees) {
  const plannings = charger(entrees);
  if (plannings.length < 2) {
    console.log('Il faut au moins deux plannings valides. Usage : node adomCli.js conflicts <fichiers ou dossier>');
    return 2;
  }
  const parCreneau = new Map();
  for (const m of fusionner(plannings)) {
    const k = `${m.semaine}|${m.jour}|${m.slot}`;
    parCreneau.set(k, [...(parCreneau.get(k) || []), m]);
  }
  const trouves = new Map();
  for (const liste of parCreneau.values()) {
    for (const [acteur, autre, texte] of [['interv', 'dom', "l'intervenant"], ['dom', 'interv', 'le domicile']]) {
      const groupes = new Map();
      for (const m of liste) {
        const g = groupes.get(norm(m[acteur])) || { nom: m[acteur], autres: new Map() };
        g.autres.set(norm(m[autre]), m[autre]);
        groupes.set(norm(m[acteur]), g);
      }
      for (const g of groupes.values()) {
        if (g.autres.size < 2) continue;
        const { jour, slot, semaine } = liste[0];
        const cle = `${texte} ${g.nom} : ${[...g.autres.values()].sort().join(' ; ')} | ${JOURS[jour]} ${heure(slot)}-${heure(slot + 1)}`;
        trouves.set(cle, [...(trouves.get(cle) || []), semaine]);
      }
    }
  }
  if (!trouves.size) console.log('Aucun conflit détecté.');
  for (const [cle, semaines] of trouves) console.log(`Conflit, semaine(s) ${plages(semaines)} | ${cle}`);
  return trouves.size ? 1 : 0;
}

function semaineIso(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '');
  const d = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (!d || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
  const jour = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - jour + 3);
  const premier = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return { jour, semaine: 1 + Math.round(((d - premier) / 86400000 - 3 + ((premier.getUTCDay() + 6) % 7)) / 7) };
}

function recherche(dossier, date, h) {
  const d = semaineIso(date);
  const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(h || '');
  if (!dossier || !d || !t) {
    console.log('Usage : node adomCli.js search <dossier> --date AAAA-MM-JJ --heure HH:MM');
    return 2;
  }
  const slot = +t[1] * 2 + (+t[2] >= 30 ? 1 : 0);
  const plannings = charger([dossier]);
  if (!plannings.length) return 2;
  const res = fusionner(plannings, d.semaine).filter((m) => m.jour === d.jour && m.slot === slot);
  const quand = `${JOURS[d.jour]} ${date} (semaine ${d.semaine}), ${heure(slot)}-${heure(slot + 1)}`;
  if (!res.length) console.log(`Aucune intervention : ${quand}`);
  else console.log(`${res.length} intervention(s) : ${quand}`);
  for (const m of res) console.log(`  - ${m.dom}, ${m.adresse} | ${m.interv} | ${m.metier}`);
  return 0;
}

function graphique(dossier, o) {
  const w = /^(\d{4})-S(\d{2})$/.exec(o.week || '');
  const format = o.format || 'svg';
  if (!dossier || !o.nom || !w || !o.out || !['svg', 'json'].includes(format)) {
    console.log('Usage : node adomCli.js chart-daily <dossier> --nom Alberti --week 2026-S45 [--format svg|json] --out fichier');
    return 2;
  }
  const semaine = +w[2];
  const plannings = charger([dossier]);
  const doms = plannings.filter((p) => p.type === 'Dom');
  const noms = [...new Set(doms.filter((p) => norm(p.proprio).includes(norm(o.nom))).map((p) => p.proprio))];
  if (noms.length !== 1) {
    console.log(noms.length ? `Plusieurs bénéficiaires : ${noms.join(' ; ')}` : `Bénéficiaire inconnu : ${o.nom}`);
    return 2;
  }
  if (!doms.some((p) => p.proprio === noms[0] && p.debut <= semaine && semaine <= p.fin)) {
    console.log(`Aucun planning de ${noms[0]} ne couvre la semaine ${semaine}`);
    return 2;
  }
  const missions = fusionner(plannings, semaine).filter((m) => norm(m.dom) === norm(noms[0]));
  const donnees = JOURS.map((jour, j) => {
    const intervenants = [...new Set(missions.filter((m) => m.jour === j).map((m) => m.interv))];
    return { jour, nombre: intervenants.length, intervenants };
  });
  const titre = `Intervenants par jour - ${noms[0]} - ${o.week}`;
  const max = Math.max(1, ...donnees.map((d) => d.nombre));
  const barres = donnees.map((d, i) => {
    const h = (d.nombre / max) * 200;
    const x = 75 + i * 70;
    return `<rect x="${x - 25}" y="${250 - h}" width="50" height="${h}" fill="#2f6f9f"/>`
      + `<text x="${x}" y="${242 - h}" text-anchor="middle">${d.nombre}</text>`
      + `<text x="${x}" y="272" text-anchor="middle">${d.jour}</text>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="570" height="300" font-family="sans-serif" font-size="13">`
    + `<text x="285" y="25" text-anchor="middle" font-size="16">${titre}</text>${barres}</svg>`;
  const spec = {
    $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
    title: titre,
    data: { values: donnees.map(({ jour, nombre }) => ({ jour, nombre })) },
    mark: 'bar',
    encoding: {
      x: { field: 'jour', type: 'ordinal', sort: JOURS },
      y: { field: 'nombre', type: 'quantitative', axis: { tickMinStep: 1 } },
    },
  };
  try {
    fs.writeFileSync(o.out, format === 'svg' ? svg : JSON.stringify(spec, null, 2));
  } catch (e) {
    console.log(`Impossible d'écrire « ${o.out} »`);
    return 2;
  }
  for (const d of donnees) console.log(`${d.jour.padEnd(9)} : ${d.nombre}${d.nombre ? ' - ' + d.intervenants.join(', ') : ''}`);
  console.log(`Graphique écrit : ${o.out}`);
  return 0;
}

// ============================================================================
// ADAPTATEUR POUR LES SERVICES EF5 / EF6
// ============================================================================
function convertirVersGrilles(planningsParses) {
  return planningsParses.map((p) => {
    const grille = creerGrilleVide();
    for (const m of p.missions) {
      grille[m.slot][m.jour] = p.type === 'Dom'
        ? `${m.metier}(${m.interv})`
        : `${m.dom}(${m.adresse})`;
    }
    return {
      type: p.type,
      titulaire: p.proprio,
      info: p.adresse || '',
      annee: 2026,
      semaineDebut: p.debut,
      semaineFin: p.fin,
      grille
    };
  });
}


// POINT D'ENTRÉE CLI 

const [cmd, ...args] = process.argv.slice(2);

if (cmd === 'conflicts' || cmd === 'search' || cmd === 'chart-daily') {
  const pos = [];
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) opts[args[i].slice(2)] = args[++i];
    else pos.push(args[i]);
  }
  if (cmd === 'conflicts') process.exitCode = conflits(pos);
  else if (cmd === 'search') process.exitCode = recherche(pos[0], opts.date, opts.heure);
  else if (cmd === 'chart-daily') process.exitCode = graphique(pos[0], opts);
} else {
  program
    .version('1.0.0')
    .description('CLI Adom - Commandes de génération et visualisation (EF5 / EF6)')

    .command('generate', 'Génère automatiquement les plannings complémentaires (Dom <-> Int)')
    .argument('<entrees...>', 'Fichiers .pla ou dossiers sources')
    .option('--type <type>', 'Type de planning à générer (intervenant ou domicile)', { required: true })
    .option('--out <dossier>', 'Dossier de destination des fichiers générés', { required: true })
    .action(async ({ args, options, logger }) => {
      try {
        const planningsParses = charger(args.entrees);
        if (!planningsParses.length) {
          logger.error('Aucun fichier .pla valide trouvé.');
          process.exitCode = 2;
          return;
        }
        const planningsGrilles = convertirVersGrilles(planningsParses);
        await genererPlanningsEF5(planningsGrilles, options);
      } catch (err) {
        logger.error(`Erreur lors de la génération : ${err.message}`);
        process.exitCode = 1;
      }
    })

    .command('chart', "Génère un graphique d'évolution hebdomadaire des interventions")
    .argument('<entrees...>', 'Fichiers .pla ou dossiers sources')
    .option('--type <type>', 'Filtrer par type (intervenant ou domicile)')
    .option('--nom <nom>', 'Nom de la personne (obligatoire si --type est fourni)')
    .option('--from <semaine>', 'Semaine de début (ex: 2026-S20)')
    .option('--to <semaine>', 'Semaine de fin (ex: 2026-S25)')
    .option('--format <format>', 'Format de sortie (svg, png ou json)', { default: 'svg' })
    .option('--out <fichier>', 'Chemin du fichier graphique en sortie', { required: true })
    .action(async ({ args, options, logger }) => {
      try {
        const planningsParses = charger(args.entrees);
        if (!planningsParses.length) {
          logger.error('Aucun fichier .pla valide trouvé.');
          process.exitCode = 2;
          return;
        }
        const planningsGrilles = convertirVersGrilles(planningsParses);
        await genererGraphiqueEF6(planningsGrilles, options, logger);
      } catch (err) {
        logger.error(`Erreur lors de la génération du graphique : ${err.message}`);
        process.exitCode = 1;
      }
    });

  if (cmd === 'generate' || cmd === 'chart') program.run();
function importerPla(fichier, options) {
  if (!fichier || !options.week) {
    console.log('Usage : node adomCli.js import-pla <fichier.pla> --week <numero>');
    return 2;
  }
  try {
    const planning = lire(fichier);
    const semaine = Number(String(options.week).replace(/^S/i, ''));
    if (!Number.isInteger(semaine) || semaine < planning.debut || semaine > planning.fin) {
      throw new Error('la semaine demandée ne correspond pas au fichier .pla');
    }
    const parsed = VpfParser.parsePla(fs.readFileSync(fichier, 'utf8'));
    sauvegarderImport(parsed, planning.type === 'Int' ? 'intervenant' : 'domicile', semaine);
    console.log(`Planning chargé en mémoire persistante : ${parsed.title}, semaine ${semaine}`);
    return 0;
  } catch (e) {
    console.log(`Import .pla impossible : ${e.message}`);
    return 2;
  }
}

function importerIcal(fichier, options) {
  if (!fichier || !options.type || !options.nom || !options.week || !options.out) {
    console.log('Usage : node adomCli.js import-ical <fichier.ics> --type <intervenant|domicile> --nom <titulaire> --week <numero> --out <dossier>');
    return 2;
  }
  try {
    const resultat = VpfParser.importIcal(fichier, {
      type: options.type,
      name: options.nom,
      week: options.week,
      out: options.out,
    });
    const parsed = VpfParser.parsePla(fs.readFileSync(resultat.path, 'utf8'));
    sauvegarderImport(parsed, options.type.toLowerCase(), Number(String(options.week).replace(/^S/i, '')));
    console.log(resultat.message);
    console.log('Le dernier planning importé est conservé pour export.');
    return 0;
  } catch (e) {
    console.log(`Import iCalendar impossible : ${e.message}`);
    return 2;
  }
}

function sauvegarderImport(parsed, type, semaine) {
  const etat = {
    version: 1,
    type,
    semaine,
    title: parsed.title,
    detail: parsed.detail,
    planImport: parsed.planImport,
  };
  fs.writeFileSync(ETAT_IMPORT, JSON.stringify(etat), 'utf8');
}

function lireEtatImport() {
  if (!fs.existsSync(ETAT_IMPORT)) throw new Error('aucun planning importé à exporter');
  const etat = JSON.parse(fs.readFileSync(ETAT_IMPORT, 'utf8'));
  if (etat.version !== 1 || typeof etat.title !== 'string' || typeof etat.detail !== 'string' ||
      !Array.isArray(etat.planImport) || etat.planImport.length !== 48 ||
      etat.planImport.some((ligne) => !Array.isArray(ligne) || ligne.length !== 7 ||
        ligne.some((cellule) => typeof cellule !== 'string'))) {
    throw new Error('données du planning importé invalides');
  }
  return etat;
}

function exporterPla(fichier) {
  if (!fichier) {
    console.log('Usage : node adomCli.js export-pla <fichier.pla>');
    return 2;
  }
  try {
    if (path.extname(fichier).toLowerCase() !== '.pla') {
      throw new Error('le fichier de destination doit être au format .pla');
    }
    const etat = lireEtatImport();
    const contenu = [
      `### ${etat.title} -- ${etat.detail}`,
      JOURS.join(';'),
      ...etat.planImport.map((ligne) => `${ligne.join(';')};`),
    ].join('\r\n') + '\r\n';
    VpfParser.parsePla(contenu);
    fs.writeFileSync(fichier, contenu, { encoding: 'utf8', flag: 'wx' });
    console.log(`Planning exporté : ${fichier}`);
    return 0;
  } catch (e) {
    console.log(`Export .pla impossible : ${e.message}`);
    return 2;
  }
}


function echapperIcal(texte) {
  return String(texte).replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;').replace(/,/g, '\\,');
}

function plierLigneIcal(ligne) {
  const lignes = [];
  let actuelle = '';
  let octets = 0;
  for (const caractere of ligne) {
    const taille = Buffer.byteLength(caractere, 'utf8');
    if (octets + taille > 75) {
      lignes.push(actuelle);
      actuelle = ` ${caractere}`;
      octets = 1 + taille;
    } else {
      actuelle += caractere;
      octets += taille;
    }
  }
  lignes.push(actuelle);
  return lignes.join('\r\n');
}

function lundiIso(annee, semaine) {
  const lundi = new Date(Date.UTC(annee, 0, 4));
  lundi.setUTCDate(lundi.getUTCDate() - ((lundi.getUTCDay() + 6) % 7) + (semaine - 1) * 7);
  const jeudi = new Date(lundi);
  jeudi.setUTCDate(jeudi.getUTCDate() + 3);
  if (jeudi.getUTCFullYear() !== annee) throw new Error(`la semaine ${semaine} n'existe pas en ${annee}`);
  return lundi;
}

function formaterDateIcal(date) {
  const deux = (n) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}${deux(date.getUTCMonth() + 1)}${deux(date.getUTCDate())}T${deux(date.getUTCHours())}${deux(date.getUTCMinutes())}${deux(date.getUTCSeconds())}`;
}

function exporterIcal(fichier, options) {
  if (!fichier || !options.year) {
    console.log('Usage : node adomCli.js export-ical <fichier.ics> --year <année>');
    return 2;
  }
  try {
    if (path.extname(fichier).toLowerCase() !== '.ics') {
      throw new Error('le fichier de destination doit être au format .ics');
    }
    if (!/^\d{4}$/.test(String(options.year)) || Number(options.year) < 1900) {
      throw new Error('l’année doit être indiquée sur 4 chiffres (au moins 1900)');
    }
    const etat = lireEtatImport();
    const annee = Number(options.year);
    if (!Number.isInteger(etat.semaine) || etat.semaine < 1 || etat.semaine > 53) {
      throw new Error('semaine invalide dans le planning importé');
    }
    const lundi = lundiIso(annee, etat.semaine);
    const lignes = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Adom//Planning//FR',
      'CALSCALE:GREGORIAN',
      `X-WR-CALNAME:${echapperIcal(`${etat.title} - semaine ${etat.semaine}`)}`,
    ];
    const horodatage = `${formaterDateIcal(new Date())}Z`;
    let nombreEvenements = 0;

    for (let jour = 0; jour < 7; jour++) {
      let slot = 0;
      while (slot < 48) {
        const resume = etat.planImport[slot][jour];
        if (resume === 'vide') {
          slot++;
          continue;
        }
        const debutSlot = slot;
        while (slot < 48 && etat.planImport[slot][jour] === resume) slot++;
        const debut = new Date(lundi.getTime() + ((jour * 48 + debutSlot) * 30 * 60000));
        const fin = new Date(lundi.getTime() + ((jour * 48 + slot) * 30 * 60000));
        lignes.push(
          'BEGIN:VEVENT',
          `UID:${randomBytes(16).toString('hex')}@adom.local`,
          `DTSTAMP:${horodatage}`,
          `DTSTART:${formaterDateIcal(debut)}`,
          `DTEND:${formaterDateIcal(fin)}`,
          `SUMMARY:${echapperIcal(resume)}`,
          `DESCRIPTION:${echapperIcal(`${etat.title} -- ${etat.detail}`)}`,
          'END:VEVENT',
        );
        nombreEvenements++;
      }
    }
    if (!nombreEvenements) throw new Error('le planning importé ne contient aucun événement à exporter');
    lignes.push('END:VCALENDAR');
    fs.writeFileSync(fichier, lignes.map(plierLigneIcal).join('\r\n') + '\r\n', { encoding: 'utf8', flag: 'wx' });
    console.log(`Planning exporté en iCalendar (${nombreEvenements} événement(s)) : ${fichier}`);
    return 0;
  } catch (e) {
    console.log(`Export iCalendar impossible : ${e.message}`);
    return 2;
  }
}

if (cmd !== 'generate' && cmd !== 'chart') {
  const [cmd, ...args] = process.argv.slice(2);
  const pos = [];
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) opts[args[i].slice(2)] = args[++i];
    else pos.push(args[i]);
  }
  if (cmd === 'conflicts') process.exitCode = conflits(pos);
  else if (cmd === 'search') process.exitCode = recherche(pos[0], opts.date, opts.heure);
  else if (cmd === 'chart-daily') process.exitCode = graphique(pos[0], opts);
  else if (cmd === 'import-pla') process.exitCode = importerPla(pos[0], opts);
  else if (cmd === 'import-ical') process.exitCode = importerIcal(pos[0], opts);
  else if (cmd === 'export-pla' || cmd === 'exportPla') process.exitCode = exporterPla(pos[0]);
  else if (cmd === 'export-ical' || cmd === 'exportIcal') process.exitCode = exporterIcal(pos[0], opts);
  else {
    console.log('Commandes : conflicts, search, chart-daily, import-pla, import-ical, export-pla (exportPla), export-ical (exportIcal)');
    process.exitCode = 2;
  }
}}
