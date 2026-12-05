-- Project Manager — schema v15: a manager-specific "assigned" email template.
--
-- notifyManagerOfAssignment (src/lib/email.ts) used to reuse the
-- 'task_assigned' template to tell a project's manager that someone *else*
-- was assigned a task, which sent that manager a subject reading "You have
-- been assigned: ...", even though they weren't. This gives that
-- notification its own template and its own accurate subject line.

insert into public.email_templates (key, name, description, subject, html_body) values
(
  'manager_task_assigned',
  'Task assigned (manager notice)',
  'Sent to a project''s managers when someone else on the project is assigned a task.',
  '{{assignee_name}} was assigned: {{task_name}}',
  '<p>Hello {{recipient_name}},</p><p><strong>{{assignee_name}}</strong> was just assigned the task <strong>{{task_name}}</strong> in <strong>{{project_name}}</strong>.</p><table style="width:100%;border-collapse:collapse;margin-top:12px;"><tr><td style="padding:4px 0;color:#71717a;">Description</td><td style="padding:4px 0;">{{task_description}}</td></tr><tr><td style="padding:4px 0;color:#71717a;">Status</td><td style="padding:4px 0;">{{status}}</td></tr><tr><td style="padding:4px 0;color:#71717a;">Priority</td><td style="padding:4px 0;">{{priority}}</td></tr><tr><td style="padding:4px 0;color:#71717a;">Due</td><td style="padding:4px 0;">{{due_date}} ({{timezone}})</td></tr></table>'
)
on conflict (key) do nothing;
