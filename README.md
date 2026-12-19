# Trivial Pursuit 3D — Multijoueur en ligne (GitHub Pages)

Jouable directement en ligne sans serveur grâce à **GitHub Pages** + **PeerJS (WebRTC P2P)** :

👉 **https://naloulii.github.io/trivial-pursuit-3d/**

## Fonctionnalités

- **Plateau & pions 3D (Three.js)** : 73 cases interactives (1 hub central, 42 cases extérieures dont **6 QG Camembert**, **6 cases Duel** violettes et or, **6 cases Rejouer**, 6 rayons de 5 cases), pions camemberts 3D qui se remplissent, sauts paraboliques et dé 3D animé.
- **Tirage au dé pour l'ordre de jeu** : chaque nouvelle partie démarre par un lancer de dé entre tous les joueurs (avec départage en cas d'égalité).
- **Duels tour par tour (questions différentes)** : sur une case Duel, le challenger choisit un adversaire et une catégorie (avec vol de camembert possible). Chacun répond **à son tour à sa propre question**, avec **mort subite** en cas d'égalité.
- **180 cartes de questions françaises** : 30 questions par catégorie (*Géographie, Divertissement, Histoire, Arts & Littérature, Sciences & Nature, Sports & Loisirs*), en mode **QCM (4 choix + chrono)** ou **Oral classique**.
- **Multijoueur en ligne P2P (WebRTC) & mode local** : créez un salon et partagez le lien `?room=CODE`. L'onglet de l'hôte héberge la partie directement dans le navigateur (il doit rester ouvert pendant la partie). Inclut aussi le mode **Partie locale** (même écran) et des **Bots IA**.
- **Personnalisation en direct** : thèmes rapides (*Classique FR, Pastel, Néon, Contraste élevé*) et édition des couleurs/noms des catégories synchronisée avec tous les joueurs.
- **Chat & Journal de partie** intégrés.

## Tester en local

```bash
npm install
npm start
```

Ouvrez ensuite **`http://localhost:3000`**.

## Architecture

- `index.html`, `styles.css`, `.nojekyll` — Frontend statique hébergé sur GitHub Pages
- `js/scene3d.js` — Scène Three.js 3D (via CDN jsDelivr)
- `js/engine.js` — Moteur de jeu autoritaire pur JS (exécuté chez l'hôte ou en local)
- `js/net.js` — Transport PeerJS (WebRTC P2P) + mode local
- `js/card.js` — Cartes de questions avec retournement 3D CSS
- `js/main.js` — Interface lobby, HUD, duels et synchronisation
- `shared/board.js` — Graphe du plateau et thèmes
- `data/questions.js` — Banque de 180 questions françaises
- `server.js` — Petit serveur statique pour prévisualisation locale
