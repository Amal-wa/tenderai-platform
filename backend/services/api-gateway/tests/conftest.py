import os
import pytest
import sys
from pathlib import Path
from uuid import uuid4
from datetime import datetime, timezone, timedelta
from urllib.parse import urlparse

from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

sys.path.insert(0, str(Path(__file__).parent.parent))

# ------------------------------------------------------------------------------
# Garde-fou : la fixture setup_test_db ci-dessous SUPPRIME toutes les tables en
# fin de session. Les tests ne doivent donc jamais viser une autre base que la
# base de test dédiée. Cette vérification s'exécute AVANT tout import de `app`,
# car app.database crée sa connexion dès l'import.
# ------------------------------------------------------------------------------
TEST_DATABASE_NAME = "tenderai_test"


def _assert_test_database() -> None:
    """Arrête pytest si DATABASE_URL ne cible pas la base `tenderai_test`.

    N'affiche que le nom de la base visée, jamais l'URL (qui contient le mot de passe).
    """
    raw_url = os.getenv("DATABASE_URL", "")
    try:
        database_name = make_url(raw_url).database if raw_url else None
    except Exception:
        database_name = None
    if database_name != TEST_DATABASE_NAME:
        pytest.exit(
            f"Tests refusés : DATABASE_URL doit cibler la base « {TEST_DATABASE_NAME} » "
            f"(base actuelle : {database_name or 'non définie'}). "
            "Utilisez scripts/run-tests.ps1.",
            returncode=2,
        )


_assert_test_database()

# Même principe pour Redis : la fixture _reset_rate_limit_buckets supprime des
# clés, elle ne doit donc viser que la base Redis de test (/1), jamais celle du
# développement (/0).
TEST_REDIS_DB = "1"


def _test_redis_url() -> str:
    """Renvoie REDIS_URL si elle vise la base Redis de test (/1), sinon arrête pytest.

    N'affiche que l'index de la base visée, jamais l'URL (qui contient le mot de passe).
    """
    raw_url = os.getenv("REDIS_URL", "")
    db_index = urlparse(raw_url).path.lstrip("/") if raw_url else ""
    if db_index != TEST_REDIS_DB:
        pytest.exit(
            f"Tests refusés : REDIS_URL doit viser la base Redis « /{TEST_REDIS_DB} » "
            f"(base actuelle : {'/' + db_index if db_index else 'non définie'}). "
            "Utilisez scripts/run-tests.ps1.",
            returncode=2,
        )
    return raw_url


_test_redis_url()

from app.auth import get_password_hash  # noqa: E402  (import après le garde-fou)
from app.models import User, Tenant, Role, AuthSession, APIKey
from app.database import SessionLocal, Base, engine
from app.security.api_keys import generate_api_key
from fastapi.testclient import TestClient
from app.main import app


@pytest.fixture(scope="session", autouse=True)
def setup_test_db():
    Base.metadata.create_all(bind=engine)
    yield
    Base.metadata.drop_all(bind=engine)


@pytest.fixture(autouse=True)
def _reset_rate_limit_buckets():
    """Vide les seaux de limitation de débit avant chaque test.

    RateLimitMiddleware garde ses compteurs dans Redis (clés ratelimit:*). Sans
    cette purge, les requêtes des tests précédents épuisent le seau et les tests
    suivants reçoivent 429. Seules les clés ratelimit:* de la base de test (/1)
    sont supprimées.
    """
    import redis

    client = redis.from_url(_test_redis_url())
    for key in client.scan_iter("ratelimit:*"):
        client.delete(key)
    yield


@pytest.fixture
def db():
    connection = engine.connect()
    transaction = connection.begin()
    session = SessionLocal(bind=connection)
    
    yield session
    
    session.close()
    transaction.rollback()
    connection.close()


def _patch_session_local(monkeypatch, connection) -> list[str]:
    """Lie toutes les sessions ouvertes par l'app à la connexion du test.

    Certains composants n'utilisent pas get_db (surchargé ci-dessous) mais ouvrent
    leur propre session avec SessionLocal(), par exemple JWTAuthMiddleware et
    TenantContextMiddleware. Sans ce patch, ils travaillent sur une autre connexion
    et ne voient pas les lignes créées dans la transaction du test.

    Chaque module app.* chargé dont l'attribut SessionLocal est l'objet d'origine
    est patché : aujourd'hui app.database et app.core.middleware. Renvoie la liste
    des modules patchés. Le code de l'app n'est pas modifié.
    """
    from app import database as app_database

    original = app_database.SessionLocal
    test_session_factory = sessionmaker(bind=connection)
    patched = []
    for name, module in list(sys.modules.items()):
        if (name == "app" or name.startswith("app.")) and getattr(module, "SessionLocal", None) is original:
            monkeypatch.setattr(module, "SessionLocal", test_session_factory)
            patched.append(name)
    return sorted(patched)


@pytest.fixture
def client(db, monkeypatch):
    def override_get_db():
        return db

    from app.database import get_db
    app.dependency_overrides[get_db] = override_get_db
    _patch_session_local(monkeypatch, db.get_bind())

    with TestClient(app) as client:
        yield client

    app.dependency_overrides.clear()


@pytest.fixture
def tenant(db):
    tenant = Tenant(
        id=uuid4(),
        name="Test Organization",
        email="org@example.com",
        subscription_plan="professional",
        is_active=True,
        tenant_metadata={"color": "#D4A84B"}
    )
    db.add(tenant)
    db.commit()
    db.refresh(tenant)
    return tenant


@pytest.fixture
def role(db, tenant):
    role = Role(
        id=uuid4(),
        tenant_id=tenant.id,
        name="user",
        description="Regular user",
        permissions={"documents": "read", "profile": "read"},
        is_system=False
    )
    db.add(role)
    db.commit()
    db.refresh(role)
    return role


@pytest.fixture
def test_user(db, tenant, role):
    user = User(
        id=uuid4(),
        tenant_id=tenant.id,
        role_id=role.id,
        email="user@example.com",
        full_name="Test User",
        hashed_password=get_password_hash("SecurePassword123"),
        is_active=True,
        is_deleted=False,
        email_verified=True,
        last_login_at=datetime.now(timezone.utc)
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


@pytest.fixture
def auth_token(client, db, test_user):
    """JWT d'accès et AuthSession active portant le même jti.

    JWTAuthMiddleware refuse tout jeton dont le jti ne correspond pas à une
    AuthSession non révoquée et non expirée : on crée donc cette session dans la
    transaction du test (annulée en fin de test).
    """
    from app.security import create_access_token
    from app.auth import verify_token
    from uuid import UUID

    token = create_access_token(
        data={"sub": str(test_user.id), "tenant_id": str(test_user.tenant_id)},
        expires_delta=timedelta(hours=1)
    )
    payload = verify_token(token)  # vérifie la signature et donne le jti généré
    now = datetime.now(timezone.utc)
    db.add(AuthSession(
        id=uuid4(),
        user_id=test_user.id,
        tenant_id=test_user.tenant_id,
        jti=UUID(payload["jti"]),
        token_type="access",
        user_agent="pytest",
        ip_address="127.0.0.1",
        created_at=now,
        expires_at=now + timedelta(hours=1),
        revoked_at=None,
    ))
    db.commit()
    return token


@pytest.fixture
def auth_token_session(db, auth_token):
    """AuthSession créée par auth_token : la session « courante » de ce jeton."""
    from app.auth import verify_token
    from uuid import UUID

    jti = UUID(verify_token(auth_token)["jti"])
    return db.query(AuthSession).filter(AuthSession.jti == jti).one()


@pytest.fixture
def auth_session(db, test_user):
    session = AuthSession(
        id=uuid4(),
        user_id=test_user.id,
        tenant_id=test_user.tenant_id,
        jti=uuid4(),
        token_type="access",
        user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
        ip_address="192.168.1.100",
        created_at=datetime.now(timezone.utc),
        expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
        revoked_at=None,
        last_used_at=None
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return session


@pytest.fixture
def api_key(db, test_user):
    full_key, prefix, key_hash = generate_api_key()
    
    api_key = APIKey(
        id=uuid4(),
        tenant_id=test_user.tenant_id,
        user_id=test_user.id,
        name="Test API Key",
        key_prefix=prefix,
        key_hash=key_hash,
        permissions=["documents:read"],
        expires_at=None,
        revoked_at=None,
        last_used_at=None
    )
    db.add(api_key)
    db.commit()
    db.refresh(api_key)
    return api_key
