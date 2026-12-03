BEGIN;

ALTER TABLE comparisons
  ADD COLUMN from_version TEXT,
  ADD COLUMN to_version TEXT;

UPDATE comparisons c SET from_version = s.version
FROM specs s WHERE s.project_id = c.project_id AND s.id = c.from_spec_id;
UPDATE comparisons c SET to_version = s.version
FROM specs s WHERE s.project_id = c.project_id AND s.id = c.to_spec_id;

ALTER TABLE comparisons
  ALTER COLUMN from_version SET NOT NULL,
  ALTER COLUMN to_version SET NOT NULL,
  ALTER COLUMN from_spec_id DROP NOT NULL,
  ALTER COLUMN to_spec_id DROP NOT NULL,
  DROP CONSTRAINT comparisons_project_id_from_spec_id_fkey,
  DROP CONSTRAINT comparisons_project_id_to_spec_id_fkey,
  ADD CONSTRAINT comparisons_project_id_from_spec_id_fkey
    FOREIGN KEY (project_id, from_spec_id) REFERENCES specs(project_id, id)
    ON DELETE SET NULL (from_spec_id),
  ADD CONSTRAINT comparisons_project_id_to_spec_id_fkey
    FOREIGN KEY (project_id, to_spec_id) REFERENCES specs(project_id, id)
    ON DELETE SET NULL (to_spec_id);

COMMIT;
