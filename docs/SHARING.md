# Report links and project sharing

## Report links

Owners can open a comparison and select **Share report** to issue or revoke a
read-only link. Anyone with the link sees that saved result and owner contacts.
A new link invalidates the old one. The token stays in the URL fragment until
the page submits it in a POST body. Existing databases need `097_share.sql`.

## Project sharing

The project creator is its owner. An owner can add existing BreakCheck accounts
by email as editors or viewers, change their roles, and remove their access.
No invitation email is sent. Owners can manage members, API keys, the project
name, and project deletion. Editors can upload/manage specs, register clients,
compare versions, and change the CI baseline, but cannot manage members, API
keys, or project deletion/name. Viewers can read project data but cannot change
it. These role checks are enforced by the API as well as the dashboard.

Existing databases must apply `server/migrations/038_add_project_members.sql`
before running the updated API; fresh databases receive the same table from
`server/schema.sql`.
