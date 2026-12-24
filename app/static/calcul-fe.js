/* Calcul fonds euros → tontines : UNE SEULE version, utilisée par la Cartographie, le formulaire /optimisation et la présentation client.
   Montants en centimes. c = {V: valeur, F: fonds euros, O: obligations court terme}, p = part de fonds euros visée en %, s = part réorientée qui reste dans le contrat.
   Barème : communiqué Le Conservateur du 22/01/2026 (taux 2025, nets de frais de gestion, avant prélèvements). La part d'unités de compte ET l'encours
   s'apprécient PAR CLIENT, tous contrats réunis : un seul taux pour tous les contrats. À changer ici quand le barème 2026 sort. */
const CalculFE = (() => {
  const BAREME = [
    {min:70,max:1000,lab:"70 % et +",r:[4.00,4.25]},
    {min:60,max:70,lab:"60 à 70 %",r:[3.75,4.00]},
    {min:50,max:60,lab:"50 à 60 %",r:[3.25,3.50]},
    {min:40,max:50,lab:"40 à 50 %",r:[2.00,2.25]},
    {min:-1000,max:40,lab:"< 40 %",r:[1.10,1.10]}];
  const tierIdx = uc => { const u = uc * 100 + 1e-9; return BAREME.findIndex(b => u >= b.min && u < b.max); };
  const rate = (uc, enc) => BAREME[tierIdx(uc)].r[enc < 15000000 ? 0 : 1];
  const split = (c, x, s) => { const M = c.O + x, St = Math.round(s * M); return {M, St, Rt: M - St}; };
  function sortieFE(c, p, s) {
    const P10 = Math.round(p * 10), q = p / 100, k = 1 - s, n = c.F - q * (c.V - k * c.O);
    let x = n > 0 ? Math.round(n / (1 - q * k)) : 0; x = Math.max(0, Math.min(x, c.F));
    const ok = x => (c.F - x) * 1000 <= P10 * (c.V - split(c, x, s).Rt);
    while (x < c.F && !ok(x)) x++; while (x > 0 && ok(x - 1)) x--; return x;
  }
  // Sans autre UC que l'oblig. court terme, un rachat seul ne peut pas atteindre la cible (il faudrait tout racheter) : contrat laissé tel quel.
  const bloque = (c, s) => s <= 0 && c.V - c.F - c.O < 50;
  function reorienter(c, p, s) {
    if (bloque(c, s)) return {x: 0, O: 0, M: 0, St: 0, Rt: 0, Fn: c.F, Vn: c.V, bloque: true};
    const x = sortieFE(c, p, s), d = split(c, x, s);
    return {x, O: c.O, ...d, Fn: c.F - x, Vn: c.V - d.Rt, bloque: false};
  }
  // Taux du client avant / après, à partir de tous ses contrats
  // t1 = effet de la sortie des seules obligations court terme : le contrat rétrécit, la part de fonds euros monte, le taux peut baisser
  function taux(rows) {   // rows : [{c, O, Fn, Vn}]
    const t = f => rows.reduce((a, r) => a + f(r), 0), V = t(r => r.c.V), F = t(r => r.c.F), Vn = t(r => r.Vn), Fn = t(r => r.Fn), V1 = V - t(r => r.O);
    return {V, F, Vn, Fn, t0: V > 0 ? rate(1 - F / V, V) : 0, t1: V1 > 0 ? rate(1 - F / V1, V1) : 0, t2: Vn > 0 ? rate(1 - Fn / Vn, Vn) : 0};
  }
  // Répartition d'un montant sorti entre des années de tontine, à parts égales (dernière année = arrondi). annees : [2033, …] → {2033: centimes}
  function repartir(M, annees) {
    const ys = [...new Set(annees)].sort((a, b) => a - b), o = {}; if (!ys.length || M <= 0) return o;
    const base = Math.floor(M / ys.length); ys.forEach((y, i) => { o[y] = base + (i === ys.length - 1 ? M - base * ys.length : 0); }); return o;
  }
  return {BAREME, tierIdx, rate, split, reorienter, taux, repartir};
})();
