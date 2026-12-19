# Trivial Pursuit 3D — Multijoueur en ligne

Application web **Trivial Pursuit 3D** complète avec cartes de questions françaises, multijoueur temps réel (**Socket.IO**) et mode local.

## Fonctionnalités

- **Plateau & pions 3D (Three.js)** : 73 cases interactives (1 hub central, 42 cases extérieures dont 6 QG Camembert et 12 cases Rejouer, 6 rayons de 5 cases), pions camemberts 3D qui se remplissent au fil des victoires, sauts paraboliques et dé 3D animé.
- **180 cartes de questions françaises** : 30 questions par catégorie (*Géographie, Divertissement, Histoire, Arts & Littérature, Sciences & Nature, Sports & Loisirs*), avec anecdotes/explications.
- **Modes de cartes** :
  - **QCM (4 choix)** avec chrono optionnel (`15 s`, `25 s`, `40 s` ou sans chrono)
  - **Oral classique** avec révélation et validation manuelle
- **Multijoueur en ligne & local** :
  - Salons en ligne avec code à 6 caractères et lien d'invitation (`?room=XXXXXX`)
  - Reconnexion automatique en cas de rafraîchissement
  - Mode **Partie locale** (même écran)
  - **Bots IA** pour tester en solo ou compléter jusqu'à 6 joueurs
- **Personnalisation en direct** : thèmes rapides (*Classique FR, Pastel, Néon, Contraste élevé*) et édition des couleurs/noms des catégories synchronisée avec tout le salon.
- **Chat & Journal de partie** intégrés.

## Installation & lancement

```bash
npm install
npm start
```

Ouvrez ensuite **`http://localhost:3000`** dans votre navigateur.

Pour jouer en réseau local (Wi-Fi), partagez l'adresse IPv4 affichée dans le terminal par le serveur (ex. `http://192.168.x.x:3000`).

## Structure du projet

- `server.js` — Serveur Express + Socket.IO autoritaire (salons, tours, bots IA, chrono)
- `shared/board.js` — Graphe du plateau, calcul des déplacements exacts, chemins et thèmes
- `data/questions.js` — Banque de 180 questions françaises
- `public/index.html`, `public/styles.css` — Interface lobby, HUD, cartes 3D CSS et modales
- `public/js/scene3d.js` — Scène Three.js (plateau, éclairage, pions, dé, caméra)
- `public/js/card.js` — Contrôleur des cartes de questions
- `public/js/main.js` — Client Socket.IO et synchronisation de l'interface
