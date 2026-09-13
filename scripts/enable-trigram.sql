-- enable-trigram.sql — Optional P2 search acceleration
-- GATED: requires superuser or rds_superuser to CREATE EXTENSION.
-- On cPanel shared hosting this will likely fail with "permission denied".
-- If so, ask host (ITExpertsKenya) to run: CREATE EXTENSION IF NOT EXISTS pg_trgm;
-- Then re-run this file. All indexes are CONCURRENTLY so they don't lock writes.
-- Rollback: DROP INDEX CONCURRENTLY IF EXISTS <index_name>;

-- 1. Extension (host may need to run this)
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 2. Users: firstName/lastName/email/companyName trigram
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_firstname_trgm ON "users" USING gin (firstName gin_trgm_ops);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_lastname_trgm ON "users" USING gin (lastName gin_trgm_ops);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_email_trgm ON "users" USING gin (email gin_trgm_ops);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_companyname_trgm ON "users" USING gin (companyName gin_trgm_ops);

-- 3. Properties: title/description/address
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_properties_title_trgm ON "properties" USING gin (title gin_trgm_ops);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_properties_description_trgm ON "properties" USING gin (description gin_trgm_ops);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_properties_address_trgm ON "properties" USING gin (address gin_trgm_ops);

-- 4. Agents: fullName
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_apl_agents_fullname_trgm ON "apl_agents" USING gin (fullName gin_trgm_ops);

-- 5. Services: title/description
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_service_listings_title_trgm ON "service_listings" USING gin (title gin_trgm_ops);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_service_listings_desc_trgm ON "service_listings" USING gin (description gin_trgm_ops);

-- 6. Messages: name/email/subject
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_contact_messages_name_trgm ON "contact_messages" USING gin (name gin_trgm_ops);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_contact_messages_email_trgm ON "contact_messages" USING gin (email gin_trgm_ops);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_contact_messages_subject_trgm ON "contact_messages" USING gin (subject gin_trgm_ops);
