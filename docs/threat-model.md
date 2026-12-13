# Modèle de menaces — TenderAI (STRIDE)

Ce modèle de menaces est volontairement court. Chaque mesure citée renvoie au code qui
l'implémente, et chaque risque résiduel correspond à une limite connue du
[README](../README.md#limites-connues).

Chemins abrégés : `app/` désigne `backend/services/api-gateway/app/`.

## Actifs

| Actif | Où il vit |
|---|---|
| Paire de clés EdDSA de signature des JWT | Variables d'environnement (`backend/infra/.env`) et volume `api_keys` ; Vault si `USE_VAULT=true` |
| Mots de passe | PostgreSQL, hachés en Argon2id |
| Secrets TOTP et codes de secours | PostgreSQL : secrets chiffrés avec Fernet (`SECRET_ENCRYPTION_KEY`), codes hachés en Argon2id |
| Sessions et refresh tokens | Cookies httpOnly côté client ; table `auth_sessions` côté serveur |
| Clés API | PostgreSQL : empreinte Argon2id uniquement |
| Documents | MinIO, sous le préfixe `raw/{tenant_id}/…` |
| Données des organisations | PostgreSQL, colonne `tenant_id` et politiques RLS |
| Journal d'audit | Table `audit_logs`, en ajout seul et chaînée par hash |

## Frontières de confiance

1. **Navigateur → API** : port 8000, avec des cookies httpOnly et `SameSite=Strict`.
2. **Scheduler → endpoints internes de l'API** : secret partagé dans l'en-tête `X-Scheduler-Secret`.
3. **API → PostgreSQL, Redis, MinIO et Vault** : réseau Docker `tenderai_net`, en clair. Ces
   services sont aussi publiés sur l'hôte, mais **uniquement sur `127.0.0.1`**.

## Menaces STRIDE

| | Menace | Mesure en place | Risque résiduel |
|---|---|---|---|
| **S** | Jeton forgé ou altéré | Signature EdDSA (Ed25519) vérifiée ([`security/auth/jwt_handler.py`](../backend/services/api-gateway/app/security/auth/jwt_handler.py)) | Clé privée dans un fichier `.env` en développement |
| **S** | Jeton d'accès volé | Durée de vie de 15 min dans le compose ; `jti` vérifié contre les sessions non révoquées ; révocation des sessions par l'utilisateur ([`core/middleware.py`](../backend/services/api-gateway/app/core/middleware.py)) | — |
| **S** | Refresh token volé et rejoué | Rotation : rejouer un jeton déjà remplacé révoque toutes les sessions de l'utilisateur ([`app/main.py`](../backend/services/api-gateway/app/main.py), endpoint `/auth/refresh`) | — |
| **S** | Force brute sur le mot de passe | 5 échecs par minute et par IP ou e-mail, comptés en base (`RateLimitStrict`, [`core/ratelimit.py`](../backend/services/api-gateway/app/core/ratelimit.py)) ; mots de passe en Argon2id ([`app/auth.py`](../backend/services/api-gateway/app/auth.py)) | — |
| **S** | Force brute sur le code TOTP | Même limite de 5 essais par minute ; codes de secours hachés ([`routers/totp.py`](../backend/services/api-gateway/app/routers/totp.py), [`security/totp.py`](../backend/services/api-gateway/app/security/totp.py)) | — |
| **S** | Appel forgé des endpoints internes | Secret comparé à temps constant (`compare_digest`) ([`routers/scheduler.py`](../backend/services/api-gateway/app/routers/scheduler.py), [`routers/email.py`](../backend/services/api-gateway/app/routers/email.py)) | Un seul secret partagé |
| **T** | Altération du journal d'audit | Déclencheurs qui interdisent `UPDATE` et `DELETE` ([`migration 0005`](../backend/services/api-gateway/alembic/versions/0005_audit_logs.py)) ; chaîne SHA-256 avec verrou `FOR UPDATE` ([`audit_service.py`](../backend/services/api-gateway/app/audit_service.py)) | Aucun outil ne vérifie la chaîne ; un propriétaire des tables peut supprimer les déclencheurs |
| **T** | Document altéré après dépôt | Empreinte SHA-256 enregistrée au dépôt ([`app/main.py`](../backend/services/api-gateway/app/main.py), `/me/documents/upload`) | — |
| **R** | Contestation d'une action | Journal d'audit avec l'utilisateur, l'organisation, l'action, l'IP et le user-agent ([`audit_service.py`](../backend/services/api-gateway/app/audit_service.py)) | — |
| **I** | Accès aux données d'une autre organisation | Filtrage par `tenant_id` dans l'API ; les routes `/{tenant_id}/…` répondent 403 si le `tenant_id` diffère de celui de l'utilisateur ; politiques RLS ([`migration 0001`](../backend/services/api-gateway/alembic/versions/0001_init_multitenant.py)) | RLS contourné si l'API se connecte en propriétaire des tables (pas de `FORCE`, aucun rôle restreint créé) ; contexte posé avec `SET` au lieu de `SET LOCAL` ([`app/database.py`](../backend/services/api-gateway/app/database.py)) |
| **I** | Fuite de secrets TOTP ou de clés API depuis la base | Fernet pour les secrets TOTP ; Argon2id pour les clés API ([`security/api_keys.py`](../backend/services/api-gateway/app/security/api_keys.py)) | La clé Fernet se trouve dans l'environnement |
| **I** | Lecture cross-origin, clickjacking | CORS en liste blanche (`CORS_ALLOWED_ORIGINS`) ; CSP, `X-Frame-Options: DENY`, `nosniff` (`SecurityHeadersMiddleware`, [`core/middleware.py`](../backend/services/api-gateway/app/core/middleware.py)) | Cookies `Secure` seulement en production |
| **I** | SSRF via une URL envoyée à l'API | Les corps JSON contenant une URL vers une plage privée sont rejetés (`SSRFGuardMiddleware`) | Seuls les corps JSON sont inspectés |
| **I** | Accès direct aux services de données | Ports publiés uniquement sur `127.0.0.1` ; Redis protégé par mot de passe ; secrets générés localement par [`init-env.ps1`](../backend/infra/init-env.ps1) ([`docker-compose.yml`](../backend/infra/docker-compose.yml)) | Accessibles à tout processus local ; Vault en mode dev |
| **D** | Saturation de l'API | Token bucket Redis (`RateLimitMiddleware`) | Contournée si Redis est indisponible ou en erreur |
| **D** | Dépôt de fichiers volumineux ou piégés | 50 Mo au maximum ; type MIME vérifié sur le contenu (`python-magic`) : PDF, DOC, DOCX | — |
| **E** | Action au-delà de son rôle | RBAC à 6 rôles (`RBACMiddleware`, [`core/permissions.py`](../backend/services/api-gateway/app/core/permissions.py)) ; invitations réservées à `admin` et `superadmin` | — |

## Hors périmètre

- L'analyse IA, qui n'est pas implémentée.
- Compromission de l'hôte ou du démon Docker.
- Chaîne d'approvisionnement : il n'y a pas encore de scan de dépendances.
