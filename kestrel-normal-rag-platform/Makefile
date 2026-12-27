.PHONY: install test run

install:
	pip install -e ".[dev]"

test:
	pytest

run:
	uvicorn app.main:app --reload --port 8100
