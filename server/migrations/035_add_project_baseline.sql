BEGIN;
ALTER TABLE projects ADD COLUMN baseline_spec_id INTEGER;
ALTER TABLE projects ADD CONSTRAINT projects_baseline_spec_fkey
  FOREIGN KEY (id, baseline_spec_id) REFERENCES specs(project_id, id)
  ON DELETE SET NULL (baseline_spec_id);
COMMIT;
