// ============================================================================
// ÉTAPE 1 : Outils de manipulation des grilles et formatage du texte .pla
// ============================================================================

const fs = require('fs');
const path = require('path');

function creerGrilleVide() {
  return Array.from({ length: 48 }, () => Array(7).fill('vide'));
}

// Extrait les infos avant et dans les parenthèses : "Infirmière(C.Gross)" -> { avant, dedans }
function analyserCase(texteCase) {
  const match = /^(.+?)\s*\((.+?)\)$/.exec(texteCase.trim());
  if (!match) {
    throw new Error(`Format de case invalide dans le planning : "${texteCase}". Attendu : "Info(Nom)".`);
  }
  return {
    avant: match[1].trim(),
    dedans: match[2].trim()
  };
}

// Reconstruit le contenu complet d'un fichier .pla (en-tête + jours + 48 créneaux)
function formaterContenuPla(titulaire, info, grille) {
  const lignes = [];
  lignes.push(`### ${titulaire} -- ${info}`);
  lignes.push('Lundi;Mardi;Mercredi;Jeudi;Vendredi;Samedi;Dimanche');

  for (let creneau = 0; creneau < 48; creneau++) {
    lignes.push(grille[creneau].join(';'));
  }

  return lignes.join('\n') + '\n';
}

module.exports = {
  creerGrilleVide,
  analyserCase,
  formaterContenuPla
};

// ============================================================================
// ÉTAPE 2 : Inversion des grilles Dom/Int et vérification des conflits horaires
// ============================================================================

function inverserPlannings(planningsSource) {
  const resultatParTitulaire = {};

  for (const planning of planningsSource) {
    const annee = planning.annee || 2026;
    const debut = planning.semaineDebut;
    const fin = planning.semaineFin || debut;

    for (let s = debut; s <= fin; s++) {
      for (let jour = 0; jour < 7; jour++) {
        for (let creneau = 0; creneau < 48; creneau++) {
          const contenu = planning.grille[creneau][jour];
          if (contenu === 'vide') continue;

          // Le nom entre parenthèses devient le nouveau titulaire du planning généré
          const { avant, dedans } = analyserCase(contenu);
          const nouveauTitulaire = dedans;
          const nouvelleInfo = avant;
          const nouvelleCase = `${planning.titulaire}(${planning.info})`;

          if (!resultatParTitulaire[nouveauTitulaire]) {
            resultatParTitulaire[nouveauTitulaire] = {
              titulaire: nouveauTitulaire,
              info: nouvelleInfo,
              annee,
              semaines: {}
            };
          }

          if (!resultatParTitulaire[nouveauTitulaire].semaines[s]) {
            resultatParTitulaire[nouveauTitulaire].semaines[s] = creerGrilleVide();
          }

          const grilleCible = resultatParTitulaire[nouveauTitulaire].semaines[s];

          // Vérifie qu'aucune autre intervention n'occupe déjà ce créneau
          if (grilleCible[creneau][jour] !== 'vide' && grilleCible[creneau][jour] !== nouvelleCase) {
            throw new Error(
              `Conflit d'horaire détecté pour ${nouveauTitulaire} (semaine ${s}, jour ${jour + 1}, créneau ${creneau}) : ` +
              `"${grilleCible[creneau][jour]}" chevauche "${nouvelleCase}".`
            );
          }

          grilleCible[creneau][jour] = nouvelleCase;
        }
      }
    }
  }

  return resultatParTitulaire;
}


// ============================================================================
// ÉTAPE 3 : Fusion des semaines consécutives identiques et écriture des fichiers
// ============================================================================

function grillesIdentiques(g1, g2) {
  return JSON.stringify(g1) === JSON.stringify(g2);
}

function nettoyerNomFichier(nom) {
  return nom.replace(/[^a-zA-Z0-9_-]/g, '');
}

function genererPlanningsEF5(plannings, options) {
  const { type, out } = options;

  if (!type || !['intervenant', 'domicile'].includes(type.toLowerCase())) {
    throw new Error('Option --type invalide ou manquante. Attendu : "intervenant" ou "domicile".');
  }
  if (!out) {
    throw new Error('Option --out obligatoire pour indiquer le dossier de sortie.');
  }

  const typeSourceAttendu = type.toLowerCase() === 'intervenant' ? 'Dom' : 'Int';
  const prefixeFichier = type.toLowerCase() === 'intervenant' ? 'Int' : 'Dom';

  const planningsSource = plannings.filter((p) => p.type === typeSourceAttendu);
  if (planningsSource.length === 0) {
    throw new Error(`Aucun planning source de type "${typeSourceAttendu}" trouvé pour générer les plannings "${type}".`);
  }

  const donneesInversees = inverserPlannings(planningsSource);

  if (!fs.existsSync(out)) {
    fs.mkdirSync(out, { recursive: true });
  }

  const fichiersGeneres = [];

  for (const cle in donneesInversees) {
    const personne = donneesInversees[cle];
    const numsSemaines = Object.keys(personne.semaines).map(Number).sort((a, b) => a - b);

    let i = 0;
    while (i < numsSemaines.length) {
      const semDebut = numsSemaines[i];
      let semFin = semDebut;
      const grilleCourante = personne.semaines[semDebut];

      // Regroupe les semaines consécutives si leur planning est strictement identique
      while (
        i + 1 < numsSemaines.length &&
        numsSemaines[i + 1] === semFin + 1 &&
        grillesIdentiques(grilleCourante, personne.semaines[numsSemaines[i + 1]])
      ) {
        semFin = numsSemaines[i + 1];
        i++;
      }

      const nomPropre = nettoyerNomFichier(personne.titulaire);
      const plageStr = semDebut === semFin
        ? `S${String(semDebut).padStart(2, '0')}`
        : `S${String(semDebut).padStart(2, '0')}_${String(semFin).padStart(2, '0')}`;

      const nomFichier = `${prefixeFichier}_${plageStr}_${nomPropre}.pla`;
      const cheminComplet = path.join(out, nomFichier);
      const contenuTexte = formaterContenuPla(personne.titulaire, personne.info, grilleCourante);

      fs.writeFileSync(cheminComplet, contenuTexte, 'utf-8');
      fichiersGeneres.push(cheminComplet);
      i++;
    }
  }

  console.log(`${fichiersGeneres.length} fichier(s) planning généré(s) dans "${out}" :`);
  fichiersGeneres.forEach((f) => console.log(`  - ${f}`));

  return fichiersGeneres;
}

module.exports = {
  creerGrilleVide,
  analyserCase,
  formaterContenuPla,
  inverserPlannings,
  genererPlanningsEF5
};