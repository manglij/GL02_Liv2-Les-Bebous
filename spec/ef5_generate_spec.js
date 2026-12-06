const {
  creerGrilleVide,
  analyserCase,
  formaterContenuPla,
  inverserPlannings
} = require('../src/services/ef5_generate');

describe('Tests unitaires EF5 - Inversion et Génération de plannings', function () {
  it('extrait correctement le libellé et le nom entre parenthèses', function () {
    expect(analyserCase('Infirmière(C.Gross)')).toEqual({ avant: 'Infirmière', dedans: 'C.Gross' });
    expect(() => analyserCase('TexteSansParentheses')).toThrowError();
  });

  it('inverse un planning Domicile en planning Intervenant', function () {
    const grilleDom = creerGrilleVide();
    grilleDom[2][0] = 'Infirmière(C.Gross)';

    const source = [{
      type: 'Dom',
      titulaire: 'M. Alberti',
      info: '55 rue Pinel',
      annee: 2026,
      semaineDebut: 20,
      semaineFin: 20,
      grille: grilleDom
    }];

    const resultat = inverserPlannings(source);
    expect(resultat['C.Gross']).toBeDefined();
    expect(resultat['C.Gross'].info).toBe('Infirmière');
    expect(resultat['C.Gross'].semaines[20][2][0]).toBe('M. Alberti(55 rue Pinel)');
  });

  it("détecte un conflit d'horaire lorsque deux domiciles se chevauchent", function () {
    const g1 = creerGrilleVide();
    g1[2][0] = 'Infirmière(C.Gross)';
    const g2 = creerGrilleVide();
    g2[2][0] = 'Infirmière(C.Gross)';

    const sourcesConflit = [
      { type: 'Dom', titulaire: 'Client A', info: 'Rue 1', annee: 2026, semaineDebut: 20, semaineFin: 20, grille: g1 },
      { type: 'Dom', titulaire: 'Client B', info: 'Rue 2', annee: 2026, semaineDebut: 20, semaineFin: 20, grille: g2 }
    ];

    expect(() => inverserPlannings(sourcesConflit)).toThrowError(/Conflit d'horaire/);
  });

  it('formate correctement le contenu texte d’un fichier .pla', function () {
    const texte = formaterContenuPla('C.Gross', 'Infirmière', creerGrilleVide());
    const lignes = texte.trim().split('\n');
    expect(lignes[0]).toBe('### C.Gross -- Infirmière');
    expect(lignes[1]).toBe('Lundi;Mardi;Mercredi;Jeudi;Vendredi;Samedi;Dimanche');
    expect(lignes.length).toBe(50); // 2 lignes d'en-tête + 48 créneaux
  });
});