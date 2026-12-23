-- Keep SECURITY DEFINER RPCs out of the anonymous API surface.
-- Authenticated application roles retain the existing explicit grants.
REVOKE EXECUTE ON FUNCTION public.decide_account(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.record_fee_payment(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.set_role(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_member_growth_metrics() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.can_message_conversation(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.create_direct_conversation(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.member_messaging_eligible(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.review_news_automation_draft(uuid, text, text) FROM PUBLIC, anon;

-- These SECURITY DEFINER functions are trigger-only, not client RPCs.
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.notify_member_new_follower() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.notify_story_author_new_comment() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.stories_before_write() FROM PUBLIC, anon, authenticated;

-- This access check is used by signed-in readers and the messaging UI.
REVOKE EXECUTE ON FUNCTION public.has_reading_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_reading_access() TO authenticated, service_role;

-- Intentionally public, safe-purpose functions remain callable:
-- current_role() supports RLS checks, newsletter_subscriber_count() returns
-- only an aggregate, and unsubscribe_newsletter() requires a matching token.
