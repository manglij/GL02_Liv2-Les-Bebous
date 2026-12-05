const fs = require('fs');
const path = require('path');
const vega = require('vega');
const vegaLite = require('vega-lite');

/**
 Compte les interventions distinctes dans une grille de 48 créneaux x 7 jours.
 Deux cases consécutives identiques dans une même colonne comptent pour 1 seule intervention.
 */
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

/**
 * Convertit "2026-S20" en objet comparable { annee: 2026, numSemaine: 20, code: 202620 }
 */
function parseSemaineStr(semaineStr) {
  const match = /^(\d{4})-S(\d{1,2})$/i.exec(semaineStr);
  if (!match) {
    throw new Error(`Format de semaine invalide : "${semaineStr}". Attendu : AAAA-Snn (ex: 2026-S20).`);
  }
  const annee = parseInt(match[1], 10);
  const numSemaine = parseInt(match[2], 10);
  return { annee, numSemaine, code: annee * 100 + numSemaine };
}

module.exports = {
  compterInterventionsGrille,
  parseSemaineStr
};