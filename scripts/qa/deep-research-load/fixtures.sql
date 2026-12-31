-- Throwaway stress users only. p = prefix, plan slug, count, bought credit in micro-USD.
CREATE OR REPLACE FUNCTION st_users(p text, slug text, n int, credit bigint) RETURNS void LANGUAGE sql AS $$
  INSERT INTO users (id,email,username,password_hash,status,email_verified_at,created_at,updated_at,active_plan_id)
    SELECT p||'-'||i, p||i||'@stress.example.com', p||i, 'x', 'ACTIVE', now()-interval '9 days', now()-interval '10 days', now(), (SELECT id FROM plans WHERE plans.slug=st_users.slug)
    FROM generate_series(0,n-1) i;
  INSERT INTO user_plan_assignments (id,user_id,plan_id,status,updated_at)
    SELECT 'a-'||p||'-'||i, p||'-'||i, (SELECT id FROM plans WHERE plans.slug=st_users.slug), 'ACTIVE', now() FROM generate_series(0,n-1) i;
  INSERT INTO user_credit_wallets (id,user_id,purchased_micro_usd,period_key,grant_resets_at,updated_at)
    SELECT 'w-'||p||'-'||i, p||'-'||i, credit, to_char(now() at time zone 'utc','YYYY-MM'), date_trunc('month', now() at time zone 'utc')+interval '1 month', now() FROM generate_series(0,n-1) i;
$$;
INSERT INTO system_settings (id,key,value,updated_at) VALUES ('st-payg','payg.credit.enabled','true',now()) ON CONFLICT (key) DO UPDATE SET value='true';
