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
powershell -ExecutionPolicy Bypass -File .\init-env.ps1
docker compose up -d
docker compose ps
```

[`init-env.ps1`](backend/infra/init-env.ps1) crée `backend/infra/.env` à partir de
[`.env.example`](backend/infra/.env.example) :
- il génère chaque secret manquant (mots de passe, clé Fernet, paire Ed25519) avec un générateur
  aléatoire cryptographique ;
- il n'écrase jamais une valeur existante et n'affiche aucun secret ;
- s'il manque une variable, `docker compose` s'arrête avec un message qui la nomme.

| Service | URL locale |
|---|---|
| API (Swagger, hors production) | http://localhost:8000/api/docs |
| Console MinIO | http://127.0.0.1:9001 |
| Vault (mode dev) | http://127.0.0.1:8200 |
| Mailpit (e-mails de dev) | http://127.0.0.1:8025 |

Tous les ports (API, PostgreSQL 5433, Redis 6379, MinIO, Vault, Mailpit) ne sont publiés que sur
`127.0.0.1`.

**E-mails** : le service `mailpit` capture tous les e-mails (vérification d'adresse, invitations,
mot de passe oublié) ; rien ne part vers Internet. Après une inscription, ouvrez
http://127.0.0.1:8025 : l'e-mail de vérification y arrive en 30 secondes au plus (rythme du
scheduler), et son lien valide l'adresse via le frontend local.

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
session, puis **les supprime toutes** à la fin. Ils ne tournent donc que sur une base dédiée :

- **Garde-fou** : `conftest.py` arrête pytest, avant tout import de l'application, si
  `DATABASE_URL` ne cible pas la base `tenderai_test`.
- **Lanceur** : [`scripts/run-tests.ps1`](backend/services/api-gateway/scripts/run-tests.ps1)
  - crée `tenderai_test`, avec l'extension `vector`, si elle n'existe pas ;
  - lance pytest dans un conteneur Linux jetable, construit à partir de l'image de l'API. Ce
    conteneur reprend l'environnement du compose, avec seulement la base remplacée par
    `tenderai_test` ;
  - garde les secrets à l'intérieur du conteneur.

Stack démarrée, depuis la racine du dépôt :

```powershell
powershell -ExecutionPolicy Bypass -File backend\services\api-gateway\scripts\run-tests.ps1
```

Les tests ne se lancent pas directement sous Windows : `python-magic` reste bloqué à l'import, faute
de `libmagic`.

Frontend, depuis `frontend/` :

```powershell
npx tsc --noEmit
npm run lint
npm run build
```

**Intégration continue** : [`.github/workflows/ci.yml`](.github/workflows/ci.yml) lance pytest avec
PostgreSQL et Redis (mêmes garde-fous `tenderai_test` et Redis `/1`), ruff, `tsc` + ESLint + build
du frontend, et Gitleaks sur tout l'historique. Actions épinglées par SHA, images par digest,
permissions en lecture seule.

---

## Stack technique

| Couche | Technologies |
|---|---|
| Frontend | Next.js 14 (App Router), React 18, TypeScript 5, Tailwind CSS 3, React Hook Form + Zod, Axios |
| API | Python 3.11, FastAPI 0.115, SQLAlchemy 2, Alembic (14 migrations), PyJWT, `argon2-cffi`, `cryptography`, `pyotp` |
| Données | PostgreSQL 15 (image `pgvector/pgvector`), Redis 7, MinIO : image `cgr.dev/chainguard/minio` épinglée par digest, car le projet MinIO est archivé depuis avril 2026 |
| Secrets | Variables d'environnement par défaut ; HashiCorp Vault 1.20 (mode dev) si `USE_VAULT=true` |
| Tâches planifiées | APScheduler : rotation des clés EdDSA (02:00 UTC), nettoyage des sessions (toutes les heures), envoi des e-mails (toutes les 30 s) |
| Conteneurs | Docker Compose ([`backend/infra/docker-compose.yml`](backend/infra/docker-compose.yml)) |

---

## Structure du dépôt

```
frontend/                         Next.js : pages (app/), composants, hooks, client API (lib/api.ts)
backend/infra/docker-compose.yml  PostgreSQL, Redis, MinIO, Vault, Mailpit, API, scheduler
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
- **Configuration de développement uniquement** : Vault en mode dev, `VAULT_SKIP_VERIFY=true`. Les
  secrets sont générés localement dans `backend/infra/.env`, et non stockés dans le dépôt.
- **MinIO est archivé depuis avril 2026** et `quay.io/minio/minio` n'est plus téléchargeable. Le
  compose utilise donc l'image maintenue par Chainguard, épinglée par digest. Ses mises à jour se
  font à la main, en changeant ce digest.
- **Limitation de débit inopérante hors connexion.** `RateLimitNormal` et `RateLimitStrict`
  ([`core/dependencies.py`](backend/services/api-gateway/app/core/dependencies.py),
  [`core/ratelimit.py`](backend/services/api-gateway/app/core/ratelimit.py)) ne comptent que les
  échecs de connexion : sur le dépôt de documents, les rôles et les utilisateurs, la limite annoncée
  ne se déclenche jamais. L'IP y est aussi passée à la place de l'e-mail.
- **Bug connu dans `get_current_auth`** ([`core/dependencies.py`](backend/services/api-gateway/app/core/dependencies.py),
  ligne 77) : `get_current_user(db=db)` est appelé sans l'argument `request`, d'où un `TypeError`.
  Aucune route ne l'utilise ; les 5 tests concernés sont marqués `xfail(strict=True)`.
- **RBAC : repli statique non branché** ([`core/permissions.py`](backend/services/api-gateway/app/core/permissions.py)).
  Quand le rôle existe en base sans la permission demandée, `check_permission` refuse sans consulter
  `ROLE_PERMISSIONS`. Brancher ce repli élargirait les accès : c'est une décision à prendre.
- **Chemin `/app/.env` codé en dur** dans [`jwt_handler.py`](backend/services/api-gateway/app/security/auth/jwt_handler.py) :
  les clés RS256/HS256 générées en secours y sont écrites, ce qui échoue hors de l'image Docker de
  l'API (la CI crée ce dossier pour contourner le problème).
- **Le choix d'offre est enregistré sur l'organisation sans effet** : aucune facturation, aucune limite.
- **`app/main.py` est monolithique** (environ 4 600 lignes).
- **Couverture de tests partielle** : les tests backend exigent une base PostgreSQL active et le
  frontend n'a pas de lanceur de tests ; il n'y a pas encore de scan de dépendances.

---

## Contexte

Projet académique réalisé à Sup'Com.

## Auteur

**Amel Ben Khalifa** — [github.com/Amal-wa](https://github.com/Amal-wa)
