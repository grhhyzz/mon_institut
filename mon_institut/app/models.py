from datetime import datetime
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Table,
    Text,
)
from sqlalchemy.orm import declarative_base, relationship

Base = declarative_base()

rdv_prestations = Table(
    "rdv_prestations",
    Base.metadata,
    Column("rendez_vous_id", Integer, ForeignKey("rendez_vous.id"), primary_key=True),
    Column("prestation_id", Integer, ForeignKey("prestations.id"), primary_key=True),
)


class Cliente(Base):
    """Module Gestion clientèle : identité, fiche soin, géolocalisation, bons cadeaux et historique."""

    __tablename__ = "clientes"

    id = Column(Integer, primary_key=True, index=True)
    nom = Column(String(100), nullable=False, index=True)
    prenom = Column(String(100), nullable=False, index=True)
    telephone = Column(String(30), nullable=True)
    email = Column(String(150), nullable=True)
    adresse = Column(Text, nullable=True)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)

    type_peau = Column(String(100), nullable=True)
    allergies_contre_indications = Column(Text, nullable=True)
    preferences_soin = Column(Text, nullable=True)
    notes_generales = Column(Text, nullable=True)

    date_creation = Column(DateTime, default=datetime.utcnow, nullable=False)

    rendez_vous = relationship(
        "RendezVous",
        back_populates="cliente",
        cascade="all, delete-orphan",
    )
    ecritures_compta = relationship(
        "EcritureCompta",
        back_populates="cliente",
    )
    bons_cadeaux = relationship(
        "BonCadeau",
        back_populates="cliente",
        cascade="all, delete-orphan",
    )


class Prestation(Base):
    """Module Prestations : catalogue des soins, durées et tarifs."""

    __tablename__ = "prestations"

    id = Column(Integer, primary_key=True, index=True)
    nom = Column(String(150), nullable=False, index=True)
    categorie = Column(String(80), nullable=False, index=True)
    duree_minutes = Column(Integer, nullable=False)
    tarif = Column(Float, nullable=False)
    description = Column(Text, nullable=True)
    actif = Column(Boolean, default=True, nullable=False)

    rendez_vous = relationship(
        "RendezVous",
        secondary=rdv_prestations,
        back_populates="prestations",
    )


class RendezVous(Base):
    """Module Agenda : planification multi-soins, trajets et suivi des statuts."""

    __tablename__ = "rendez_vous"

    id = Column(Integer, primary_key=True, index=True)
    date_debut = Column(DateTime, nullable=False, index=True)
    date_fin = Column(DateTime, nullable=False)

    # Statuts : "rdv", "paye", "paiement_en_attente"
    statut = Column(String(30), default="rdv", nullable=False, index=True)

    # Tarif cumulé figé au moment du RDV : ne change pas si les tarifs du catalogue évoluent ensuite
    tarif_applique = Column(Float, nullable=False)

    distance_trajet_km = Column(Float, nullable=True)
    duree_trajet_min = Column(Integer, nullable=True)

    notes = Column(Text, nullable=True)

    cliente_id = Column(Integer, ForeignKey("clientes.id"), nullable=False, index=True)
    prestation_id = Column(Integer, ForeignKey("prestations.id"), nullable=True, index=True)

    cliente = relationship("Cliente", back_populates="rendez_vous")
    prestations = relationship(
        "Prestation",
        secondary=rdv_prestations,
        back_populates="rendez_vous",
    )
    ecriture_compta = relationship(
        "EcritureCompta",
        back_populates="rendez_vous",
        uselist=False,
    )


class EcritureCompta(Base):
    """Module Comptabilité : recettes, paiement en attente, en-cours clinique et dépenses."""

    __tablename__ = "ecritures_compta"

    id = Column(Integer, primary_key=True, index=True)
    date_operation = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)

    # Type : "recette", "en_cours_clinique", "depense"
    type_operation = Column(String(30), nullable=False, index=True)

    # Catégorie : inclut "bon_clinique", "prestation", "vente_produit", "bon_cadeau", etc.
    categorie = Column(String(80), nullable=False, index=True)

    montant = Column(Float, nullable=False)
    moyen_paiement = Column(String(30), nullable=True)
    paiement_en_attente = Column(Boolean, default=False, nullable=False, index=True)
    solde_le = Column(DateTime, nullable=True)

    libelle = Column(String(200), nullable=False)
    notes = Column(Text, nullable=True)

    rendez_vous_id = Column(Integer, ForeignKey("rendez_vous.id"), nullable=True)
    cliente_id = Column(Integer, ForeignKey("clientes.id"), nullable=True)

    rendez_vous = relationship("RendezVous", back_populates="ecriture_compta")
    cliente = relationship("Cliente", back_populates="ecritures_compta")


class BonCadeau(Base):
    """Bons cadeaux délivrés aux clientes et suivi de leur utilisation."""

    __tablename__ = "bons_cadeaux"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(50), nullable=True)
    montant = Column(Float, nullable=False)
    libelle = Column(String(150), nullable=True)
    date_emission = Column(DateTime, default=datetime.utcnow, nullable=False)
    utilise = Column(Boolean, default=False, nullable=False, index=True)
    date_utilisation = Column(DateTime, nullable=True)
    notes = Column(Text, nullable=True)

    cliente_id = Column(Integer, ForeignKey("clientes.id"), nullable=False, index=True)
    cliente = relationship("Cliente", back_populates="bons_cadeaux")


class ParametresApp(Base):
    """Profil de l'esthéticienne, adresse de départ à domicile et thème esthétique."""

    __tablename__ = "parametres_app"

    id = Column(Integer, primary_key=True, index=True)
    prenom = Column(String(100), nullable=True)
    nom = Column(String(100), nullable=True)
    nom_institut = Column(String(150), default="Mon Institut", nullable=False)
    telephone = Column(String(30), nullable=True)
    email = Column(String(150), nullable=True)
    adresse_domicile = Column(Text, nullable=True)
    latitude_domicile = Column(Float, nullable=True)
    longitude_domicile = Column(Float, nullable=True)
    theme = Column(String(40), default="rose_poudre", nullable=False)