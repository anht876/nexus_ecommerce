-- Run in Query Tool while connected to nexus_manual_identity.
-- On a clean database after identity:setup + node tools/seed-identity-demo.cjs (v3):
-- users=13 including platform Admin (12 demo users), roles=5, privileges=70, system_configs=57,
-- 4 each of seller_upgrade_requests/address fixtures/auth_sessions/password_reset_tokens/
-- login_attempts/outbox_events/reputation_transactions/user_ratings/penalties/adjustments,
-- 3 reputation_disputes, and 13 user_reputation_summaries. user_roles and role_privileges
-- depend on the seeded role-to-user and SRS privilege mappings; audit_logs is append-only.

SELECT 'users' AS table_name, COUNT(*)::int AS row_count FROM public.users
UNION ALL SELECT 'roles', COUNT(*)::int FROM public.roles
UNION ALL SELECT 'privileges', COUNT(*)::int FROM public.privileges
UNION ALL SELECT 'user_roles', COUNT(*)::int FROM public.user_roles
UNION ALL SELECT 'role_privileges', COUNT(*)::int FROM public.role_privileges
UNION ALL SELECT 'user_addresses', COUNT(*)::int FROM public.user_addresses
UNION ALL SELECT 'seller_upgrade_requests', COUNT(*)::int FROM public.seller_upgrade_requests
UNION ALL SELECT 'auth_sessions', COUNT(*)::int FROM public.auth_sessions
UNION ALL SELECT 'password_reset_tokens', COUNT(*)::int FROM public.password_reset_tokens
UNION ALL SELECT 'login_attempts', COUNT(*)::int FROM public.login_attempts
UNION ALL SELECT 'audit_logs', COUNT(*)::int FROM public.audit_logs
UNION ALL SELECT 'outbox_events', COUNT(*)::int FROM public.outbox_events
UNION ALL SELECT 'system_configs', COUNT(*)::int FROM public.system_configs
UNION ALL SELECT 'reputation_transactions', COUNT(*)::int FROM public.reputation_transactions
UNION ALL SELECT 'user_reputation_summaries', COUNT(*)::int FROM public.user_reputation_summaries
UNION ALL SELECT 'user_ratings', COUNT(*)::int FROM public.user_ratings
UNION ALL SELECT 'reputation_penalties', COUNT(*)::int FROM public.reputation_penalties
UNION ALL SELECT 'reputation_adjustments', COUNT(*)::int FROM public.reputation_adjustments
UNION ALL SELECT 'reputation_disputes', COUNT(*)::int FROM public.reputation_disputes
ORDER BY table_name;
