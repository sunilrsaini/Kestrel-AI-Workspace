class AppError(Exception):
    status_code = 500
    title = "Internal error"


class DatabaseUnavailableError(AppError):
    status_code = 503
    title = "Database unavailable"
