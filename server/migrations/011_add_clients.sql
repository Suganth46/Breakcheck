BEGIN;

CREATE TABLE clients (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  owner_contact TEXT NOT NULL
);

CREATE INDEX clients_project_id_idx ON clients(project_id);

CREATE TABLE field_usage (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  method TEXT NOT NULL CHECK (method IN ('GET', 'PUT', 'POST', 'DELETE', 'OPTIONS', 'HEAD', 'PATCH', 'TRACE')),
  path TEXT NOT NULL,
  location TEXT NOT NULL CHECK (location IN ('request', 'response')),
  field TEXT NOT NULL
);

CREATE INDEX field_usage_client_id_idx ON field_usage(client_id);

COMMIT;
