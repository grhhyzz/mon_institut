import json
import math
import re
import os
import secrets
from starlette.middleware.sessions import SessionMiddleware
from datetime import date, datetime, time, timedelta
from pathlib import Path
from typing import List, Optional
from urllib.parse import urlencode
from urllib.request import Request as UrlRequest, urlopen

from fastapi import Depends, FastAPI, Form, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from sqlalchemy.orm import Session, joinedload

from app.database import get_db, init_db
from app.models import (
    BonCadeau,
    Cliente,
    EcritureCompta,
    ParametresApp,
    Prestation,
    RendezVous,
)

BASE_DIR = Path(__file__).resolve().parent

app = FastAPI(title="Mon Institut — Gestion")
APP_USERNAME = os.getenv("APP_USERNAME", "admin")
APP_PASSWORD = os.getenv("APP_PASSWORD", "moninstitut2026")
SESSION_SECRET = os.getenv("SESSION_SECRET", "change-moi-cle-secrete-institut-2026")

app.add_middleware(SessionMiddleware, secret_key=SESSION_SECRET, max_age=60 * 60 * 24 * 30)


@app.middleware("http")
async def verifier_authentification(request: Request, call_next):
    chemin = request.url.path
    if chemin.startswith("/login") or chemin.startswith("/static"):
        return await call_next(request)
    if not request.session.get("connecte"):
        return RedirectResponse(url="/login", status_code=303)
    return await call_next(request)


@app.get("/login", response_class=HTMLResponse)
async def page_login(request: Request):
    return templates.TemplateResponse(request=request, name="login.html", context={"erreur": None})


@app.post("/login", response_class=HTMLResponse)
async def valider_login(
    request: Request,
    username: str = Form(...),
    password: str = Form(...),
):
    ok_user = secrets.compare_digest(username.strip(), APP_USERNAME)
    ok_pass = secrets.compare_digest(password, APP_PASSWORD)
    if ok_user and ok_pass:
        request.session["connecte"] = True
        return RedirectResponse(url="/agenda", status_code=303)
    return templates.TemplateResponse(
        request=request,
        name="login.html",
        context={"erreur": "Identifiant ou mot de passe incorrect."},
    )


@app.get("/logout")
async def deconnexion(request: Request):
    request.session.clear()
    return RedirectResponse(url="/login", status_code=303)
    
init_db()

static_dir = BASE_DIR / "static"
static_dir.mkdir(parents=True, exist_ok=True)
app.mount("/static", StaticFiles(directory=static_dir), name="static")

templates = Jinja2Templates(directory=BASE_DIR / "templates")

JOURS_FR = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"]
CATEGORIES_PRESTATIONS = ["massage", "maquillage", "pédicure", "manucure"]
STATUTS_RDV = ["rdv", "paye", "paiement_en_attente"]
THEMES_ESTHETIQUE = [
    {
        "id": "rose_poudre",
        "nom": "Rose Poudré",
        "description": "Douceur et féminité, tons rose ancien et crème.",
        "swatch": "#9e535c",
    },
    {
        "id": "nude_sable",
        "nom": "Nude & Sable",
        "description": "Chaleureux et naturel, inspiré des soins minéraux.",
        "swatch": "#8c6239",
    },
    {
        "id": "eucalyptus_spa",
        "nom": "Eucalyptus Spa",
        "description": "Apaisant et botanique, vert sauge et lin clair.",
        "swatch": "#3f6f58",
    },
    {
        "id": "lavande_douce",
        "nom": "Lavande Douce",
        "description": "Sérénité et détente, parme délicat et voile clair.",
        "swatch": "#6d4c9c",
    },
    {
        "id": "terracotta_chic",
        "nom": "Terracotta Chic",
        "description": "Élégant et lumineux, argile douce et ivoire.",
        "swatch": "#b4533c",
    },
]


def get_or_create_params(db: Session) -> ParametresApp:
    params = db.query(ParametresApp).first()
    if not params:
        params = ParametresApp(nom_institut="Mon Institut", theme="rose_poudre")
        db.add(params)
        db.commit()
        db.refresh(params)
    return params


def generer_creneaux_5min() -> list[str]:
    creneaux = []
    for minutes_total in range(0, 24 * 60, 5):
        h = minutes_total // 60
        m = minutes_total % 60
        creneaux.append(f"{h:02d}h{m:02d}")
    creneaux.append("23h59")
    return creneaux


CRENEAUX_5MIN = generer_creneaux_5min()


def parser_date_fr(date_str: str) -> date:
    s = (date_str or "").strip()
    if re.match(r"^\d{2}/\d{2}/\d{4}$", s):
        return datetime.strptime(s, "%d/%m/%Y").date()
    return datetime.fromisoformat(s).date()


def combiner_date_et_creneau(date_str: str, creneau_str: str) -> datetime:
    d = parser_date_fr(date_str)
    clean_h = (creneau_str or "09h00").strip().lower().replace(":", "h")
    parts = clean_h.split("h")
    heure = int(parts[0])
    minute = int(parts[1]) if len(parts) > 1 and parts[1] else 0
    return datetime.combine(d, time(hour=heure, minute=minute))


def debut_semaine(date_ref: datetime) -> datetime:
    lundi = date_ref.date() - timedelta(days=date_ref.weekday())
    return datetime.combine(lundi, datetime.min.time())


def distance_haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    rayon_terre_km = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlon / 2) ** 2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return round(rayon_terre_km * c * 1.25, 1)


def estimer_duree_trajet_min(distance_km: float) -> int:
    if distance_km <= 0:
        return 0
    return max(5, int(round((distance_km / 40.0) * 60)))


def geocoder_adresse(adresse: Optional[str]) -> tuple[Optional[float], Optional[float]]:
    if not adresse or not adresse.strip():
        return None, None
    try:
        params = urlencode({"q": adresse.strip(), "format": "json", "limit": 1})
        url = f"https://nominatim.openstreetmap.org/search?{params}"
        req = UrlRequest(url, headers={"User-Agent": "MonInstitutApp/1.0"})
        with urlopen(req, timeout=4) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            if data:
                return float(data[0]["lat"]), float(data[0]["lon"])
    except Exception:
        pass
    return None, None


def calculer_trajet_pour_rdv(
    db: Session,
    cliente_id: int,
    date_debut: datetime,
    params_app: ParametresApp,
    exclude_rdv_id: Optional[int] = None,
) -> tuple[Optional[float], Optional[int]]:
    cliente_cible = db.query(Cliente).filter(Cliente.id == cliente_id).first()
    if not cliente_cible or cliente_cible.latitude is None or cliente_cible.longitude is None:
        return None, None

    debut_jour = datetime.combine(date_debut.date(), datetime.min.time())
    query_prec = (
        db.query(RendezVous)
        .options(joinedload(RendezVous.cliente))
        .filter(
            RendezVous.date_debut >= debut_jour,
            RendezVous.date_debut <= date_debut,
        )
    )
    if exclude_rdv_id:
        query_prec = query_prec.filter(RendezVous.id != exclude_rdv_id)

    rdv_precedent = query_prec.order_by(RendezVous.date_debut.desc()).first()
    if (
        rdv_precedent
        and rdv_precedent.cliente
        and rdv_precedent.cliente.latitude is not None
        and rdv_precedent.cliente.longitude is not None
    ):
        dist = distance_haversine_km(
            rdv_precedent.cliente.latitude,
            rdv_precedent.cliente.longitude,
            cliente_cible.latitude,
            cliente_cible.longitude,
        )
        return dist, estimer_duree_trajet_min(dist)

    # Premier RDV de la journée : point de départ = domicile dans Paramètres
    if params_app.latitude_domicile is not None and params_app.longitude_domicile is not None:
        dist = distance_haversine_km(
            params_app.latitude_domicile,
            params_app.longitude_domicile,
            cliente_cible.latitude,
            cliente_cible.longitude,
        )
        return dist, estimer_duree_trajet_min(dist)

    return None, None


def detecter_chevauchement(
    db: Session,
    date_debut: datetime,
    date_fin: datetime,
    duree_trajet_min: Optional[int],
    exclude_rdv_id: Optional[int] = None,
) -> list[str]:
    debut_plage_nouveau = date_debut - timedelta(minutes=duree_trajet_min or 0)
    fin_plage_nouveau = date_fin

    debut_jour = datetime.combine(date_debut.date(), datetime.min.time())
    fin_jour = datetime.combine(date_debut.date(), datetime.max.time())

    query = (
        db.query(RendezVous)
        .options(joinedload(RendezVous.cliente), joinedload(RendezVous.prestations))
        .filter(
            RendezVous.date_debut >= debut_jour,
            RendezVous.date_debut <= fin_jour,
        )
    )
    if exclude_rdv_id:
        query = query.filter(RendezVous.id != exclude_rdv_id)

    conflits = []
    for autre in query.all():
        debut_trajet_autre = autre.date_debut - timedelta(minutes=autre.duree_trajet_min or 0)
        fin_autre = autre.date_fin
        if debut_plage_nouveau < fin_autre and fin_plage_nouveau > debut_trajet_autre:
            nom_c = f"{autre.cliente.prenom} {autre.cliente.nom}" if autre.cliente else "RDV"
            conflits.append(
                f"{nom_c} ({autre.date_debut.strftime('%d/%m/%Y')} de {autre.date_debut.strftime('%Hh%M')} à {autre.date_fin.strftime('%Hh%M')})"
            )
    return conflits


@app.get("/", response_class=HTMLResponse)
async def accueil(request: Request, db: Session = Depends(get_db)):
    return await page_agenda(request=request, db=db)


# --- MODULE 1 : AGENDA ---
@app.get("/agenda", response_class=HTMLResponse)
async def page_agenda(
    request: Request,
    semaine: Optional[str] = None,
    edit_id: Optional[int] = None,
    db: Session = Depends(get_db),
):
    params_app = get_or_create_params(db)
    if semaine:
        try:
            ref_dt = datetime.fromisoformat(semaine)
        except ValueError:
            ref_dt = datetime.now()
    else:
        ref_dt = datetime.now()

    lundi_dt = debut_semaine(ref_dt)
    dimanche_fin_dt = lundi_dt + timedelta(days=7)

    jours_semaine = []
    for i in range(7):
        jour_dt = lundi_dt + timedelta(days=i)
        jours_semaine.append(
            {
                "label": JOURS_FR[i],
                "date": jour_dt.date(),
                "iso": jour_dt.strftime("%Y-%m-%d"),
                "est_aujourdhui": jour_dt.date() == datetime.now().date(),
            }
        )

    rdvs_semaine = (
        db.query(RendezVous)
        .options(joinedload(RendezVous.cliente), joinedload(RendezVous.prestations))
        .filter(
            RendezVous.date_debut >= lundi_dt,
            RendezVous.date_debut < dimanche_fin_dt,
        )
        .order_by(RendezVous.date_debut.asc())
        .all()
    )

    rdvs_par_jour = {j["iso"]: [] for j in jours_semaine}
    for rdv in rdvs_semaine:
        cle_jour = rdv.date_debut.strftime("%Y-%m-%d")
        if cle_jour in rdvs_par_jour:
            rdvs_par_jour[cle_jour].append(rdv)

    tous_rdvs = (
        db.query(RendezVous)
        .options(joinedload(RendezVous.cliente), joinedload(RendezVous.prestations))
        .order_by(RendezVous.date_debut.desc())
        .all()
    )

    rdv_a_modifier = None
    if edit_id:
        rdv_a_modifier = (
            db.query(RendezVous)
            .options(joinedload(RendezVous.prestations))
            .filter(RendezVous.id == edit_id)
            .first()
        )

    clientes = db.query(Cliente).order_by(Cliente.nom.asc(), Cliente.prenom.asc()).all()
    prestations = (
        db.query(Prestation)
        .filter(Prestation.actif.is_(True))
        .order_by(Prestation.categorie.asc(), Prestation.nom.asc())
        .all()
    )

    return templates.TemplateResponse(
        request=request,
        name="agenda.html",
        context={
            "page_title": "Agenda",
            "active_module": "agenda",
            "params_app": params_app,
            "jours_semaine": jours_semaine,
            "rdvs_par_jour": rdvs_par_jour,
            "tous_rdvs": tous_rdvs,
            "rdv_a_modifier": rdv_a_modifier,
            "clientes": clientes,
            "prestations": prestations,
            "statuts_rdv": STATUTS_RDV,
            "creneaux_5min": CRENEAUX_5MIN,
            "date_aujourdhui_fr": datetime.now().strftime("%d/%m/%Y"),
            "alerte_dedoublement": None,
            "conflits_detectes": [],
            "brouillon_rdv": None,
            "lundi_dt": lundi_dt,
            "dimanche_dt": dimanche_fin_dt - timedelta(seconds=1),
            "semaine_prec": (lundi_dt - timedelta(days=7)).strftime("%Y-%m-%d"),
            "semaine_suiv": (lundi_dt + timedelta(days=7)).strftime("%Y-%m-%d"),
            "semaine_courante": debut_semaine(datetime.now()).strftime("%Y-%m-%d"),
        },
    )


@app.post("/agenda/ajouter")
async def ajouter_rdv(
    request: Request,
    cliente_id: int = Form(...),
    prestation_ids: List[int] = Form(...),
    date_rdv_fr: str = Form(...),
    heure_rdv: str = Form(...),
    tarif_applique: Optional[str] = Form(None),
    statut: str = Form("rdv"),
    notes: Optional[str] = Form(None),
    forcer: Optional[str] = Form(None),
    db: Session = Depends(get_db),
):
    params_app = get_or_create_params(db)
    prestations_choisies = (
        db.query(Prestation).filter(Prestation.id.in_(prestation_ids)).all()
    )
    if not prestations_choisies:
        return RedirectResponse(url="/agenda", status_code=303)

    duree_totale = sum(p.duree_minutes for p in prestations_choisies)
    tarif_total_catalogue = sum(p.tarif for p in prestations_choisies)

    date_debut = combiner_date_et_creneau(date_rdv_fr, heure_rdv)
    date_fin = date_debut + timedelta(minutes=duree_totale)

    if tarif_applique and tarif_applique.strip():
        montant_rdv = float(tarif_applique.replace(",", "."))
    else:
        montant_rdv = tarif_total_catalogue

    dist_calc, duree_calc = calculer_trajet_pour_rdv(
        db, cliente_id, date_debut, params_app
    )

    if not forcer:
        conflits = detecter_chevauchement(db, date_debut, date_fin, duree_calc)
        if conflits:
            ref_dt = date_debut
            lundi_dt = debut_semaine(ref_dt)
            dimanche_fin_dt = lundi_dt + timedelta(days=7)
            jours_semaine = [
                {
                    "label": JOURS_FR[i],
                    "date": (lundi_dt + timedelta(days=i)).date(),
                    "iso": (lundi_dt + timedelta(days=i)).strftime("%Y-%m-%d"),
                    "est_aujourdhui": (lundi_dt + timedelta(days=i)).date() == datetime.now().date(),
                }
                for i in range(7)
            ]
            rdvs_semaine = (
                db.query(RendezVous)
                .options(joinedload(RendezVous.cliente), joinedload(RendezVous.prestations))
                .filter(RendezVous.date_debut >= lundi_dt, RendezVous.date_debut < dimanche_fin_dt)
                .order_by(RendezVous.date_debut.asc())
                .all()
            )
            rdvs_par_jour = {j["iso"]: [] for j in jours_semaine}
            for r in rdvs_semaine:
                k = r.date_debut.strftime("%Y-%m-%d")
                if k in rdvs_par_jour:
                    rdvs_par_jour[k].append(r)

            tous_rdvs = (
                db.query(RendezVous)
                .options(joinedload(RendezVous.cliente), joinedload(RendezVous.prestations))
                .order_by(RendezVous.date_debut.desc())
                .all()
            )
            clientes = db.query(Cliente).order_by(Cliente.nom.asc(), Cliente.prenom.asc()).all()
            prestations = (
                db.query(Prestation)
                .filter(Prestation.actif.is_(True))
                .order_by(Prestation.categorie.asc(), Prestation.nom.asc())
                .all()
            )

            return templates.TemplateResponse(
                request=request,
                name="agenda.html",
                context={
                    "page_title": "Agenda",
                    "active_module": "agenda",
                    "params_app": params_app,
                    "jours_semaine": jours_semaine,
                    "rdvs_par_jour": rdvs_par_jour,
                    "tous_rdvs": tous_rdvs,
                    "rdv_a_modifier": None,
                    "clientes": clientes,
                    "prestations": prestations,
                    "statuts_rdv": STATUTS_RDV,
                    "creneaux_5min": CRENEAUX_5MIN,
                    "date_aujourdhui_fr": datetime.now().strftime("%d/%m/%Y"),
                    "alerte_dedoublement": "Attention tu ne peux pas te dédoubler !",
                    "conflits_detectes": conflits,
                    "brouillon_rdv": {
                        "cliente_id": cliente_id,
                        "prestation_ids": prestation_ids,
                        "date_rdv_fr": date_debut.strftime("%d/%m/%Y"),
                        "heure_rdv": date_debut.strftime("%Hh%M"),
                        "tarif_applique": montant_rdv,
                        "statut": statut,
                        "notes": notes or "",
                    },
                    "lundi_dt": lundi_dt,
                    "dimanche_dt": dimanche_fin_dt - timedelta(seconds=1),
                    "semaine_prec": (lundi_dt - timedelta(days=7)).strftime("%Y-%m-%d"),
                    "semaine_suiv": (lundi_dt + timedelta(days=7)).strftime("%Y-%m-%d"),
                    "semaine_courante": debut_semaine(datetime.now()).strftime("%Y-%m-%d"),
                },
            )

    rdv = RendezVous(
        cliente_id=cliente_id,
        prestation_id=prestations_choisies[0].id,
        prestations=prestations_choisies,
        date_debut=date_debut,
        date_fin=date_fin,
        tarif_applique=montant_rdv,
        statut=statut,
        distance_trajet_km=dist_calc,
        duree_trajet_min=duree_calc,
        notes=notes.strip() if notes else None,
    )
    db.add(rdv)
    db.commit()
    db.refresh(rdv)

    if statut == "paye":
        return RedirectResponse(url=f"/compta?rdv_id={rdv.id}", status_code=303)
    return RedirectResponse(url="/agenda", status_code=303)


@app.post("/agenda/{rdv_id}/modifier")
async def modifier_rdv(
    rdv_id: int,
    cliente_id: int = Form(...),
    prestation_ids: List[int] = Form(...),
    date_rdv_fr: str = Form(...),
    heure_rdv: str = Form(...),
    tarif_applique: str = Form(...),
    statut: str = Form(...),
    notes: Optional[str] = Form(None),
    db: Session = Depends(get_db),
):
    params_app = get_or_create_params(db)
    rdv = db.query(RendezVous).filter(RendezVous.id == rdv_id).first()
    prestations_choisies = (
        db.query(Prestation).filter(Prestation.id.in_(prestation_ids)).all()
    )
    if rdv and prestations_choisies:
        duree_totale = sum(p.duree_minutes for p in prestations_choisies)
        date_debut = combiner_date_et_creneau(date_rdv_fr, heure_rdv)
        dist_calc, duree_calc = calculer_trajet_pour_rdv(
            db, cliente_id, date_debut, params_app, exclude_rdv_id=rdv.id
        )
        rdv.cliente_id = cliente_id
        rdv.prestation_id = prestations_choisies[0].id
        rdv.prestations = prestations_choisies
        rdv.date_debut = date_debut
        rdv.date_fin = date_debut + timedelta(minutes=duree_totale)
        rdv.tarif_applique = float(tarif_applique.replace(",", "."))
        rdv.statut = statut
        rdv.distance_trajet_km = dist_calc
        rdv.duree_trajet_min = duree_calc
        rdv.notes = notes.strip() if notes else None
        db.commit()

        if statut == "paye":
            return RedirectResponse(url=f"/compta?rdv_id={rdv.id}", status_code=303)

    return RedirectResponse(url="/agenda", status_code=303)


@app.post("/agenda/{rdv_id}/statut")
async def changer_statut_rdv(
    rdv_id: int,
    statut: str = Form(...),
    db: Session = Depends(get_db),
):
    rdv = db.query(RendezVous).filter(RendezVous.id == rdv_id).first()
    if rdv:
        rdv.statut = statut
        db.commit()
        if statut == "paye":
            return RedirectResponse(url=f"/compta?rdv_id={rdv.id}", status_code=303)
    return RedirectResponse(url="/agenda", status_code=303)


# --- MODULE 2 : CLIENTÈLE + CARTE + BONS CADEAUX ---
@app.get("/clientes", response_class=HTMLResponse)
async def page_clientes(
    request: Request,
    q: Optional[str] = None,
    edit_id: Optional[int] = None,
    db: Session = Depends(get_db),
):
    params_app = get_or_create_params(db)
    query = db.query(Cliente).options(
        joinedload(Cliente.rendez_vous),
        joinedload(Cliente.bons_cadeaux),
    )
    if q and q.strip():
        terme = f"%{q.strip()}%"
        query = query.filter(
            (Cliente.nom.ilike(terme))
            | (Cliente.prenom.ilike(terme))
            | (Cliente.telephone.ilike(terme))
            | (Cliente.adresse.ilike(terme))
        )
    clientes = query.order_by(Cliente.nom.asc(), Cliente.prenom.asc()).all()

    cliente_a_modifier = None
    if edit_id:
        cliente_a_modifier = db.query(Cliente).filter(Cliente.id == edit_id).first()

    clientes_carte = [
        {
            "id": c.id,
            "nom_complet": f"{c.prenom} {c.nom}",
            "telephone": c.telephone or "",
            "adresse": c.adresse or "",
            "lat": c.latitude,
            "lon": c.longitude,
            "nb_rdv": len(c.rendez_vous),
            "bons_actifs": sum(1 for b in c.bons_cadeaux if not b.utilise),
        }
        for c in clientes
        if c.latitude is not None and c.longitude is not None
    ]

    domicile_carte = None
    if params_app.latitude_domicile is not None and params_app.longitude_domicile is not None:
        domicile_carte = {
            "adresse": params_app.adresse_domicile or "Domicile",
            "lat": params_app.latitude_domicile,
            "lon": params_app.longitude_domicile,
        }

    return templates.TemplateResponse(
        request=request,
        name="clients.html",
        context={
            "page_title": "Clientèle",
            "active_module": "clientes",
            "params_app": params_app,
            "clientes": clientes,
            "clientes_carte": clientes_carte,
            "domicile_carte": domicile_carte,
            "cliente_a_modifier": cliente_a_modifier,
            "recherche": q or "",
        },
    )


@app.post("/clientes/ajouter")
async def ajouter_cliente(
    nom: str = Form(...),
    prenom: str = Form(...),
    telephone: Optional[str] = Form(None),
    email: Optional[str] = Form(None),
    adresse: Optional[str] = Form(None),
    type_peau: Optional[str] = Form(None),
    allergies_contre_indications: Optional[str] = Form(None),
    preferences_soin: Optional[str] = Form(None),
    notes_generales: Optional[str] = Form(None),
    db: Session = Depends(get_db),
):
    adresse_propre = adresse.strip() if adresse else None
    lat, lon = geocoder_adresse(adresse_propre)

    cliente = Cliente(
        nom=nom.strip().upper(),
        prenom=prenom.strip().title(),
        telephone=telephone.strip() if telephone else None,
        email=email.strip() if email else None,
        adresse=adresse_propre,
        latitude=lat,
        longitude=lon,
        type_peau=type_peau.strip() if type_peau else None,
        allergies_contre_indications=(
            allergies_contre_indications.strip()
            if allergies_contre_indications
            else None
        ),
        preferences_soin=preferences_soin.strip() if preferences_soin else None,
        notes_generales=notes_generales.strip() if notes_generales else None,
    )
    db.add(cliente)
    db.commit()
    return RedirectResponse(url="/clientes", status_code=303)


@app.post("/clientes/{cliente_id}/modifier")
async def modifier_cliente(
    cliente_id: int,
    nom: str = Form(...),
    prenom: str = Form(...),
    telephone: Optional[str] = Form(None),
    email: Optional[str] = Form(None),
    adresse: Optional[str] = Form(None),
    type_peau: Optional[str] = Form(None),
    allergies_contre_indications: Optional[str] = Form(None),
    preferences_soin: Optional[str] = Form(None),
    notes_generales: Optional[str] = Form(None),
    db: Session = Depends(get_db),
):
    cliente = db.query(Cliente).filter(Cliente.id == cliente_id).first()
    if cliente:
        adresse_propre = adresse.strip() if adresse else None
        if adresse_propre:
            if adresse_propre != cliente.adresse or cliente.latitude is None:
                lat, lon = geocoder_adresse(adresse_propre)
            else:
                lat, lon = cliente.latitude, cliente.longitude
        else:
            lat, lon = None, None

        cliente.nom = nom.strip().upper()
        cliente.prenom = prenom.strip().title()
        cliente.telephone = telephone.strip() if telephone else None
        cliente.email = email.strip() if email else None
        cliente.adresse = adresse_propre
        cliente.latitude = lat
        cliente.longitude = lon
        cliente.type_peau = type_peau.strip() if type_peau else None
        cliente.allergies_contre_indications = (
            allergies_contre_indications.strip()
            if allergies_contre_indications
            else None
        )
        cliente.preferences_soin = preferences_soin.strip() if preferences_soin else None
        cliente.notes_generales = notes_generales.strip() if notes_generales else None
        db.commit()
    return RedirectResponse(url="/clientes", status_code=303)


@app.post("/clientes/{cliente_id}/bons-cadeaux/ajouter")
async def ajouter_bon_cadeau(
    cliente_id: int,
    montant: float = Form(...),
    code: Optional[str] = Form(None),
    libelle: Optional[str] = Form(None),
    notes: Optional[str] = Form(None),
    db: Session = Depends(get_db),
):
    cliente = db.query(Cliente).filter(Cliente.id == cliente_id).first()
    if cliente and montant > 0:
        bon = BonCadeau(
            cliente_id=cliente.id,
            montant=montant,
            code=code.strip().upper() if code else None,
            libelle=libelle.strip() if libelle else "Bon cadeau institut",
            notes=notes.strip() if notes else None,
            utilise=False,
        )
        db.add(bon)
        db.commit()
    return RedirectResponse(url="/clientes", status_code=303)


@app.post("/bons-cadeaux/{bon_id}/utiliser")
async def marquer_bon_utilise(bon_id: int, db: Session = Depends(get_db)):
    bon = db.query(BonCadeau).filter(BonCadeau.id == bon_id).first()
    if bon:
        bon.utilise = True
        bon.date_utilisation = datetime.now()
        db.commit()
    return RedirectResponse(url="/clientes", status_code=303)


# --- MODULE 3 : PRESTATIONS ---
@app.get("/prestations", response_class=HTMLResponse)
async def page_prestations(
    request: Request,
    edit_id: Optional[int] = None,
    db: Session = Depends(get_db),
):
    params_app = get_or_create_params(db)
    prestations = (
        db.query(Prestation)
        .order_by(Prestation.actif.desc(), Prestation.categorie.asc(), Prestation.nom.asc())
        .all()
    )
    prestation_a_modifier = None
    if edit_id:
        prestation_a_modifier = (
            db.query(Prestation).filter(Prestation.id == edit_id).first()
        )
    return templates.TemplateResponse(
        request=request,
        name="prestations.html",
        context={
            "page_title": "Prestations",
            "active_module": "prestations",
            "params_app": params_app,
            "prestations": prestations,
            "categories_prestations": CATEGORIES_PRESTATIONS,
            "prestation_a_modifier": prestation_a_modifier,
        },
    )


@app.post("/prestations/ajouter")
async def ajouter_prestation(
    nom: str = Form(...),
    categorie: str = Form(...),
    duree_minutes: int = Form(...),
    tarif: float = Form(...),
    description: Optional[str] = Form(None),
    db: Session = Depends(get_db),
):
    prestation = Prestation(
        nom=nom.strip(),
        categorie=categorie.strip().lower(),
        duree_minutes=duree_minutes,
        tarif=tarif,
        description=description.strip() if description else None,
        actif=True,
    )
    db.add(prestation)
    db.commit()
    return RedirectResponse(url="/prestations", status_code=303)


@app.post("/prestations/{prestation_id}/modifier")
async def modifier_prestation(
    prestation_id: int,
    nom: str = Form(...),
    categorie: str = Form(...),
    duree_minutes: int = Form(...),
    tarif: float = Form(...),
    description: Optional[str] = Form(None),
    db: Session = Depends(get_db),
):
    prestation = db.query(Prestation).filter(Prestation.id == prestation_id).first()
    if prestation:
        prestation.nom = nom.strip()
        prestation.categorie = categorie.strip().lower()
        prestation.duree_minutes = duree_minutes
        prestation.tarif = tarif
        prestation.description = description.strip() if description else None
        db.commit()
    return RedirectResponse(url="/prestations", status_code=303)


@app.post("/prestations/{prestation_id}/toggle")
async def basculer_prestation(prestation_id: int, db: Session = Depends(get_db)):
    prestation = db.query(Prestation).filter(Prestation.id == prestation_id).first()
    if prestation:
        prestation.actif = not prestation.actif
        db.commit()
    return RedirectResponse(url="/prestations", status_code=303)


# --- MODULE 4 : COMPTABILITÉ ---
@app.get("/compta", response_class=HTMLResponse)
async def page_compta(
    request: Request,
    rdv_id: Optional[int] = None,
    solde_message: Optional[str] = None,
    db: Session = Depends(get_db),
):
    params_app = get_or_create_params(db)
    ecritures = (
        db.query(EcritureCompta)
        .options(joinedload(EcritureCompta.cliente))
        .order_by(EcritureCompta.date_operation.desc())
        .all()
    )

    rdv_cible = None
    libelle_rdv_cible = ""
    if rdv_id:
        rdv_cible = (
            db.query(RendezVous)
            .options(joinedload(RendezVous.cliente), joinedload(RendezVous.prestations))
            .filter(RendezVous.id == rdv_id)
            .first()
        )
        if rdv_cible:
            soins_txt = " + ".join(p.nom for p in rdv_cible.prestations) or "Prestation"
            libelle_rdv_cible = f"{soins_txt} — {rdv_cible.cliente.prenom} {rdv_cible.cliente.nom}"

    total_recettes = sum(e.montant for e in ecritures if e.type_operation == "recette")
    paiements_en_attente = [e for e in ecritures if e.paiement_en_attente]
    total_paiement_en_attente = sum(e.montant for e in paiements_en_attente)
    total_en_cours_clinique = sum(
        e.montant for e in ecritures if e.type_operation == "en_cours_clinique"
    )
    total_depenses = sum(e.montant for e in ecritures if e.type_operation == "depense")
    solde_net = total_recettes - total_depenses

    return templates.TemplateResponse(
        request=request,
        name="compta.html",
        context={
            "page_title": "Comptabilité",
            "active_module": "compta",
            "params_app": params_app,
            "ecritures": ecritures,
            "rdv_cible": rdv_cible,
            "libelle_rdv_cible": libelle_rdv_cible,
            "date_aujourdhui_fr": datetime.now().strftime("%d/%m/%Y"),
            "total_recettes": total_recettes,
            "total_paiement_en_attente": total_paiement_en_attente,
            "paiements_en_attente": paiements_en_attente,
            "total_en_cours_clinique": total_en_cours_clinique,
            "total_depenses": total_depenses,
            "solde_net": solde_net,
            "solde_message": solde_message,
        },
    )


@app.post("/compta/ajouter")
async def ajouter_ecriture(
    type_operation: str = Form(...),
    categorie: str = Form(...),
    montant: float = Form(...),
    libelle: str = Form(...),
    moyen_paiement: Optional[str] = Form(None),
    date_operation_fr: Optional[str] = Form(None),
    notes: Optional[str] = Form(None),
    db: Session = Depends(get_db),
):
    date_op = (
        combiner_date_et_creneau(date_operation_fr, datetime.now().strftime("%Hh%M"))
        if date_operation_fr and date_operation_fr.strip()
        else datetime.now()
    )

    categorie_propre = categorie.strip().lower()
    type_final = type_operation
    if categorie_propre == "bon_clinique":
        type_final = "en_cours_clinique"

    est_attente = (moyen_paiement == "paiement_en_attente")

    ecriture = EcritureCompta(
        type_operation=type_final,
        categorie=categorie_propre,
        montant=abs(montant),
        libelle=libelle.strip(),
        moyen_paiement=moyen_paiement or None,
        paiement_en_attente=est_attente,
        date_operation=date_op,
        notes=notes.strip() if notes else None,
    )
    db.add(ecriture)
    db.commit()
    return RedirectResponse(url="/compta", status_code=303)


@app.post("/compta/solder-en-cours")
async def solder_en_cours_clinique(
    date_limite_fr: str = Form(...),
    db: Session = Depends(get_db),
):
    date_lim = parser_date_fr(date_limite_fr)
    fin_jour_lim = datetime.combine(date_lim, time(hour=23, minute=59, second=59))

    a_solder = (
        db.query(EcritureCompta)
        .filter(
            EcritureCompta.type_operation == "en_cours_clinique",
            EcritureCompta.date_operation <= fin_jour_lim,
        )
        .all()
    )

    montant_transfere = sum(e.montant for e in a_solder)
    nb_transfere = len(a_solder)
    maintenant = datetime.now()

    for e in a_solder:
        e.type_operation = "recette"
        e.solde_le = maintenant

    db.commit()
    msg = (
        f"{nb_transfere} opération(s) d'en-cours clinique transférée(s) vers les recettes "
        f"({montant_transfere:.2f} €) jusqu'au {date_lim.strftime('%d/%m/%Y')}."
    )
    return RedirectResponse(url=f"/compta?solde_message={msg}", status_code=303)


@app.post("/compta/{ecriture_id}/supprimer")
async def supprimer_ecriture(ecriture_id: int, db: Session = Depends(get_db)):
    ecriture = db.query(EcritureCompta).filter(EcritureCompta.id == ecriture_id).first()
    if ecriture:
        db.delete(ecriture)
        db.commit()
    return RedirectResponse(url="/compta", status_code=303)


# --- MODULE 5 : STATISTIQUES ---
@app.get("/stats", response_class=HTMLResponse)
async def page_stats(request: Request, db: Session = Depends(get_db)):
    params_app = get_or_create_params(db)
    rdvs = (
        db.query(RendezVous)
        .options(joinedload(RendezVous.cliente), joinedload(RendezVous.prestations))
        .all()
    )
    clientes = (
        db.query(Cliente)
        .options(joinedload(Cliente.rendez_vous), joinedload(Cliente.bons_cadeaux))
        .all()
    )
    ecritures = db.query(EcritureCompta).all()

    rdvs_payes = [r for r in rdvs if r.statut == "paye"]
    nb_total_rdv = len(rdvs)
    nb_payes = len(rdvs_payes)
    nb_attente_rdv = sum(1 for r in rdvs if r.statut == "paiement_en_attente")
    taux_paye = (nb_payes / nb_total_rdv * 100) if nb_total_rdv > 0 else 0.0

    ca_soins = sum(r.tarif_applique for r in rdvs_payes)
    panier_moyen = (ca_soins / nb_payes) if nb_payes > 0 else 0.0

    minutes_soins_payes = sum(
        p.duree_minutes for r in rdvs_payes for p in r.prestations
    )
    minutes_trajet_total = sum(r.duree_trajet_min or 0 for r in rdvs)
    heures_soins = round(minutes_soins_payes / 60.0, 1)
    heures_trajet = round(minutes_trajet_total / 60.0, 1)
    ca_par_heure_soin = (
        ca_soins / (minutes_soins_payes / 60.0) if minutes_soins_payes > 0 else 0.0
    )

    total_recettes = sum(e.montant for e in ecritures if e.type_operation == "recette")
    total_paiement_attente = sum(e.montant for e in ecritures if e.paiement_en_attente)
    total_en_cours = sum(
        e.montant for e in ecritures if e.type_operation == "en_cours_clinique"
    )
    total_depenses = sum(e.montant for e in ecritures if e.type_operation == "depense")
    total_bons_actifs_montant = sum(
        b.montant for c in clientes for b in c.bons_cadeaux if not b.utilise
    )

    clientes_recurrentes = sum(
        1
        for c in clientes
        if sum(1 for r in c.rendez_vous if r.statut == "paye") >= 2
    )
    taux_fidelisation = (
        (clientes_recurrentes / len(clientes) * 100) if len(clientes) > 0 else 0.0
    )

    stats_soins: dict[str, dict] = {}
    stats_categories: dict[str, dict] = {}
    for r in rdvs_payes:
        liste_p = r.prestations or []
        part_tarif = (r.tarif_applique / len(liste_p)) if liste_p else r.tarif_applique
        for p in liste_p:
            if p.nom not in stats_soins:
                stats_soins[p.nom] = {
                    "nom": p.nom,
                    "categorie": p.categorie,
                    "nb": 0,
                    "ca": 0.0,
                    "minutes": 0,
                }
            stats_soins[p.nom]["nb"] += 1
            stats_soins[p.nom]["ca"] += part_tarif
            stats_soins[p.nom]["minutes"] += p.duree_minutes

            if p.categorie not in stats_categories:
                stats_categories[p.categorie] = {
                    "categorie": p.categorie,
                    "nb": 0,
                    "ca": 0.0,
                }
            stats_categories[p.categorie]["nb"] += 1
            stats_categories[p.categorie]["ca"] += part_tarif

    soins_frequents = sorted(
        stats_soins.values(), key=lambda x: (-x["nb"], -x["ca"])
    )
    repartition_categories = sorted(
        stats_categories.values(), key=lambda x: (-x["ca"], -x["nb"])
    )

    stats_clientes = []
    for c in clientes:
        rdvs_c_payes = [r for r in c.rendez_vous if r.statut == "paye"]
        ca_c = sum(r.tarif_applique for r in rdvs_c_payes)
        km_c = sum(r.distance_trajet_km or 0.0 for r in c.rendez_vous)
        min_trajet_c = sum(r.duree_trajet_min or 0 for r in c.rendez_vous)
        bons_non_utilises = [b for b in c.bons_cadeaux if not b.utilise]
        ca_par_km_c = (ca_c / km_c) if km_c > 0 else None
        stats_clientes.append(
            {
                "id": c.id,
                "nom_complet": f"{c.prenom} {c.nom}",
                "nb_soins": len(rdvs_c_payes),
                "ca": ca_c,
                "km": round(km_c, 1),
                "min_trajet": min_trajet_c,
                "ca_par_km": ca_par_km_c,
                "bons_actifs_nb": len(bons_non_utilises),
                "bons_actifs_eur": sum(b.montant for b in bons_non_utilises),
            }
        )

    meilleurs_clientes = sorted(
        stats_clientes, key=lambda x: (-x["ca"], -x["nb_soins"])
    )
    km_par_cliente = sorted(stats_clientes, key=lambda x: -x["km"])
    distance_totale_km = round(sum(x["km"] for x in stats_clientes), 1)
    ca_par_km_global = (
        ca_soins / distance_totale_km if distance_totale_km > 0 else 0.0
    )

    return templates.TemplateResponse(
        request=request,
        name="stats.html",
        context={
            "page_title": "Statistiques",
            "active_module": "stats",
            "params_app": params_app,
            "nb_total_rdv": nb_total_rdv,
            "nb_payes": nb_payes,
            "nb_attente_rdv": nb_attente_rdv,
            "taux_paye": taux_paye,
            "ca_soins": ca_soins,
            "panier_moyen": panier_moyen,
            "heures_soins": heures_soins,
            "heures_trajet": heures_trajet,
            "ca_par_heure_soin": ca_par_heure_soin,
            "taux_fidelisation": taux_fidelisation,
            "clientes_recurrentes": clientes_recurrentes,
            "total_clientes": len(clientes),
            "total_recettes": total_recettes,
            "total_paiement_attente": total_paiement_attente,
            "total_en_cours": total_en_cours,
            "total_depenses": total_depenses,
            "distance_totale_km": distance_totale_km,
            "ca_par_km_global": ca_par_km_global,
            "total_bons_actifs_montant": total_bons_actifs_montant,
            "soins_frequents": soins_frequents,
            "repartition_categories": repartition_categories,
            "meilleurs_clientes": meilleurs_clientes,
            "km_par_cliente": km_par_cliente,
        },
    )


# --- MODULE 6 : PARAMÈTRES ---
@app.get("/parametres", response_class=HTMLResponse)
async def page_parametres(request: Request, db: Session = Depends(get_db)):
    params_app = get_or_create_params(db)
    return templates.TemplateResponse(
        request=request,
        name="parametres.html",
        context={
            "page_title": "Paramètres",
            "active_module": "parametres",
            "params_app": params_app,
            "themes_esthetique": THEMES_ESTHETIQUE,
        },
    )


@app.post("/parametres/enregistrer")
async def enregistrer_parametres(
    prenom: Optional[str] = Form(None),
    nom: Optional[str] = Form(None),
    nom_institut: str = Form(...),
    telephone: Optional[str] = Form(None),
    email: Optional[str] = Form(None),
    adresse_domicile: Optional[str] = Form(None),
    theme: str = Form("rose_poudre"),
    db: Session = Depends(get_db),
):
    params_app = get_or_create_params(db)
    adresse_propre = adresse_domicile.strip() if adresse_domicile else None

    if adresse_propre:
        if adresse_propre != params_app.adresse_domicile or params_app.latitude_domicile is None:
            lat, lon = geocoder_adresse(adresse_propre)
        else:
            lat, lon = params_app.latitude_domicile, params_app.longitude_domicile
    else:
        lat, lon = None, None

    params_app.prenom = prenom.strip().title() if prenom else None
    params_app.nom = nom.strip().upper() if nom else None
    params_app.nom_institut = nom_institut.strip() or "Mon Institut"
    params_app.telephone = telephone.strip() if telephone else None
    params_app.email = email.strip() if email else None
    params_app.adresse_domicile = adresse_propre
    params_app.latitude_domicile = lat
    params_app.longitude_domicile = lon
    params_app.theme = theme
    db.commit()
    return RedirectResponse(url="/parametres", status_code=303)