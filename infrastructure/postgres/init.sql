\set ON_ERROR_STOP 1

SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', service, service || '_local')
FROM unnest(ARRAY['application', 'allocation', 'examination', 'results', 'notifications', 'simulator']) AS service
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = service)
\gexec

SELECT format('CREATE DATABASE %I OWNER %I', service, service)
FROM unnest(ARRAY['application', 'allocation', 'examination', 'results', 'notifications', 'simulator']) AS service
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = service)
\gexec

SELECT format('REVOKE CONNECT ON DATABASE %I FROM PUBLIC', service)
FROM unnest(ARRAY['application', 'allocation', 'examination', 'results', 'notifications', 'simulator']) AS service
\gexec
