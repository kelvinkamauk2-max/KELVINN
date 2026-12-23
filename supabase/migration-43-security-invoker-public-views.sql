-- Ensure public read views obey the caller's table privileges and RLS policies.
-- Both underlying tables already have explicit public-read policies for the
-- published/staff rows exposed by these views.
ALTER VIEW public.public_contributors SET (security_invoker = true);
ALTER VIEW public.published_briefs SET (security_invoker = true);
