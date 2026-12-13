# TenderAI

> **Projet académique — Sup'Com.** Démonstrateur, pas un produit commercial : il n'a ni clients ni certification.

TenderAI est un espace de travail pour les équipes qui répondent aux appels d'offres publics : chaque
organisation y gère ses membres, ses rôles et ses documents. Le projet sert surtout à mettre en
œuvre une chaîne d'authentification et d'isolation des données sérieuse : JWT EdDSA, 2FA TOTP,
RBAC, RLS PostgreSQL et journal d'audit chaîné par hash. L'analyse IA des dossiers est prévue
mais **pas encore implémentée** (voir [Limites connues](#limites-connues)).

---

## Problème adressé

Répondre à un appel d'offres mobilise plusieurs personnes autour de documents sensibles (offres
techniques, prix, pièces administratives). Il faut donc :

- isoler les données de chaque organisation ;
- donner à chaque membre des droits adaptés à son rôle ;
- protéger les comptes au-delà du mot de passe ;
- garder une trace vérifiable des actions sensibles.

TenderAI implémente ce socle. L'analyse automatique des dossiers viendra ensuite.

---

## Architecture

```mermaid
flowchart LR
    U[Navigateur] --> F["Frontend<br/>Next.js 14 · :3000"]
    F -->|"REST · cookies httpOnly"| A["API<br/>FastAPI · :8000"]
    A --> P[("PostgreSQL 15<br/>pgvector · politiques RLS")]
    A --> R[("Redis 7<br/>rate limiting · idempotence")]
    A --> M[("MinIO<br/>documents par organisation")]
    A -.->|"si USE_VAULT=true"| V["Vault 1.20<br/>mode dev"]
    S["Scheduler<br/>APScheduler"] -->|"en-tête X-Scheduler-Secret"| A
```

Chaque requête traverse cette pile de middlewares, déclarée dans
[`app/main.py`](backend/services/api-gateway/app/main.py) et implémentée dans
[`app/core/middleware.py`](backend/services/api-gateway/app/core/middleware.py) (ordre d'exécution) :

`RequestId → Logging → SSRFGuard → Idempotency → RateLimit → TenantContext → JWTAuth → RBAC → CORS → SecurityHeaders`

---

## Fonctions de sécurité

| Fonction | Implémentation | Code |
|---|---|---|
| Signature des JWT | EdDSA (Ed25519) ; clés publiques exposées en JWKS (`/.well-known/jwks.json`) ; rotation planifiée chaque nuit par le scheduler | [`app/auth.py`](backend/services/api-gateway/app/auth.py), [`security/auth/jwt_handler.py`](backend/services/api-gateway/app/security/auth/jwt_handler.py), [`security/auth/key_manager.py`](backend/services/api-gateway/app/security/auth/key_manager.py), [`routers/auth_jwks.py`](backend/services/api-gateway/app/routers/auth_jwks.py) |
| Révocation des jetons | Le `jti` de chaque JWT est vérifié contre les sessions non révoquées ; l'utilisateur peut lister et révoquer ses sessions | [`JWTAuthMiddleware`](backend/services/api-gateway/app/core/middleware.py), [`models/auth_session.py`](backend/services/api-gateway/app/models/auth_session.py) |
| Mots de passe | Argon2id (`argon2-cffi`) avec re-hachage si les paramètres changent | [`app/auth.py`](backend/services/api-gateway/app/auth.py) |
| 2FA TOTP | Secret TOTP chiffré avec Fernet (`SECRET_ENCRYPTION_KEY`) ; codes de secours hachés en Argon2id | [`routers/totp.py`](backend/services/api-gateway/app/routers/totp.py), [`security/totp.py`](backend/services/api-gateway/app/security/totp.py) |
| Cookies de session | `httponly=True`, `samesite="strict"`, `secure` en production | [`security/cookies.py`](backend/services/api-gateway/app/security/cookies.py) |
| RBAC | 6 rôles (`superadmin`, `admin`, `manager`, `analyst`, `contributor`, `viewer`) et leurs permissions | [`core/permissions.py`](backend/services/api-gateway/app/core/permissions.py), [`core/dependencies.py`](backend/services/api-gateway/app/core/dependencies.py) |
| Isolation par organisation | Filtrage par `tenant_id` dans l'API, et politiques RLS PostgreSQL sur `app.current_tenant` (voir les limites) | [`migrations 0001`](backend/services/api-gateway/alembic/versions/0001_init_multitenant.py), [`app/database.py`](backend/services/api-gateway/app/database.py) |
| Journal d'audit | Chaque entrée contient le hash SHA-256 de l'entrée précédente | [`app/audit_service.py`](backend/services/api-gateway/app/audit_service.py) |
| Clés API | Clé générée côté serveur, seule son empreinte Argon2id est stockée ; révocables | [`security/api_keys.py`](backend/services/api-gateway/app/security/api_keys.py), [`routers/api_keys.py`](backend/services/api-gateway/app/routers/api_keys.py) |
| Limitation de débit | Token bucket dans Redis (script Lua) : 100 req/min authentifié, 10 req/min anonyme (300 et 60 en développement) | [`RateLimitMiddleware`](backend/services/api-gateway/app/core/middleware.py) |
| Garde SSRF | Rejette les corps JSON (POST/PUT/PATCH) contenant des URL vers des plages privées (RFC 1918, 4193, 3927, loopback) | [`SSRFGuardMiddleware`](backend/services/api-gateway/app/core/middleware.py) |
| En-têtes HTTP | CSP, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` ; HSTS en production | [`SecurityHeadersMiddleware`](backend/services/api-gateway/app/core/middleware.py) |
| Documents | Stockage MinIO sous un préfixe par organisation (`raw/{tenant_id}/…`) ; dépôt journalisé dans l'audit | [`app/storage.py`](backend/services/api-gateway/app/storage.py) |

---

## Démarrage rapide (Windows · PowerShell · Docker)

Prérequis : Docker Desktop, Git, Node.js 20 ou plus récent (pour le frontend).

```powershell
git clone https://github.com/Amal-wa/tenderai-platform.git
cd tenderai-platform\backend\infra
Copy-Item .env.example .env
```

Ensuite, remplissez `backend/infra/.env` en suivant les commentaires de `.env.example`, qui
expliquent comment générer les clés en PowerShell. Lancez ensuite les services :

```powershell
docker compose up -d
docker compose ps
```

| Service | URL locale |
|---|---|
| API (Swagger, hors production) | http://localhost:8000/api/docs |
| Console MinIO | http://localhost:9001 |
| Vault (mode dev) | http://localhost:8200 |

Les migrations Alembic s'exécutent au démarrage du conteneur `api-gateway`.

Frontend, depuis la racine du dépôt :

```powershell
cd frontend
npm ci
npm run dev
```

Le frontend est alors servi sur http://localhost:3000.

---

## Tests

Les tests backend utilisent une vraie base PostgreSQL : la fixture de
[`tests/conftest.py`](backend/services/api-gateway/tests/conftest.py) crée les tables au début de la
session, puis **les supprime toutes** à la fin. Ne les lancez jamais contre la base de développement.

```powershell
cd backend\services\api-gateway
poetry install
poetry run pytest
```

Frontend, depuis `frontend/` :

```powershell
npx tsc --noEmit
npm run build
```

---

## Stack technique

| Couche | Technologies |
|---|---|
| Frontend | Next.js 14 (App Router), React 18, TypeScript 5, Tailwind CSS 3, React Hook Form + Zod, Axios |
| API | Python 3.11, FastAPI 0.115, SQLAlchemy 2, Alembic (14 migrations), PyJWT, `argon2-cffi`, `cryptography`, `pyotp` |
| Données | PostgreSQL 15 (image `pgvector/pgvector`), Redis 7, MinIO |
| Secrets | Variables d'environnement par défaut ; HashiCorp Vault 1.20 (mode dev) si `USE_VAULT=true` |
| Tâches planifiées | APScheduler : rotation des clés EdDSA (02:00 UTC), nettoyage des sessions (toutes les heures), envoi des e-mails (toutes les 30 s) |
| Conteneurs | Docker Compose ([`backend/infra/docker-compose.yml`](backend/infra/docker-compose.yml)) |

---

## Structure du dépôt

```
frontend/                         Next.js : pages (app/), composants, hooks, client API (lib/api.ts)
backend/infra/docker-compose.yml  PostgreSQL, Redis, MinIO, Vault, API, scheduler
backend/services/api-gateway/     API FastAPI : app/, alembic/versions/, tests/
backend/services/scheduler/       Service APScheduler qui appelle les endpoints internes de l'API
```

---

## Limites connues

- **L'analyse IA n'est pas implémentée.** `POST /api/v1/analyse/run` renvoie un résultat fictif
  (« Analyse en cours de développement ») et l'export PDF répond `501 Not Implemented`
  ([`routers/analyse.py`](backend/services/api-gateway/app/routers/analyse.py)).
- **RLS ne protège que si l'API se connecte avec un rôle restreint.** Les politiques ne s'appliquent
  ni à un superutilisateur ni au propriétaire des tables, car celles-ci ne sont pas en
  `FORCE ROW LEVEL SECURITY`. Aucune migration ne crée de rôle de connexion dédié. Avec le compte
  `postgres`, l'isolation repose uniquement sur le filtrage par `tenant_id` dans l'API.
- **Le contexte RLS est posé avec `SET`, pas `SET LOCAL`** ([`app/database.py`](backend/services/api-gateway/app/database.py)).
  Sa portée est donc la connexion entière, et non la seule transaction.
- **La limitation de débit s'arrête si Redis est indisponible** : les requêtes passent alors sans limite.
- **Configuration de développement uniquement** : Vault en mode dev, `VAULT_SKIP_VERIFY=true`,
  Redis sans mot de passe, identifiants PostgreSQL et MinIO de développement dans le compose.
- **Le choix d'offre est enregistré sur l'organisation sans effet** : aucune facturation, aucune limite.
- **`app/main.py` est monolithique** (environ 4 600 lignes).
- **Couverture de tests partielle** : les tests backend exigent une base PostgreSQL active, le
  frontend n'a pas de lanceur de tests, et il n'y a pas d'intégration continue.

---

## Contexte

Projet académique réalisé à Sup'Com.

## Auteur

**Amel Ben Khalifa** — [github.com/Amal-wa](https://github.com/Amal-wa)
