const fs = require('fs');
const path = require('path');

/**
 * Crée une grille neuve de 48 créneaux x 7 jours remplie de 'vide'.
 */
function creerGrilleVide() {
  return Array.from({ length: 48 }, () => Array(7).fill('vide'));
}

/**
 * Extrait les deux informations d'une case non vide.
 * Exemple : "Infirmière(C.Gross)" -> { avant: "Infirmière", dedans: "C.Gross" }
 */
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

/**
 * Formate un objet planning en texte au format .pla officiel.
 */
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