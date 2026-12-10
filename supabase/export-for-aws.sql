-- Run with psql --tuples-only --no-align to save one consistent JSON export.
select jsonb_build_object(
  'profiles', coalesce((select jsonb_agg(to_jsonb(src)) from public.profiles src), '[]'::jsonb),
  'school_settings', coalesce((select jsonb_agg(to_jsonb(src)) from public.school_settings src), '[]'::jsonb),
  'students', coalesce((select jsonb_agg(to_jsonb(src)) from public.students src), '[]'::jsonb),
  'case_history', coalesce((select jsonb_agg(to_jsonb(src)) from public.case_history src), '[]'::jsonb),
  'action_plans', coalesce((select jsonb_agg(to_jsonb(src)) from public.action_plans src), '[]'::jsonb),
  'session_logs', coalesce((select jsonb_agg(to_jsonb(src)) from public.session_logs src), '[]'::jsonb),
  'status_events', coalesce((select jsonb_agg(to_jsonb(src)) from public.status_events src), '[]'::jsonb),
  'documents', coalesce((select jsonb_agg(to_jsonb(src)) from public.documents src), '[]'::jsonb),
  'call_slips', coalesce((select jsonb_agg(to_jsonb(src)) from public.call_slips src), '[]'::jsonb),
  'waivers', coalesce((select jsonb_agg(to_jsonb(src)) from public.waivers src), '[]'::jsonb),
  'alerts', coalesce((select jsonb_agg(to_jsonb(src)) from public.alerts src), '[]'::jsonb)
);
