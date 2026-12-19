# Trivial Pursuit — Multijoueur en ligne

Jeu de **Trivial Pursuit** multijoueur temps réel (Node.js + Express + Socket.IO) avec plateau 3D interactif, **1 008 questions françaises** (504 Adulte + 504 Enfant) et interface **Liquid Glass**.

## Déployer sur Render (recommandé)

1. Connectez-vous sur https://render.com avec votre compte GitHub **Naloulii**.
2. Cliquez sur **New + → Web Service** et sélectionnez **`Naloulii/trivial-pursuit-3d`**.
3. Render détecte automatiquement `render.yaml` (`npm install`, `npm start`, plan gratuit).
4. Cliquez sur **Deploy Web Service**.

## Lancer en local

```bash
npm install
npm start
```

Ouvrez ensuite **`http://localhost:3000`**.

## Fonctionnalités

- **Multijoueur en ligne fiable** (Socket.IO WebSocket) sur mobile 4G/5G, Wi-Fi et ordinateur, avec **nombre de joueurs illimité**.
- **Mode Même écran** (local) et **Bots IA**.
- **1 008 questions françaises** : 504 **Adulte** + 504 **Enfant**, parties mixtes équitables avec badge à côté de chaque nom.
- **Tirage au dé pour l'ordre de jeu** au démarrage (avec départage).
- **6 cases Duel**, **6 cases Rejouer**, **6 QG Camembert** : duels **tour par tour** avec **une question différente par joueur** et mort subite en cas d'égalité.
- **3 ambiances de plateau** (*Ciel*, *Bois*, *Casino*), secteurs colorés illustrés avec le nom de chaque catégorie, éditeur de couleurs en direct et chat/journal de partie.
