"""Optimisation obligations court terme / fonds euros → tontines.

Présentation client interactive reprise du skill « optimisation-oct-fe » de
J.-F. Houdusse (accord donné), adaptée : identité de l'agence, bibliothèques
PDF servies localement, années de tontine limitées aux règles connues.

Le calcul des rachats est fait par la page elle-même (JavaScript du modèle).
Ce module ne fait que : valider la saisie, calculer les années de tontine
possibles, remplir le modèle.

Règles Tontine Moyen Terme (mêmes sources que le générateur
/home/hermes/templates/optimisation_fonds_euros_tontine_mt.py) :
- annonce réseau du 02/12/2026 : adhésion 5, 6 ou 7 ans au 1er janvier ;
  versement exceptionnel sur une tontine dont le terme est à 5-7 ans ;
  8 ans seulement jusqu'au 31/01/2027 ;
- support interne nov. 2026 : minimum 5 000 € en adhésion, 1 000 € en
  versement exceptionnel (personne physique, non repris par l'annonce).
Tontine classique : durées du simulateur de rentabilité (data.durees_disponibles).
"""
from __future__ import annotations

import datetime as dt
import html
import json
from pathlib import Path

from .. import data

ICI = Path(__file__).parent
MODELE = ICI / "modele.html"
CALCUL_FE = ICI.parent / "static" / "calcul-fe.js"   # même calcul que la Cartographie et le formulaire
CONTEXTE_DEFAUT = json.loads((ICI / "contexte_defaut.json").read_text(encoding="utf-8"))

MT_ADHESION = (5, 6, 7)
MT_VE = (5, 7)
MT_VE_8_JUSQU_AU = dt.date(2027, 1, 31)
MIN_ADHESION_MT = 5_000
MIN_VE_PP = 1_000

MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août",
        "septembre", "octobre", "novembre", "décembre"]
MOIS_SANS_ACCENT = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout",
                    "septembre", "octobre", "novembre", "decembre"]


def _annees_pleines(debut: dt.date, fin: dt.date) -> int:
    n = fin.year - debut.year
    if (fin.month, fin.day) < (debut.month, debut.day):
        n -= 1
    return n


def date_adhesion(date_op: dt.date) -> dt.date:
    """Adhésions au 1er janvier qui suit l'opération."""
    return dt.date(date_op.year + 1, 1, 1)


def eligibilite(annee: int, existante: bool, date_op: dt.date) -> tuple[str | None, str]:
    """Route possible pour verser sur une échéance `annee`, et libellé."""
    adh = date_adhesion(date_op)
    if existante:
        reste = _annees_pleines(date_op, dt.date(annee, 1, 1))
        if MT_VE[0] <= reste <= MT_VE[1]:
            return "ve", f"Versement exceptionnel Moyen Terme sur la tontine existante (terme à {reste} ans)"
        if reste == 8 and date_op <= MT_VE_8_JUSQU_AU:
            return "ve8", (f"Versement exceptionnel 8 ans sur la tontine existante — possible seulement "
                           f"jusqu'au {MT_VE_8_JUSQU_AU:%d/%m/%Y}")
    duree = annee - adh.year
    if duree in MT_ADHESION:
        return "adh_mt", f"Nouvelle adhésion Tontine Moyen Terme au {adh:%d/%m/%Y}, durée {duree} ans"
    if duree in data.durees_disponibles():
        return "adh_cl", f"Nouvelle adhésion tontine classique au {adh:%d/%m/%Y}, durée {duree} ans"
    return None, f"Aucune offre connue pour une échéance {annee} (durée {duree} ans)"


def annees_possibles(tontines: dict[int, float], date_op: dt.date) -> list[dict]:
    """Tableau des années, de la 1re échéance possible jusqu'à la dernière utile."""
    adh = date_adhesion(date_op)
    existantes = sorted(tontines)
    debut = min([adh.year + MT_ADHESION[0]] + existantes)
    fin = max([adh.year + 12] + [y + 3 for y in existantes])
    trous = set()
    if len(existantes) > 1:
        trous = {y for y in range(existantes[0], existantes[-1] + 1) if y not in tontines}
    out = []
    for y in range(debut, fin + 1):
        route, libelle = eligibilite(y, y in tontines, date_op)
        minimum = None
        if route == "adh_mt":
            minimum = MIN_ADHESION_MT
        elif route in ("ve", "ve8"):
            minimum = MIN_VE_PP
        out.append({"annee": y, "existante": tontines.get(y, 0), "trou": y in trous,
                    "route": route, "libelle": libelle, "minimum": minimum})
    return out


def _centimes(v) -> int:
    if v in (None, ""):
        return 0
    x = float(str(v).replace(" ", "").replace(" ", "").replace(",", "."))
    if x < 0:
        raise ValueError("Montant négatif")
    return round(x * 100)


def _cible(v, defaut: float) -> float:
    """Part de fonds euros visée (%), entre 5 et 95."""
    if v in (None, ""):
        return defaut
    x = round(float(str(v).replace(",", ".").replace("%", "").strip()), 1)
    if not 5 <= x <= 95:
        raise ValueError("La part de fonds euros visée doit être comprise entre 5 et 95 %.")
    return x


def _date_longue(d: dt.date) -> str:
    return f"{d.day}{'er' if d.day == 1 else ''} {MOIS[d.month - 1]} {d.year}"


def construire(saisie: dict, aujourd_hui: dt.date | None = None) -> tuple[str, list[str]]:
    """Saisie du formulaire → (HTML de la présentation, alertes pour le conseiller)."""
    today = aujourd_hui or dt.date.today()
    alertes: list[str] = []

    prenom = (saisie.get("prenom") or "").strip()
    if not prenom:
        raise ValueError("Le prénom du client est obligatoire.")

    cible = _cible(saisie.get("cible"), 38.0)
    contrats = []
    for c in saisie.get("contrats") or []:
        V, F, O = _centimes(c.get("V")), _centimes(c.get("F")), _centimes(c.get("O"))
        if V <= 0:
            continue
        if F + O > V:
            raise ValueError(f"{c.get('nom') or 'Contrat'} : fonds euros + obligations court terme dépassent la valeur du contrat.")
        contrats.append({"nom": (c.get("nom") or f"Contrat {len(contrats) + 1}").strip(), "V": V, "F": F, "O": O,
                         "cible": _cible(c.get("cible"), cible), "rem": bool(c.get("rem"))})
    if not contrats:
        raise ValueError("Au moins un contrat d'assurance vie est nécessaire.")

    tontines: dict[int, int] = {}
    for t in saisie.get("tontines") or []:
        if not t.get("annee"):
            continue
        y, m = int(t["annee"]), _centimes(t.get("montant"))
        if m > 0:
            tontines[y] = tontines.get(y, 0) + m
    if not tontines:
        raise ValueError("Indiquez au moins une tontine existante (année d'échéance et encours) : "
                         "la présentation est construite autour de la cascade.")

    date_op = dt.date.fromisoformat(saisie["date_operation"]) if saisie.get("date_operation") else today
    table = annees_possibles({y: m / 100 for y, m in tontines.items()}, date_op)
    possibles = [a for a in table if a["route"]]
    annees = [a["annee"] for a in possibles]
    info = {a["annee"]: a["libelle"] for a in possibles}

    choisies = [int(y) for y in (saisie.get("annees_rachat") or []) if int(y) in annees]
    if not choisies:
        trous_ok = [a["annee"] for a in possibles if a["trou"]]
        choisies = trous_ok[:2] or [a["annee"] for a in possibles if a["route"] == "adh_mt"][:1]
    for a in table:
        if a["trou"] and not a["route"]:
            alertes.append(f"{a['annee']} : trou dans la cascade mais pas comblable ({a['libelle']}).")
        if a["annee"] in choisies and a["route"] == "ve8":
            alertes.append(f"{a['annee']} : versement 8 ans possible seulement jusqu'au {MT_VE_8_JUSQU_AU:%d/%m/%Y}.")
    alertes.append("Minimums à respecter : 5 000 € en adhésion Moyen Terme, 1 000 € en versement exceptionnel "
                   "(support interne, non repris par l'annonce du 02/12/2026).")

    ctx = {**CONTEXTE_DEFAUT, **{k: v for k, v in (saisie.get("contexte") or {}).items() if v not in (None, "")}}
    oat = ctx.get("oat") or []
    if isinstance(oat, str):
        oat = json.loads(oat)
    inflation = {"taux": float(str(ctx["inflation_taux"]).replace(",", ".")), "source": ctx["inflation_source"]}

    date_val = dt.date.fromisoformat(saisie["date_valeurs"]) if saisie.get("date_valeurs") else today
    mois_op, an_op = MOIS[date_op.month - 1], date_op.year
    if date_op.month == 12:
        cal_court = (f"Opération à réaliser en décembre {an_op}, pour que la nouvelle répartition "
                     f"s’applique dès le 1er janvier {an_op + 1}.")
        cal = (f"Rachats des OCT et du fonds euros à réaliser en décembre {an_op}. La nouvelle répartition est "
               f"ainsi en place dès le 1<sup>er</sup> janvier {an_op + 1} : la part en unités de compte étant une "
               f"moyenne annuelle mesurée mois par mois, toute l’année {an_op + 1} peut bénéficier de la tranche "
               f"visée. Montants à recalculer le jour de l’opération.")
    else:
        cal_court = f"Opération à réaliser en {mois_op} {an_op}."
        cal = (f"Opération à réaliser en {mois_op} {an_op}. La part en unités de compte est une moyenne annuelle "
               f"mesurée mois par mois : l’effet plein vaut pour l’année suivante. Montants à recalculer le jour "
               f"de l’opération.")
        alertes.append("Opération hors décembre : la tranche de l'année en cours ne profite que partiellement "
                       "de la nouvelle répartition (moyenne mensuelle).")

    n = len(contrats)
    if len({c["cible"] for c in contrats}) == 1:
        cible = contrats[0]["cible"]
    montant_t = saisie.get("montant_tontines")
    D = {
        "prenom": prenom,
        "date_doc": f"{MOIS[today.month - 1]} {today.year}",
        "date_fichier": f"{MOIS_SANS_ACCENT[today.month - 1]} {today.year}",
        "date_valeurs": f"{date_val:%d/%m/%Y}",
        "date_valeurs_long": _date_longue(date_val),
        "date_document_long": _date_longue(today),
        "perimetre": (saisie.get("perimetre") or "").strip()
                     or ("votre contrat d’assurance-vie" if n == 1 else f"vos {n} contrats d’assurance-vie"),
        "contrats": contrats,
        "tontines": {str(y): m for y, m in sorted(tontines.items())},
        "annees": annees,
        "annees_info": {str(y): l for y, l in info.items()},
        "annees_rachat": choisies,
        "cible": cible,
        "presets": sorted({cible, 38.0, 48.0}),
        "curseur": {"min": 10, "max": 60},
        "part_structure": float(str(saisie.get("part_structure") or 0).replace(",", ".")),
        "montant_tontines": float(str(montant_t).replace(",", ".")) if montant_t not in (None, "") else None,
        "structure": {"nom": "produits structurés", "vers": "vers des produits structurés",
                      "detail": (saisie.get("structure_detail") or "").strip()},
        "calendrier": cal,
        "calendrier_court": cal_court,
        "calendrier_mois": mois_op,
        "prochain_point": (saisie.get("prochain_point") or "dans 3 à 4 mois").strip(),
        "ouverture": str(saisie.get("ouverture") or "").strip() if n == 1 else "",
        "oat": oat,
        "inflation": inflation,
    }

    t = MODELE.read_text(encoding="utf-8")
    js = json.dumps(D, ensure_ascii=False).replace("<", "\\u003c")
    t = (t.replace("{{CALCUL_FE}}", CALCUL_FE.read_text(encoding="utf-8"))
          .replace("{{DONNEES_JSON}}", js)
          .replace("{{prenom}}", html.escape(prenom))
          .replace("{{taux10}}", html.escape(str(ctx["taux10"])))
          .replace("{{marche_texte}}", html.escape(str(ctx["marche_texte"])))
          .replace("{{marche_date}}", html.escape(str(ctx["marche_date"]))))
    assert "{{" not in t
    return t, alertes
