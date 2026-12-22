.PHONY: setup dev test lint build

setup:
	cd engine && py -3.12 -m venv .venv && .venv/Scripts/pip install -r requirements.txt
	cd extension && npm install

test:
	cd engine && .venv/Scripts/pytest tests -v
	cd extension && npm run test

lint:
	cd extension && npm run typecheck && npm run lint

build:
	cd extension && npm run build

dev:
	powershell -ExecutionPolicy Bypass -File ./start-komalens.ps1
