const {
  compterInterventionsGrille,
  parseSemaineStr,
  calculerStatsHebdo,
  construireSpecVegaLite
} = require('../src/services/ef6_chart');
const { creerGrilleVide } = require('../src/services/ef5_generate');

describe('Tests unitaires EF6 - Statistiques et Graphiques', function () {
  beforeEach(function () {
    const grille1 = creerGrilleVide();
    // Intervention de 2 créneaux consécutifs (doit compter pour 1)
    grille1[0][0] = 'Infirmière(C.Gross)';
    grille1[1][0] = 'Infirmière(C.Gross)';
    // Seconde intervention le mardi (doit compter pour 1)
    grille1[4][1] = 'Aide ménagère(A.Dupont)';

    this.planningsTest = [
      {
        type: 'Dom',
        titulaire: 'M. Alberti',
        info: '55 rue Pinel',
        annee: 2026,
        semaineDebut: 20,
        semaineFin: 21,
        grille: grille1
      },
      {
        type: 'Int',
        titulaire: 'C.Gross',
        info: 'Infirmière',
        annee: 2026,
        semaineDebut: 20,
        semaineFin: 20,
        grille: grille1
      }
    ];
  });

  it('compte les interventions distinctes en fusionnant les créneaux consécutifs', function () {
    const nb = compterInterventionsGrille(this.planningsTest[0].grille);
    expect(nb).toBe(2);
  });

  it('parse correctement une chaîne de semaine AAAA-Snn', function () {
    expect(parseSemaineStr('2026-S20')).toEqual({ annee: 2026, numSemaine: 20, code: 202620 });
    expect(() => parseSemaineStr('2026-20')).toThrowError();
  });

  it("agrège les interventions de toute l'association sans double comptage Dom/Int", function () {
    const stats = calculerStatsHebdo(this.planningsTest, {});
    expect(stats).toEqual([
      { semaine: '2026-S20', interventions: 2 },
      { semaine: '2026-S21', interventions: 2 }
    ]);
  });

  it('filtre par personne et gère les erreurs de nom inconnu ou plage vide', function () {
    const stats = calculerStatsHebdo(this.planningsTest, { type: 'intervenant', nom: 'Gross' });
    expect(stats).toEqual([{ semaine: '2026-S20', interventions: 2 }]);

    expect(() => calculerStatsHebdo(this.planningsTest, { type: 'domicile', nom: 'Inconnu' })).toThrowError();
    expect(() => calculerStatsHebdo(this.planningsTest, { from: '2026-S30', to: '2026-S35' })).toThrowError();
  });

  it('construit une spécification Vega-Lite valide', function () {
    const spec = construireSpecVegaLite([{ semaine: '2026-S20', interventions: 2 }], { type: 'domicile', nom: 'M. Alberti' });
    expect(spec.mark.type).toBe('bar');
    expect(spec.data.values.length).toBe(1);
  });
});