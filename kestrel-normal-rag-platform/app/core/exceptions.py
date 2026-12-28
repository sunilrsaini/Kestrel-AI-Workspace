class AppError(Exception):
    status_code = 500
    title = "Internal error"


class AuthenticationError(AppError):
    status_code = 401
    title = "Authentication required"


class PermissionDeniedError(AppError):
    status_code = 403
    title = "Permission denied"


class ConfigurationError(AppError):
    status_code = 503
    title = "Service not configured"


class DatabaseUnavailableError(AppError):
    status_code = 503
    title = "Database unavailable"


class VectorStoreError(AppError):
    status_code = 502
    title = "Vector store request failed"


class LLMError(AppError):
    status_code = 502
    title = "Model request failed"
