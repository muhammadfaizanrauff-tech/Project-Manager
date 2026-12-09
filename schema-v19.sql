-- schema-v19.sql
--
-- Refreshes the wording of the email templates seeded by schema-v14/v15.sql
-- to say "assignment" instead of "project", matching the UI rename. These
-- are UPDATEs, not the usual "insert ... on conflict do nothing" seed
-- pattern, because the rows already exist in any deployment that ran those
-- files — an insert would never touch them. Each UPDATE is guarded by the
-- exact original text, so it only refreshes a template still at its seeded
-- wording; an Admin's own edit in Settings → Email Templates is left alone.
-- Idempotent — safe to re-run (a second run matches nothing and changes nothing).

update public.email_templates
   set name = 'Added to an assignment',
       description = 'Sent when a person is assigned to an assignment.',
       html_body = '<p>Hello {{recipient_name}},</p><p>You have been assigned to the assignment <strong>{{project_name}}</strong>, under {{organization_name}}.</p>'
 where key = 'added_to_project'
   and name = 'Added to a project'
   and description = 'Sent when a person is assigned to a project.'
   and html_body = '<p>Hello {{recipient_name}},</p><p>You have been assigned to the project <strong>{{project_name}}</strong>, under {{organization_name}}.</p>';

update public.email_templates
   set description = 'Sent to an assignment''s managers when someone else on the assignment is assigned a task.'
 where key = 'manager_task_assigned'
   and description = 'Sent to a project''s managers when someone else on the project is assigned a task.';
