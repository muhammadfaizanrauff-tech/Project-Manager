-- schema-v22.sql
--
-- The "welcome, new account" email (schema-v14.sql) told a new user an
-- account existed but never said what to sign in with. Adds the sign-in
-- email, password, and a link to the login page, so the one email a new
-- user gets is actually enough to log in with — no separate message needed.
--
-- Same guarded-UPDATE pattern as schema-v19.sql: only touches the row if
-- it's still at its original seeded wording, so an Admin's own rewrite in
-- Settings -> Email Templates is never overwritten.
--
-- Idempotent — safe to re-run.

update public.email_templates
   set subject = 'Welcome to {{organization_name}}, {{recipient_name}} — your login details',
       html_body = '<p>Hello {{recipient_name}},</p><p>An account has been created for you on Project Manager, under <strong>{{organization_name}}</strong>, with the role of <strong>{{role}}</strong>.</p><table style="width:100%;border-collapse:collapse;margin:16px 0;"><tr><td style="padding:4px 0;color:#71717a;">Email</td><td style="padding:4px 0;"><strong>{{recipient_email}}</strong></td></tr><tr><td style="padding:4px 0;color:#71717a;">Password</td><td style="padding:4px 0;"><strong>{{recipient_password}}</strong></td></tr></table><p><a href="{{login_url}}" style="display:inline-block;padding:10px 20px;border-radius:8px;background:#0f766e;color:#ffffff;text-decoration:none;font-weight:600;">Sign in</a></p><p style="font-size:12px;color:#71717a;">Or go to {{login_url}}</p>'
 where key = 'welcome_user'
   and subject = 'Welcome to {{organization_name}}, {{recipient_name}}'
   and html_body = '<p>Hello {{recipient_name}},</p><p>An account has been created for you on Project Manager, under <strong>{{organization_name}}</strong>, with the role of <strong>{{role}}</strong>.</p><p>Sign in to get started.</p>';
