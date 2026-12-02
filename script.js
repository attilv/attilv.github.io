// ---------- Réglages ----------
const FICHIER_DONNEURS = "givers.txt";
const FICHIER_RECEVEURS = "recievers.txt";

// Fichier optionnel : une ligne par famille, noms séparés par des virgules.
// Personne ne peut offrir à un membre de sa propre famille.
// Une ligne qui commence par * est une famille avec exception :
// exactement une personne de cette famille pioche un membre de sa famille.
// Exemple :
//   *Anna,Ben,Chloé,David,Eva
//   Fred,Gina,Hugo
// Les personnes sans famille ne sont simplement pas écrites dans ce fichier.
const FICHIER_FAMILLES = "familles.txt";

// Fichier optionnel : cadeaux imposés, une ligne par cadeau, au format
//   Donneur,Receveur
// Exemple : Anna,Ben  -> Anna offrira obligatoirement un cadeau à Ben.
// Un cadeau imposé passe avant la règle des familles.
const FICHIER_IMPOSES = "imposes.txt";

// Change cette phrase pour obtenir un autre tirage.
// Tant qu'elle et les fichiers ne changent pas, le tirage reste identique
// pour tout le monde, quel que soit l'appareil utilisé.
const GRAINE = "mafille";

// ---------- Aléatoire reproductible ----------
function hacher(texte) {
  let h = 1779033703 ^ texte.length;
  for (let i = 0; i < texte.length; i++) {
    h = Math.imul(h ^ texte.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

function generateur(graine) {
  let a = graine;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function melanger(liste, hasard) {
  const copie = [...liste];
  for (let i = copie.length - 1; i > 0; i--) {
    const j = Math.floor(hasard() * (i + 1));
    [copie[i], copie[j]] = [copie[j], copie[i]];
  }
  return copie;
}

// ---------- Lecture des fichiers ----------
function lignes(texte) {
  return texte
    .split(/\r?\n/)
    .map((ligne) => ligne.trim())
    .filter((ligne) => ligne !== "");
}

async function lireListe(fichier) {
  const reponse = await fetch(fichier, { cache: "no-store" });
  if (!reponse.ok) throw new Error(`Impossible de lire ${fichier}`);
  const vus = new Set();
  return lignes(await reponse.text()).filter((nom) => {
    const cle = nom.toLowerCase();
    if (vus.has(cle)) return false;
    vus.add(cle);
    return true;
  });
}

// Renvoie { de: nom en minuscules -> numéro de famille,
//           exception: numéros des familles avec un cadeau interne }
function analyserFamilles(texte) {
  const de = new Map();
  const exception = new Set();
  lignes(texte).forEach((ligne, numero) => {
    let contenu = ligne;
    if (contenu.startsWith("*")) {
      exception.add(numero);
      contenu = contenu.slice(1);
    }
    contenu
      .split(/[,;]/)
      .map((n) => n.trim().toLowerCase())
      .filter(Boolean)
      .forEach((nom) => de.set(nom, numero));
  });
  return { de, exception };
}

async function lireFamilles(fichier) {
  const reponse = await fetch(fichier, { cache: "no-store" });
  if (reponse.status === 404) return { de: new Map(), exception: new Set() }; // optionnel
  if (!reponse.ok) throw new Error(`Impossible de lire ${fichier}`);
  return analyserFamilles(await reponse.text());
}

// Renvoie un Map : donneur en minuscules -> receveur en minuscules
async function lireImposes(fichier) {
  const reponse = await fetch(fichier, { cache: "no-store" });
  if (reponse.status === 404) return new Map(); // optionnel
  if (!reponse.ok) throw new Error(`Impossible de lire ${fichier}`);
  const imposes = new Map();
  for (const ligne of lignes(await reponse.text())) {
    const [don, rec] = ligne.split(/[,;]/).map((n) => n.trim().toLowerCase());
    if (!don || !rec) {
      throw new Error(`Ligne invalide dans ${fichier} : « ${ligne} » (format attendu : Donneur,Receveur)`);
    }
    imposes.set(don, rec);
  }
  return imposes;
}

// ---------- Tirage ----------
// Chaque donneur reçoit un receveur différent, jamais lui-même.
// Personne n'offre à un membre de sa famille, sauf dans une famille marquée *,
// où il y a exactement un cadeau interne.
// Recherche avec retour en arrière : trouve un tirage s'il en existe un.
function tirer(donneurs, receveurs, familles, imposes = new Map()) {
  if (donneurs.length > receveurs.length) {
    throw new Error("Il y a plus de donneurs que de receveurs : impossible de donner un receveur différent à chacun.");
  }

  const d = [...donneurs].sort((a, b) => a.localeCompare(b, "fr"));
  const r = [...receveurs].sort((a, b) => a.localeCompare(b, "fr"));
  const cle = (x) => x.toLowerCase();
  const famille = (nom) => familles.de.get(cle(nom));
  const memeFamille = (a, b) => famille(a) !== undefined && famille(a) === famille(b);
  const permis = (don, rec) =>
    cle(don) !== cle(rec) && (!memeFamille(don, rec) || familles.exception.has(famille(don)));

  const empreinte = JSON.stringify([
    [...familles.de].sort(),
    [...familles.exception].sort(),
    [...imposes].sort(),
  ]);
  const hasard = generateur(hacher(`${GRAINE}|${d.join(",")}|${r.join(",")}|${empreinte}`));

  // Candidats mélangés pour chaque donneur
  for (const don of imposes.keys()) {
    if (!d.some((x) => cle(x) === don)) {
      throw new Error(`Donneur imposé introuvable dans ${FICHIER_DONNEURS} : ${don}`);
    }
  }

  const candidats = d.map((don) => {
    const voulu = imposes.get(cle(don));
    if (voulu === undefined) return melanger(r.filter((rec) => permis(don, rec)), hasard);
    if (cle(don) === voulu) throw new Error(`${don} ne peut pas s'offrir un cadeau à lui-même.`);
    const rec = r.find((x) => cle(x) === voulu);
    if (!rec) throw new Error(`Receveur imposé introuvable dans ${FICHIER_RECEVEURS} : ${voulu}`);
    return [rec];
  });

  // On traite en premier les donneurs les plus contraints
  const ordre = d.map((_, i) => i).sort((a, b) => candidats[a].length - candidats[b].length);

  const choisis = new Array(d.length).fill(null);
  const pris = new Set();
  const internes = new Map(); // famille -> nombre de cadeaux internes

  function placer(k) {
    if (k === ordre.length) {
      return [...familles.exception].every((f) => internes.get(f) === 1);
    }
    const i = ordre[k];
    const don = d[i];
    for (const rec of candidats[i]) {
      if (pris.has(rec)) continue;
      const f = famille(don);
      const compte = memeFamille(don, rec) && familles.exception.has(f);
      if (compte && (internes.get(f) || 0) >= 1) continue; // un seul cadeau interne
      pris.add(rec);
      choisis[i] = rec;
      if (compte) internes.set(f, 1);
      if (placer(k + 1)) return true;
      pris.delete(rec);
      choisis[i] = null;
      if (compte) internes.delete(f);
    }
    return false;
  }

  if (!placer(0)) {
    throw new Error("Aucun tirage possible avec ces listes, ces familles et ces cadeaux imposés.");
  }

  const resultat = {};
  d.forEach((nom, i) => (resultat[nom] = choisis[i]));
  return resultat;
}

// ---------- Interface ----------
const selecteur = document.getElementById("donneur");
const bouton = document.getElementById("reveler");
const zone = document.getElementById("resultat");

let tirage = null;

function afficherErreur(message) {
  zone.hidden = false;
  zone.className = "resultat erreur";
  zone.textContent = message;
}

function masquerResultat() {
  zone.hidden = true;
  zone.className = "resultat";
  zone.textContent = "";
}

const CLE_STOCKAGE = "secret-santa-choix";

function lireChoix() {
  try {
    return localStorage.getItem(CLE_STOCKAGE);
  } catch {
    return null;
  }
}

function enregistrerChoix(nom) {
  try {
    localStorage.setItem(CLE_STOCKAGE, nom);
  } catch {
    // stockage indisponible (navigation privée, etc.) : le verrou ne survivra pas au rechargement
  }
}

// Une fois le nom choisi, on ne peut plus en changer
function verrouiller() {
  selecteur.disabled = true;
  bouton.hidden = true;
}

function afficherResultat(nom) {
  zone.hidden = false;
  zone.className = "resultat apparait";
  zone.innerHTML = "";

  const intro = document.createElement("p");
  intro.className = "petit";
  intro.textContent = "Tu offres un cadeau à";

  const receveur = document.createElement("p");
  receveur.className = "nom";
  receveur.textContent = tirage[nom];

  const discret = document.createElement("p");
  discret.className = "petit";
  discret.textContent = "Chut, c'est un secret !";

  zone.append(intro, receveur, discret);
}

async function demarrer() {
  try {
    const [donneurs, receveurs, familles, imposes] = await Promise.all([
      lireListe(FICHIER_DONNEURS),
      lireListe(FICHIER_RECEVEURS),
      lireFamilles(FICHIER_FAMILLES),
      lireImposes(FICHIER_IMPOSES),
    ]);

    tirage = tirer(donneurs, receveurs, familles, imposes);

    selecteur.innerHTML = '<option value="">Choisis ton nom</option>';
    [...donneurs]
      .sort((a, b) => a.localeCompare(b, "fr"))
      .forEach((nom) => {
        const option = document.createElement("option");
        option.value = nom;
        option.textContent = nom;
        selecteur.appendChild(option);
      });

    selecteur.disabled = false;
    bouton.disabled = false;

    // Si cet appareil a déjà été utilisé, on retrouve le nom, verrouillé
    const deja = lireChoix();
    if (deja && donneurs.includes(deja)) {
      selecteur.value = deja;
      verrouiller();
      afficherResultat(deja);
    }
  } catch (erreur) {
    selecteur.innerHTML = '<option value="">Indisponible</option>';
    const local = location.protocol === "file:";
    afficherErreur(
      local
        ? "Le navigateur bloque la lecture des fichiers .txt quand la page est ouverte directement. Lance un petit serveur local ou publie le site."
        : erreur.message
    );
  }
}

selecteur.addEventListener("change", masquerResultat);

bouton.addEventListener("click", () => {
  const nom = selecteur.value;
  if (!nom) {
    afficherErreur("Choisis d'abord ton nom dans la liste.");
    return;
  }

  if (!confirm(`Tu es bien ${nom} ? Tu ne pourras plus changer de nom ensuite.`)) return;

  enregistrerChoix(nom);
  verrouiller();
  afficherResultat(nom);
});

demarrer();
