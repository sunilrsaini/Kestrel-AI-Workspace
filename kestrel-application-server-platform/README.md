# Kestrel Application Server Platform

Independent application-server project. This is a folder-structure starter:
routes, database access, authentication, service clients and business features
are not implemented yet.

## Architecture boundary

```text
Frontend → Application Server → Normal RAG or Agentic RAG
```

The frontend communicates only with the Application Server. The Application
Server is intended to authenticate and authorize requests, apply application
rules, manage application data, select the appropriate private RAG backend and
relay streaming responses. It does not contain RAG or agent implementations.

## Folder structure

```text
kestrel-application-server-platform/
├── app/
│   ├── api/v1/              # HTTP routes and request dependencies
│   ├── core/                # Configuration, security, errors and logging
│   ├── services/            # Business logic by application feature
│   │   ├── identity_access/
│   │   ├── conversations/
│   │   ├── knowledge/
│   │   ├── prompt_library/
│   │   ├── notifications/
│   │   ├── administration/
│   │   ├── analytics_audit/
│   │   └── feedback/
│   ├── models/              # Application and database models
│   ├── schemas/             # Request, response and integration contracts
│   ├── db/                  # Database configuration and sessions
│   ├── repositories/        # Database operations
│   ├── clients/             # Outbound service and API calls
│   │   ├── normal_rag/
│   │   ├── agentic_rag/
│   │   └── external_api/
│   ├── streaming/           # Response streaming and event forwarding
│   ├── events/              # Application events
│   └── workers/             # Background work
├── migrations/              # Database migrations
├── tests/
│   ├── unit/
│   ├── integration/
│   └── contract/
└── infra/                   # Deployment configuration
```

These packages are placeholders rather than deployed microservices. Extract
services into separate deployments only after defining ownership and contracts.
The RAG clients will need authenticated, authorized internal communication;
secrets management, tenant isolation, timeouts, observability and deployment
controls must be implemented before production use.
