export const DEFAULT_STATE = {
  version: "2.0.0",
  profile: {
    businessName: "Atelier Beauté",
    practitionerName: "Esthéticienne à Domicile",
    sector: "Kervignac, Hennebont, Lorient & alentours",
    phone: "06 00 00 00 00",
    siret: "",
    urssafRate: 21.2,
    acreActive: false,
    travelFreeKm: 15,
    travelFeeExtra: 5
  },
  services: [
    {
      id: "srv_1",
      name: "Soin Visage Hydra-Éclat Sur-Mesure",
      category: "Soins Visage",
      duration: 60,
      price: 68,
      description: "Double nettoyage, gommage enzymatique, modelage facial drainant et masque bio-cellulose.",
      active: true
    },
    {
      id: "srv_2",
      name: "Soin Visage Kobido & Lift Sculptant",
      category: "Soins Visage",
      duration: 75,
      price: 85,
      description: "Massage japonais raffermissant, stimulation des points d'acupression et sérum repulpant.",
      active: true
    },
    {
      id: "srv_3",
      name: "Modelage Corps Californien Relaxant",
      category: "Soins Corps",
      duration: 60,
      price: 75,
      description: "Modelage enveloppant aux huiles végétales tièdes sur table chauffante installée à domicile.",
      active: true
    },
    {
      id: "srv_4",
      name: "Rituel Corps Gommage & Enveloppement",
      category: "Soins Corps",
      duration: 90,
      price: 98,
      description: "Exfoliation corps entier au sucre fin, enveloppement karité tiède et modelage dos.",
      active: true
    },
    {
      id: "srv_5",
      name: "Forfait Épilation Jambes Entières + Maillot + Aisselles",
      category: "Épilations",
      duration: 60,
      price: 52,
      description: "Cire haute tolérance basse température, lotion apaisante post-épilation.",
      active: true
    },
    {
      id: "srv_6",
      name: "Épilation Sourcils Restructuration & Lèvre",
      category: "Épilations",
      duration: 25,
      price: 22,
      description: "Dessin de la ligne au fil ou à la pince et finition cire douce.",
      active: true
    },
    {
      id: "srv_7",
      name: "Beauté des Mains Complète & Semi-Permanent",
      category: "Mains & Pieds",
      duration: 60,
      price: 46,
      description: "Limage, travail des cuticules, pose de vernis semi-permanent renforcé et huile nourrissante.",
      active: true
    },
    {
      id: "srv_8",
      name: "Soin Spa des Pieds Callus Peeling",
      category: "Mains & Pieds",
      duration: 50,
      price: 48,
      description: "Traitement anti-callosités doux, gommage, modelage plantaire et hydratation intense.",
      active: true
    }
  ],
  clients: [
    {
      id: "cli_1",
      firstName: "Camille",
      lastName: "Le Gall",
      phone: "06 14 28 53 90",
      email: "camille.legall@exemple.fr",
      address: "14 Rue des Bruyères",
      postalCode: "56700",
      city: "Kervignac",
      travelMin: 10,
      skinType: "Sensible & déshydratée",
      allergies: "Huiles essentielles d'agrumes, colophane",
      notes: "Cire basse température uniquement. Stationnement devant le garage.",
      birthday: "1991-05-18",
      lastVisit: "2026-12-10",
      totalSpent: 136,
      visitCount: 2
    },
    {
      id: "cli_2",
      firstName: "Élodie",
      lastName: "Marrec",
      phone: "06 45 89 12 30",
      email: "",
      address: "8 Impasse du Verger",
      postalCode: "56700",
      city: "Hennebont",
      travelMin: 16,
      skinType: "Mixte à imperfections",
      allergies: "Aucune connue",
      notes: "Aime la pression ferme lors des massages. Préfère les créneaux entre 13h30 et 17h.",
      birthday: "1986-11-04",
      lastVisit: "2026-09-12",
      totalSpent: 150,
      visitCount: 2
    },
    {
      id: "cli_3",
      firstName: "Sophie",
      lastName: "Kerbrat",
      phone: "06 78 21 90 44",
      email: "sophie.kerbrat@exemple.fr",
      address: "22 Avenue de l'Océan",
      postalCode: "56680",
      city: "Plouhinec",
      travelMin: 22,
      skinType: "Sèche & mature",
      allergies: "Parfums synthétiques",
      notes: "Digicode portail : 4812. Prévoir 5 € de frais de déplacement au-delà de 15 km.",
      birthday: "1978-02-23",
      lastVisit: "2026-11-19",
      totalSpent: 255,
      visitCount: 3
    }
  ],
  appointments: [
    {
      id: "apt_1",
      date: "2026-12-10",
      startTime: "09:30",
      clientId: "cli_1",
      serviceIds: ["srv_1"],
      duration: 60,
      travelFee: 0,
      discount: 0,
      totalPrice: 68,
      status: "paid",
      paymentMethod: "CB / Sans contact",
      notes: "Soin Hydra-Éclat réalisé avec masque apaisant."
    },
    {
      id: "apt_2",
      date: "2026-12-10",
      startTime: "14:00",
      clientId: "cli_2",
      serviceIds: ["srv_5"],
      duration: 60,
      travelFee: 0,
      discount: 0,
      totalPrice: 52,
      status: "confirmed",
      paymentMethod: "Espèces",
      notes: ""
    },
    {
      id: "apt_3",
      date: "2026-12-10",
      startTime: "16:30",
      clientId: "cli_3",
      serviceIds: ["srv_2"],
      duration: 75,
      travelFee: 5,
      discount: 0,
      totalPrice: 90,
      status: "confirmed",
      paymentMethod: "Virement / Wero",
      notes: "Séance Kobido + déplacement Plouhinec."
    },
    {
      id: "apt_4",
      date: "2026-12-11",
      startTime: "10:00",
      clientId: "cli_1",
      serviceIds: ["srv_7", "srv_6"],
      duration: 85,
      travelFee: 0,
      discount: 0,
      totalPrice: 68,
      status: "confirmed",
      paymentMethod: "CB / Sans contact",
      notes: "Duo semi-permanent + restructuration sourcils."
    }
  ],
  expenses: [
    {
      id: "exp_1",
      date: "2026-12-02",
      label: "Carburant tournée domicile (Gazole)",
      category: "Déplacements",
      amount: 46.50,
      notes: "Plein mensuel tournée"
    },
    {
      id: "exp_2",
      date: "2026-12-05",
      label: "Cartouches cire basse T°, bandes & draps d'examen",
      category: "Consommables",
      amount: 94.20,
      notes: "Fournisseur esthétique pro"
    },
    {
      id: "exp_3",
      date: "2026-12-08",
      label: "Assurance RC Professionnelle (mensualité)",
      category: "Assurance & Gestion",
      amount: 24.00,
      notes: ""
    }
  ],
  campaigns: [
    {
      id: "cmp_1",
      date: "2026-12-01",
      title: "Relance épilation & soins d'hiver",
      channel: "SMS",
      recipientCount: 12,
      preview: "Bonjour Camille, votre esthéticienne à domicile vous propose ses créneaux douceur de décembre..."
    }
  ]
};
