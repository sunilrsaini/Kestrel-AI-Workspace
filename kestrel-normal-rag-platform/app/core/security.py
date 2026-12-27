import jwt
from pydantic import ValidationError

from app.core.exceptions import AuthenticationError, ConfigurationError
from app.schemas.context import InternalContext

ALGORITHM = "RS256"
AUDIENCE = "kestrel-internal"


def verify_context(token: str, public_key: str) -> InternalContext:
    if not public_key:
        raise ConfigurationError("Internal public key is not configured.")
    try:
        claims = jwt.decode(
            token,
            public_key,
            algorithms=[ALGORITHM],
            audience=AUDIENCE,
            options={"require": ["exp", "aud"]},
        )
        return InternalContext.model_validate(claims)
    except (jwt.InvalidTokenError, ValidationError) as error:
        raise AuthenticationError("Invalid internal context.") from error
