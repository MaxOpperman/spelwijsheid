-- Before this version, withdrawal of consent kept most of the analytics data.
-- Delete that data. The daily retention task deletes the expired data.
UPDATE "users" SET
	"visit_count" = 0,
	"last_active_at" = NULL,
	"referrer" = NULL,
	"ip" = NULL,
	"isp" = NULL,
	"asn" = NULL,
	"continent" = NULL,
	"continent_code" = NULL,
	"eu_member" = NULL,
	"country" = NULL,
	"region" = NULL,
	"region_code" = NULL,
	"registered_country" = NULL,
	"browser" = NULL,
	"browser_version" = NULL,
	"browser_full_version" = NULL,
	"os" = NULL,
	"os_version" = NULL,
	"os_platform_version" = NULL,
	"device_type" = NULL,
	"device_vendor" = NULL,
	"device_model" = NULL,
	"cpu_arch" = NULL,
	"cpu_cores" = NULL,
	"device_memory" = NULL,
	"dpr" = NULL,
	"color_depth" = NULL,
	"color_scheme" = NULL,
	"language_header" = NULL,
	"screen_w" = NULL,
	"screen_h" = NULL,
	"viewport_w" = NULL,
	"viewport_h" = NULL,
	"pointer_coarse" = NULL,
	"hover_none" = NULL,
	"connection_type" = NULL,
	"connection_effective_type" = NULL,
	"connection_downlink" = NULL,
	"identity_id" = NULL,
	"fingerprint_hash" = NULL,
	"match_confidence" = NULL
WHERE "consent_analytics" = false;--> statement-breakpoint
-- An older version could calculate the hash with an empty or public salt, and the
-- database does not show this. The app calculates the hash again at the next visit.
UPDATE "users" SET "fingerprint_hash" = NULL WHERE "fingerprint_hash" IS NOT NULL;--> statement-breakpoint
DELETE FROM "identities" WHERE NOT EXISTS (
	SELECT 1 FROM "users" WHERE "users"."identity_id" = "identities"."id"
);
