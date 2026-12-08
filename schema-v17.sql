-- schema-v17.sql
--
-- Fixes categories.sub_project_id's delete behavior from schema-v16.sql.
-- "on delete cascade" would destroy every category in a sub-project when that
-- sub-project is deleted. Every other container-delete here unlinks rather
-- than destroys (tasks.category_id is "on delete set null") — match that.

alter table public.categories drop constraint if exists categories_sub_project_id_fkey;
alter table public.categories
  add constraint categories_sub_project_id_fkey
  foreign key (sub_project_id) references public.sub_projects(id) on delete set null;
