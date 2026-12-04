BEGIN;

-- 005-cart-settings-audit-role.sql — least-privilege application role for the
-- append-only settings audit log.
-- Apply after 004-cart-processed-events.sql.
--
-- 002 created cart.settings_audit and promised that the application role gets
-- INSERT + SELECT only. This migration lets Postgres enforce that promise
-- instead of relying on repository discipline.
--
-- Revoking UPDATE/DELETE from the table owner would accomplish nothing: owners
-- bypass privilege checks. The application therefore runs through cart_app,
-- which owns no cart object. The role is NOLOGIN and is assumed with
-- SET LOCAL ROLE by the existing login role, so no new password is introduced.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cart_app') THEN
    CREATE ROLE cart_app NOLOGIN;
  END IF;
END $$;

-- The application needs the schema and its operational tables; only the audit
-- table is narrowed below.
GRANT USAGE ON SCHEMA cart TO cart_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON cart.carts TO cart_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON cart.cart_items TO cart_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON cart.wishlists TO cart_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON cart.wishlist_items TO cart_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON cart.settings TO cart_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON cart.outbox TO cart_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON cart.processed_events TO cart_app;

-- Append-only: a correction is a new row, not a rewrite of history. Revoke
-- first so a re-run cannot leave a previously granted UPDATE/DELETE in place.
REVOKE ALL ON cart.settings_audit FROM PUBLIC;
REVOKE ALL ON cart.settings_audit FROM cart_app;
GRANT SELECT, INSERT ON cart.settings_audit TO cart_app;

-- SET ROLE needs membership unless the login role is a superuser. Granting
-- cart_app to the migration/login role lets the same login run the restricted
-- e2e suite; it does not give cart_app any of the login role's privileges.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_auth_members m
      JOIN pg_roles member ON member.oid = m.member
      JOIN pg_roles granted ON granted.oid = m.roleid
     WHERE granted.rolname = 'cart_app'
       AND member.rolname = current_user
  ) THEN
    EXECUTE format('GRANT cart_app TO %I', current_user);
  END IF;
END $$;

COMMIT;
