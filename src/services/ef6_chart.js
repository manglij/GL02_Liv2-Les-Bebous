// ============================================================================
// ÉTAPE 1 : Imports, comptage des interventions et parsing des semaines
// ============================================================================

const fs = require('fs');
const path = require('path');

// Compte les interventions distinctes (les créneaux consécutifs identiques comptent pour 1)
function compterInterventionsGrille(grille) {
  let nb = 0;

  for (let jour = 0; jour < 7; jour++) {
    for (let creneau = 0; creneau < 48; creneau++) {
      const caseActuelle = grille[creneau][jour];
      const casePrecedente = creneau > 0 ? grille[creneau - 1][jour] : 'vide';

      if (caseActuelle !== 'vide' && caseActuelle !== casePrecedente) {
        nb++;
      }
    }
  }

  return nb;
}

// Convertit "AAAA-Snn" (ex: "2026-S20") en valeurs numériques comparables
function parseSemaineStr(semaineStr) {
  const match = /^(\d{4})-S(\d{1,2})$/i.exec(semaineStr);
  if (!match) {
    throw new Error(`Format de semaine invalide : "${semaineStr}". Attendu : AAAA-Snn (ex: 2026-S20).`);
  }
  const annee = parseInt(match[1], 10);
  const numSemaine = parseInt(match[2], 10);
  return { annee, numSemaine, code: annee * 100 + numSemaine };
}

// ============================================================================
// ÉTAPE 2 : Filtrage (personne ou association) et agrégation par semaine
// ============================================================================

function calculerStatsHebdo(plannings, { type, nom, from, to }) {
  if (type && !nom) {
    throw new Error('L’option --nom est obligatoire lorsque --type est fourni.');
  }

  let planningsFiltres = plannings;

  if (type) {
    const typeAttendu = type.toLowerCase() === 'domicile' ? 'Dom' : 'Int';
    const planningsDuType = plannings.filter((p) => p.type === typeAttendu);
    const candidats = [...new Set(planningsDuType.map((p) => p.titulaire))];
    const correspondances = candidats.filter((c) => c.toLowerCase().includes(nom.toLowerCase()));

    if (correspondances.length === 0) {
      throw new Error(`Personne inconnue : "${nom}". Candidats disponibles : ${candidats.join(', ') || 'aucun'}.`);
    }

    if (correspondances.length > 1) {
      const exact = correspondances.find((c) => c.toLowerCase() === nom.toLowerCase());
      if (!exact) {
        throw new Error(`Plusieurs personnes correspondent à "${nom}". Candidats : ${correspondances.join(', ')}.`);
      }
      planningsFiltres = planningsDuType.filter((p) => p.titulaire === exact);
    } else {
      planningsFiltres = planningsDuType.filter((p) => p.titulaire === correspondances[0]);
    }
  } else {
    // On filtre sur un seul côté (Dom en priorité) pour éviter de compter 2 fois les interventions
    const aDesDom = plannings.some((p) => p.type === 'Dom');
    planningsFiltres = plannings.filter((p) => p.type === (aDesDom ? 'Dom' : 'Int'));
  }

  const borneMin = from ? parseSemaineStr(from).code : -Infinity;
  const borneMax = to ? parseSemaineStr(to).code : Infinity;
  const compteurParSemaine = {};

  for (const planning of planningsFiltres) {
    const nbSemaine = compterInterventionsGrille(planning.grille);
    const annee = planning.annee || 2026;
    const debut = planning.semaineDebut;
    const fin = planning.semaineFin || debut;

    for (let s = debut; s <= fin; s++) {
      const codeSemaine = annee * 100 + s;
      if (codeSemaine >= borneMin && codeSemaine <= borneMax) {
        const label = `${annee}-S${String(s).padStart(2, '0')}`;
        compteurParSemaine[label] = (compteurParSemaine[label] || 0) + nbSemaine;
      }
    }
  }

  const donnees = Object.keys(compteurParSemaine)
    .sort()
    .map((semaine) => ({ semaine, interventions: compteurParSemaine[semaine] }));

  const total = donnees.reduce((acc, d) => acc + d.interventions, 0);
  if (donnees.length === 0 || total === 0) {
    throw new Error('Aucune intervention trouvée sur la plage choisie : aucun graphique produit.');
  }

  return donnees;
}

// ============================================================================
// ÉTAPE 3 : Construction de la spec Vega-Lite et export du graphique
// ============================================================================

// Construit la spécification Vega-Lite pure (testable unitairement sans écriture disque)
function construireSpecVegaLite(donneesGraphique, { type, nom }) {
  const sujetTitre = type ? `${nom} (${type})` : "Ensemble de l'association Adom";

  return {
    $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
    title: {
      text: `Interventions hebdomadaires - ${sujetTitre}`,
      subtitle: 'Source : Plannings PlanInfo (.pla) - Association Adom'
    },
    width: 650,
    height: 350,
    data: { values: donneesGraphique },
    mark: { type: 'bar', color: '#2b5c8f' },
    encoding: {
      x: { field: 'semaine', type: 'ordinal', title: 'Semaine', axis: { labelAngle: -45 } },
      y: { field: 'interventions', type: 'quantitative', title: "Nombre d'interventions" }
    }
  };
}

async function genererGraphiqueEF6(plannings, options, logger = console) {
  const { format = 'svg', out } = options;

  const formatsValides = ['svg', 'png', 'json'];
  if (!formatsValides.includes(format.toLowerCase())) {
    throw new Error(`Format "${format}" non pris en charge. Formats acceptés : svg, png, json.`);
  }

  const donneesGraphique = calculerStatsHebdo(plannings, options);

  logger.info("\n=== Nombre d'interventions par semaine ===");
  console.table(donneesGraphique);

  const specVegaLite = construireSpecVegaLite(donneesGraphique, options);

  try {
    const dossierParent = path.dirname(out);
    if (!fs.existsSync(dossierParent)) {
      fs.mkdirSync(dossierParent, { recursive: true });
    }

    const fmt = format.toLowerCase();
    if (fmt === 'json') {
      fs.writeFileSync(out, JSON.stringify(specVegaLite, null, 2), 'utf-8');
    } else {
        const vega = await import('vega');
        const vegaLite = await import('vega-lite');
        const specVega = vegaLite.compile(specVegaLite).spec;
        const view = new vega.View(vega.parse(specVega), { renderer: 'none' });

      if (fmt === 'svg') {
        const svg = await view.toSVG();
        fs.writeFileSync(out, svg, 'utf-8');
      } else if (fmt === 'png') {
        const canvas = await view.toCanvas();
        fs.writeFileSync(out, canvas.toBuffer('image/png'));
      }
    }

    logger.info(`Graphique généré avec succès : ${out}`);
  } catch (err) {
    throw new Error(`Impossible de créer le fichier à la destination indiquée (${out}) : ${err.message}`);
  }
}

module.exports = {
  compterInterventionsGrille,
  parseSemaineStr,
  calculerStatsHebdo,
  construireSpecVegaLite,
  genererGraphiqueEF6
};