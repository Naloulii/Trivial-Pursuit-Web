# Trivial Pursuit Web — Multijoueur en ligne

Jeu de **Trivial Pursuit** multijoueur temps réel (Node.js + Express + Socket.IO) avec plateau 3D interactif, **2 000 questions françaises** (**1 000 Adulte** + **1 000 Enfant**) et interface **Liquid Glass** (mode clair et mode sombre).

- **Jouer en ligne (GitHub Pages)** : https://naloulii.github.io/Trivial-Pursuit-Web/
- **Dépôt GitHub** : https://github.com/Naloulii/Trivial-Pursuit-Web
- **Serveur temps réel (Render)** : `https://trivial-pursuit-3d.onrender.com`

## Fonctionnalités

- **Multijoueur en ligne fiable** (Socket.IO WebSocket) sur mobile 4G/5G, Wi-Fi et ordinateur, avec **nombre de joueurs illimité**.
- **Reprise de partie** : si un joueur (hôte ou invité) se déconnecte et revient sur le menu principal, une bannière propose de **revenir dans la partie en cours**.
- **Mode Même écran** (local) et **Bots IA**.
- **2 000 questions françaises** : **1 000 Adulte** + **1 000 Enfant** réparties sur 6 catégories, avec parties mixtes équitables et badge à côté de chaque nom.
- **Tirage au dé pour l'ordre de jeu** au démarrage (avec départage en cas d'égalité).
- **6 cases Duel**, **6 cases Rejouer**, **6 QG Camembert** :
  - À l'atterrissage sur une **case Duel**, la caméra tourne autour du pion pendant le son dédié avant d'ouvrir l'interface de duel.
  - Duels **tour par tour** avec **une question différente par joueur**, mort subite en cas d'égalité et possibilité de voler un camembert.
- **Interface Liquid Glass & Mode sombre** : bascule clair/sombre (`🌙` / `☀️`) synchronisée entre l'UI et l'éclairage/textures du plateau 3D, responsive mobile et bureau.
- **3 ambiances de plateau** (*Ciel*, *Bois*, *Casino*), secteurs colorés illustrés avec noms de catégories orientés vers le centre, éditeur de couleurs en direct et chat/journal de partie.
- **Audio intégré** : musique de fond adaptative (salon / duel) et effets sonores (SFX) réglables depuis la modale audio.

## Architecture en ligne

- **Frontend** : hébergé sur **GitHub Pages** (`Naloulii/Trivial-Pursuit-Web`, branche `main`).
- **Backend** : serveur **Node.js + Express + Socket.IO** hébergé sur **Render** (`render.yaml`).

## Déployer le serveur sur Render

1. Connectez-vous sur https://render.com avec votre compte GitHub **Naloulii**.
2. Cliquez sur **New + → Web Service** et sélectionnez **`Naloulii/Trivial-Pursuit-Web`**.
3. Render détecte automatiquement `render.yaml` (`npm install`, `npm start`, plan gratuit).
4. Cliquez sur **Deploy Web Service**.

## Lancer en local

```bash
npm install
npm start
```

Ouvrez ensuite **`http://localhost:3000`**.
