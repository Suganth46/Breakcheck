BEGIN;

CREATE TABLE users (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  token_version INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE projects (
  baseline_spec_id INTEGER,
  spec_url TEXT,
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX projects_user_id_idx ON projects(user_id);

CREATE TABLE project_members (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (project_id, user_id)
);

CREATE INDEX project_members_user_id_idx ON project_members(user_id, project_id);

CREATE TABLE specs (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  version TEXT NOT NULL,
  content JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (project_id, version),
  UNIQUE (project_id, id)
);

ALTER TABLE projects ADD CONSTRAINT projects_baseline_spec_fkey
  FOREIGN KEY (id, baseline_spec_id) REFERENCES specs(project_id, id)
  ON DELETE SET NULL (baseline_spec_id);

CREATE TABLE comparisons (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  from_spec_id INTEGER,
  to_spec_id INTEGER,
  from_version TEXT NOT NULL,
  to_version TEXT NOT NULL,
  share_hash TEXT,
  result JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (project_id, from_spec_id) REFERENCES specs(project_id, id) ON DELETE SET NULL (from_spec_id),
  FOREIGN KEY (project_id, to_spec_id) REFERENCES specs(project_id, id) ON DELETE SET NULL (to_spec_id)
);

CREATE INDEX comparisons_project_history_idx ON comparisons(project_id, created_at DESC, id DESC);
CREATE INDEX comparisons_from_spec_id_idx ON comparisons(from_spec_id);
CREATE INDEX comparisons_to_spec_id_idx ON comparisons(to_spec_id);

CREATE TABLE clients (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  owner_contact TEXT NOT NULL,
  review JSONB
);

CREATE INDEX clients_project_id_idx ON clients(project_id);

CREATE TABLE field_usage (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  method TEXT NOT NULL CHECK (method IN ('GET', 'PUT', 'POST', 'DELETE', 'OPTIONS', 'HEAD', 'PATCH', 'TRACE')),
  path TEXT NOT NULL,
  location TEXT NOT NULL CHECK (location IN ('request', 'response')),
  field TEXT NOT NULL,
  status TEXT,
  media_type TEXT
);

CREATE INDEX field_usage_client_id_idx ON field_usage(client_id);

CREATE TABLE api_keys (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  key_hash TEXT NOT NULL UNIQUE,
  label TEXT CHECK (char_length(label) BETWEEN 1 AND 100),
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX api_keys_project_id_idx ON api_keys(project_id);

COMMIT;
