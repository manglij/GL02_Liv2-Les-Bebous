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