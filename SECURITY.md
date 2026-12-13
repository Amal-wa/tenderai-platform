# Politique de sécurité

TenderAI est un **projet académique (Sup'Com)** : c'est un démonstrateur, sans version maintenue en
production. Les signalements restent les bienvenus. Ils sont traités au mieux, sans délai garanti.

## Signaler une vulnérabilité

- N'ouvrez **pas** d'issue publique contenant des détails exploitables.
- Utilisez le signalement privé de GitHub : onglet **Security** du dépôt, puis
  **Report a vulnerability**.
- Indiquez le composant concerné, les étapes pour reproduire et l'impact observé.

## Périmètre

| Dans le périmètre | Hors périmètre |
|---|---|
| `backend/services/api-gateway` (API FastAPI, migrations) | L'analyse IA : elle n'est pas implémentée (voir les limites connues) |
| `backend/services/scheduler` | Identifiants de développement du compose : connus et documentés |
| `frontend/` | Compromission de l'hôte ou du démon Docker |
| `backend/infra/docker-compose.yml` | |

## Mesures en place

Les contrôles de sécurité, chacun avec un lien vers son code, sont décrits dans la section
[Fonctions de sécurité du README](README.md#fonctions-de-sécurité). Les menaces considérées, avec
les mesures et les risques résiduels, sont dans le [modèle de menaces](docs/threat-model.md).

## Limites connues

Elles sont listées dans le [README](README.md#limites-connues). Les principales :
- les politiques RLS sont contournées lorsque l'API se connecte en propriétaire des tables ;
- le contexte RLS est posé avec `SET` au lieu de `SET LOCAL` ;
- la limitation de débit s'arrête si Redis est indisponible.

## Secrets

- Les fichiers `.env`, `*.pem` et `*.key` sont exclus du dépôt ([`.gitignore`](.gitignore)).
- La paire de clés de signature des JWT est lue depuis `backend/infra/.env`, jamais depuis le
  compose.
- Les secrets TOTP sont chiffrés avec Fernet, et les clés API comme les codes de secours sont
  stockés hachés en Argon2id.
