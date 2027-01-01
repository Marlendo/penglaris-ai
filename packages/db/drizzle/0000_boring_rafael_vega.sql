CREATE TABLE `api_keys` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`hashed_key` text NOT NULL,
	`prefix` text NOT NULL,
	`last_used_at` integer,
	`expires_at` integer,
	`revoked_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `api_keys_hashed_key_unique` ON `api_keys` (`hashed_key`);--> statement-breakpoint
CREATE INDEX `api_keys_organization_id_idx` ON `api_keys` (`organization_id`);--> statement-breakpoint
CREATE INDEX `api_keys_user_id_idx` ON `api_keys` (`user_id`);--> statement-breakpoint
CREATE INDEX `api_keys_hashed_key_idx` ON `api_keys` (`hashed_key`);--> statement-breakpoint
CREATE TABLE `app_role_permissions` (
	`role_id` text NOT NULL,
	`permission_id` text NOT NULL,
	PRIMARY KEY(`role_id`, `permission_id`),
	FOREIGN KEY (`role_id`) REFERENCES `app_roles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`permission_id`) REFERENCES `permissions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `app_role_permissions_permission_id_idx` ON `app_role_permissions` (`permission_id`);--> statement-breakpoint
CREATE TABLE `app_roles` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`is_system` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `app_roles_organization_id_key_key` ON `app_roles` (`organization_id`,`key`);--> statement-breakpoint
CREATE INDEX `app_roles_organization_id_idx` ON `app_roles` (`organization_id`);--> statement-breakpoint
CREATE TABLE `auth_provider_configs` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`version` text DEFAULT 'v1' NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`client_id` text,
	`client_secret` text,
	`auth_url` text,
	`token_url` text,
	`user_info_url` text,
	`scopes` text DEFAULT 'openid profile email',
	`display_name` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "auth_provider_configs_provider_check" CHECK("auth_provider_configs"."provider" in ('LOCAL', 'GITHUB', 'GOOGLE', 'FARCASTER', 'WALLET', 'GENERIC', 'FACEBOOK', 'X', 'LINKEDIN', 'APPLE'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `auth_provider_configs_provider_version_key` ON `auth_provider_configs` (`provider`,`version`);--> statement-breakpoint
CREATE TABLE `organizations` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`api_key` text,
	`payment_id` text,
	`payment_provider` text,
	`streak_since` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`setup_completed_at` integer,
	`allow_trial` integer DEFAULT false NOT NULL,
	`is_trailing` integer DEFAULT false NOT NULL,
	`shortlink` text DEFAULT 'ASK' NOT NULL,
	`local_storage_quota_bytes` integer DEFAULT 5368709120 NOT NULL,
	`active_content_pack_identifier` text,
	`ai_budget_monthly_cap` real,
	`ai_budget_daily_cap` real,
	`ai_budget_alert_threshold_pct` real,
	`rag_enabled` integer,
	CONSTRAINT "organizations_shortlink_check" CHECK("organizations"."shortlink" in ('ASK', 'YES', 'NO'))
);
--> statement-breakpoint
CREATE INDEX `organizations_api_key_idx` ON `organizations` (`api_key`);--> statement-breakpoint
CREATE INDEX `organizations_streak_since_idx` ON `organizations` (`streak_since`);--> statement-breakpoint
CREATE INDEX `organizations_payment_id_idx` ON `organizations` (`payment_id`);--> statement-breakpoint
CREATE TABLE `permissions` (
	`id` text PRIMARY KEY NOT NULL,
	`resource` text NOT NULL,
	`action` text NOT NULL,
	`description` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `permissions_resource_action_key` ON `permissions` (`resource`,`action`);--> statement-breakpoint
CREATE INDEX `permissions_resource_idx` ON `permissions` (`resource`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`previous_token_hash` text,
	`user_agent` text,
	`ip` text,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`revoked_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_hash_unique` ON `sessions` (`token_hash`);--> statement-breakpoint
CREATE INDEX `sessions_user_id_idx` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE INDEX `sessions_expires_at_idx` ON `sessions` (`expires_at`);--> statement-breakpoint
CREATE INDEX `sessions_previous_token_hash_idx` ON `sessions` (`previous_token_hash`);--> statement-breakpoint
CREATE TABLE `used_codes` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`org_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `used_codes_code_idx` ON `used_codes` (`code`);--> statement-breakpoint
CREATE TABLE `user_organizations` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`disabled` integer DEFAULT false NOT NULL,
	`role_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`role_id`) REFERENCES `app_roles`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_organizations_user_id_organization_id_key` ON `user_organizations` (`user_id`,`organization_id`);--> statement-breakpoint
CREATE INDEX `user_organizations_disabled_idx` ON `user_organizations` (`disabled`);--> statement-breakpoint
CREATE INDEX `user_organizations_role_id_idx` ON `user_organizations` (`role_id`);--> statement-breakpoint
CREATE TABLE `user_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text,
	`last_name` text,
	`bio` text,
	`avatar_url` text,
	`picture_id` text,
	`timezone` text,
	`preferred_language` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`picture_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_profiles_user_id_unique` ON `user_profiles` (`user_id`);--> statement-breakpoint
CREATE INDEX `user_profiles_picture_id_idx` ON `user_profiles` (`picture_id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`password` text,
	`provider_name` text NOT NULL,
	`is_super_admin` integer DEFAULT false NOT NULL,
	`provider_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`invite_id` text,
	`activated` integer DEFAULT true NOT NULL,
	`ip` text,
	`agent` text,
	`tos_accepted_at` integer,
	`tos_version` text,
	CONSTRAINT "users_provider_name_check" CHECK("users"."provider_name" in ('LOCAL', 'GITHUB', 'GOOGLE', 'FARCASTER', 'WALLET', 'GENERIC', 'FACEBOOK', 'X', 'LINKEDIN', 'APPLE'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_provider_name_key` ON `users` (`email`,`provider_name`);--> statement-breakpoint
CREATE INDEX `users_last_read_notifications_idx` ON `users` (`created_at`);--> statement-breakpoint
CREATE INDEX `users_invite_id_idx` ON `users` (`invite_id`);--> statement-breakpoint
CREATE INDEX `users_last_online_idx` ON `users` (`created_at`);--> statement-breakpoint
CREATE TABLE `credits` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`credits` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`type` text DEFAULT 'ai_images' NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `credits_organization_id_idx` ON `credits` (`organization_id`);--> statement-breakpoint
CREATE INDEX `credits_created_at_idx` ON `credits` (`created_at`);--> statement-breakpoint
CREATE TABLE `StripeEvent` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`provider` text DEFAULT 'stripe' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `subscriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`subscription_tier` text NOT NULL,
	`identifier` text,
	`cancel_at` integer,
	`period` text DEFAULT 'MONTHLY' NOT NULL,
	`total_channels` integer NOT NULL,
	`is_lifetime` integer DEFAULT false NOT NULL,
	`grace_period_end` integer,
	`extra_storage_gb` integer DEFAULT 0 NOT NULL,
	`extra_video_exports` integer DEFAULT 0 NOT NULL,
	`extra_channels` integer DEFAULT 0 NOT NULL,
	`extra_team_members` integer DEFAULT 0 NOT NULL,
	`extra_posts` integer DEFAULT 0 NOT NULL,
	`extra_brand_kits` integer DEFAULT 0 NOT NULL,
	`extra_webhooks` integer DEFAULT 0 NOT NULL,
	`extra_competitors` integer DEFAULT 0 NOT NULL,
	`limit_overrides` text,
	`pending_tier` text,
	`provider` text DEFAULT 'stripe' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "subscriptions_subscription_tier_check" CHECK("subscriptions"."subscription_tier" in ('STARTER', 'PRO', 'TEAM', 'AGENCY')),
	CONSTRAINT "subscriptions_pending_tier_check" CHECK("subscriptions"."pending_tier" is null or "subscriptions"."pending_tier" in ('STARTER', 'PRO', 'TEAM', 'AGENCY'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `subscriptions_organization_id_unique` ON `subscriptions` (`organization_id`);--> statement-breakpoint
CREATE INDEX `subscriptions_organization_id_idx` ON `subscriptions` (`organization_id`);--> statement-breakpoint
CREATE INDEX `subscriptions_deleted_at_idx` ON `subscriptions` (`deleted_at`);--> statement-breakpoint
CREATE TABLE `auto_posts` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`title` text NOT NULL,
	`content` text,
	`on_slot` integer DEFAULT false NOT NULL,
	`sync_last` integer DEFAULT false NOT NULL,
	`url` text NOT NULL,
	`last_url` text NOT NULL,
	`active` integer DEFAULT false NOT NULL,
	`add_picture` integer DEFAULT false NOT NULL,
	`generate_content` integer DEFAULT false NOT NULL,
	`integrations` text NOT NULL,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `auto_posts_deleted_at_idx` ON `auto_posts` (`deleted_at`);--> statement-breakpoint
CREATE INDEX `auto_posts_organization_id_idx` ON `auto_posts` (`organization_id`);--> statement-breakpoint
CREATE TABLE `campaign_items` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`created_by_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "campaign_items_entity_type_check" CHECK("campaign_items"."entity_type" in ('POST', 'INTEGRATION', 'ORG_VPN_CONFIG', 'AI_ORG_PROVIDER_CONFIG', 'AI_BRAND_PROFILE', 'STORAGE_PROVIDER_CONFIG', 'FILE', 'SETS', 'SIGNATURES'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_items_campaign_entity_key` ON `campaign_items` (`campaign_id`,`entity_type`,`entity_id`);--> statement-breakpoint
CREATE INDEX `campaign_items_org_entity_idx` ON `campaign_items` (`organization_id`,`entity_type`,`entity_id`);--> statement-breakpoint
CREATE INDEX `campaign_items_campaign_entity_type_idx` ON `campaign_items` (`campaign_id`,`entity_type`);--> statement-breakpoint
CREATE TABLE `campaign_note_reactions` (
	`id` text PRIMARY KEY NOT NULL,
	`note_id` text NOT NULL,
	`user_id` text NOT NULL,
	`emoji` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`note_id`) REFERENCES `campaign_notes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_note_reactions_note_user_emoji_key` ON `campaign_note_reactions` (`note_id`,`user_id`,`emoji`);--> statement-breakpoint
CREATE INDEX `campaign_note_reactions_note_id_idx` ON `campaign_note_reactions` (`note_id`);--> statement-breakpoint
CREATE TABLE `campaign_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`created_by_id` text NOT NULL,
	`parent_id` text,
	`content` text NOT NULL,
	`mentions` text,
	`pinned` integer DEFAULT false NOT NULL,
	`resolved_at` integer,
	`resolved_by_id` text,
	`edited_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`parent_id`) REFERENCES `campaign_notes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `campaign_notes_campaign_deleted_at_idx` ON `campaign_notes` (`campaign_id`,`deleted_at`);--> statement-breakpoint
CREATE INDEX `campaign_notes_organization_id_idx` ON `campaign_notes` (`organization_id`);--> statement-breakpoint
CREATE INDEX `campaign_notes_parent_id_idx` ON `campaign_notes` (`parent_id`);--> statement-breakpoint
CREATE INDEX `campaign_notes_created_by_id_idx` ON `campaign_notes` (`created_by_id`);--> statement-breakpoint
CREATE INDEX `campaign_notes_resolved_by_id_idx` ON `campaign_notes` (`resolved_by_id`);--> statement-breakpoint
CREATE TABLE `campaigns` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`name` text NOT NULL,
	`color` text,
	`description` text,
	`start_date` integer,
	`end_date` integer,
	`archived` integer DEFAULT false NOT NULL,
	`created_by_id` text,
	`client` text,
	`project` text,
	`tags` text,
	`goals` text,
	`share_token` text,
	`share_enabled` integer DEFAULT false NOT NULL,
	`utm_enabled` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaigns_share_token_unique` ON `campaigns` (`share_token`);--> statement-breakpoint
CREATE INDEX `campaigns_organization_id_idx` ON `campaigns` (`organization_id`);--> statement-breakpoint
CREATE INDEX `campaigns_deleted_at_idx` ON `campaigns` (`deleted_at`);--> statement-breakpoint
CREATE INDEX `campaigns_created_by_id_idx` ON `campaigns` (`created_by_id`);--> statement-breakpoint
CREATE TABLE `errors` (
	`id` text PRIMARY KEY NOT NULL,
	`message` text NOT NULL,
	`platform` text NOT NULL,
	`organization_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`post_id` text NOT NULL,
	`body` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `errors_organization_id_idx` ON `errors` (`organization_id`);--> statement-breakpoint
CREATE INDEX `errors_created_at_idx` ON `errors` (`created_at`);--> statement-breakpoint
CREATE INDEX `errors_post_id_idx` ON `errors` (`post_id`);--> statement-breakpoint
CREATE TABLE `mentions` (
	`name` text NOT NULL,
	`username` text NOT NULL,
	`platform` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`image` text NOT NULL,
	PRIMARY KEY(`name`, `username`, `platform`, `image`)
);
--> statement-breakpoint
CREATE INDEX `mentions_created_at_idx` ON `mentions` (`created_at`);--> statement-breakpoint
CREATE TABLE `plugs` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`plug_function` text NOT NULL,
	`data` text NOT NULL,
	`integration_id` text NOT NULL,
	`activated` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`integration_id`) REFERENCES `integrations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `plugs_plug_function_integration_id_key` ON `plugs` (`plug_function`,`integration_id`);--> statement-breakpoint
CREATE INDEX `plugs_organization_id_idx` ON `plugs` (`organization_id`);--> statement-breakpoint
CREATE TABLE `posts` (
	`id` text PRIMARY KEY NOT NULL,
	`state` text DEFAULT 'QUEUE' NOT NULL,
	`publish_date` integer NOT NULL,
	`organization_id` text NOT NULL,
	`integration_id` text NOT NULL,
	`content` text NOT NULL,
	`delay` integer DEFAULT 0 NOT NULL,
	`group` text NOT NULL,
	`title` text,
	`description` text,
	`parent_post_id` text,
	`release_id` text,
	`release_url` text,
	`settings` text,
	`image` text,
	`creation_method` text DEFAULT 'UNKNOWN' NOT NULL,
	`interval_in_days` integer,
	`error` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`last_views` real,
	`last_likes` real,
	`last_comments` real,
	`comment_count` integer DEFAULT 0 NOT NULL,
	`campaign_id` text,
	`approval_status` text,
	`approved_by_id` text,
	`approved_at` integer,
	`created_by_id` text,
	`brand_id` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`integration_id`) REFERENCES `integrations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`parent_post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`brand_id`) REFERENCES `ai_brand_profiles`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "posts_state_check" CHECK("posts"."state" in ('QUEUE', 'PUBLISHED', 'ERROR', 'DRAFT', 'PUBLISHING')),
	CONSTRAINT "posts_creation_method_check" CHECK("posts"."creation_method" in ('UNKNOWN', 'WEB', 'MCP', 'API', 'AUTOPOST', 'CLI'))
);
--> statement-breakpoint
CREATE INDEX `posts_group_idx` ON `posts` (`group`);--> statement-breakpoint
CREATE INDEX `posts_deleted_at_idx` ON `posts` (`deleted_at`);--> statement-breakpoint
CREATE INDEX `posts_publish_date_idx` ON `posts` (`publish_date`);--> statement-breakpoint
CREATE INDEX `posts_state_idx` ON `posts` (`state`);--> statement-breakpoint
CREATE INDEX `posts_organization_id_idx` ON `posts` (`organization_id`);--> statement-breakpoint
CREATE INDEX `posts_parent_post_id_idx` ON `posts` (`parent_post_id`);--> statement-breakpoint
CREATE INDEX `posts_campaign_id_idx` ON `posts` (`campaign_id`);--> statement-breakpoint
CREATE INDEX `posts_interval_in_days_idx` ON `posts` (`interval_in_days`);--> statement-breakpoint
CREATE INDEX `posts_creation_method_idx` ON `posts` (`creation_method`);--> statement-breakpoint
CREATE INDEX `posts_created_at_idx` ON `posts` (`created_at`);--> statement-breakpoint
CREATE INDEX `posts_updated_at_idx` ON `posts` (`updated_at`);--> statement-breakpoint
CREATE INDEX `posts_release_url_idx` ON `posts` (`release_url`);--> statement-breakpoint
CREATE INDEX `posts_integration_id_idx` ON `posts` (`integration_id`);--> statement-breakpoint
CREATE INDEX `posts_comment_count_idx` ON `posts` (`comment_count`);--> statement-breakpoint
CREATE INDEX `posts_org_state_publish_date_idx` ON `posts` (`organization_id`,`state`,`publish_date`);--> statement-breakpoint
CREATE INDEX `posts_release_id_idx` ON `posts` (`release_id`);--> statement-breakpoint
CREATE INDEX `posts_approved_by_id_idx` ON `posts` (`approved_by_id`);--> statement-breakpoint
CREATE INDEX `posts_created_by_id_idx` ON `posts` (`created_by_id`);--> statement-breakpoint
CREATE INDEX `posts_brand_id_idx` ON `posts` (`brand_id`);--> statement-breakpoint
CREATE TABLE `sets` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`name` text NOT NULL,
	`content` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sets_organization_id_idx` ON `sets` (`organization_id`);--> statement-breakpoint
CREATE TABLE `tags` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`org_id` text NOT NULL,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `tags_org_id_idx` ON `tags` (`org_id`);--> statement-breakpoint
CREATE INDEX `tags_deleted_at_idx` ON `tags` (`deleted_at`);--> statement-breakpoint
CREATE TABLE `tags_posts` (
	`post_id` text NOT NULL,
	`tag_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`post_id`, `tag_id`),
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `watched_account_metrics` (
	`id` text PRIMARY KEY NOT NULL,
	`watched_account_id` text NOT NULL,
	`metric` text NOT NULL,
	`value` real NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`watched_account_id`) REFERENCES `watched_accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `watched_account_metrics_account_metric_captured_idx` ON `watched_account_metrics` (`watched_account_id`,`metric`,`created_at`);--> statement-breakpoint
CREATE TABLE `watched_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`provider` text NOT NULL,
	`handle` text NOT NULL,
	`display_name` text,
	`enabled` integer DEFAULT true NOT NULL,
	`last_error` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `watched_accounts_org_provider_handle_key` ON `watched_accounts` (`organization_id`,`provider`,`handle`);--> statement-breakpoint
CREATE INDEX `watched_accounts_organization_id_idx` ON `watched_accounts` (`organization_id`);--> statement-breakpoint
CREATE INDEX `watched_accounts_deleted_at_idx` ON `watched_accounts` (`deleted_at`);--> statement-breakpoint
CREATE TABLE `comms_provider_configs` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`identifier` text NOT NULL,
	`version` text DEFAULT 'v1' NOT NULL,
	`credentials` text,
	`extra_config` text,
	`webhook_token` text NOT NULL,
	`sync_cursor` text,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `comms_provider_configs_webhook_token_unique` ON `comms_provider_configs` (`webhook_token`);--> statement-breakpoint
CREATE UNIQUE INDEX `comms_provider_configs_org_identifier_version_key` ON `comms_provider_configs` (`organization_id`,`identifier`,`version`);--> statement-breakpoint
CREATE INDEX `comms_provider_configs_organization_id_idx` ON `comms_provider_configs` (`organization_id`);--> statement-breakpoint
CREATE TABLE `comms_user_links` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`config_id` text NOT NULL,
	`user_id` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`connect_code` text,
	`connect_code_expires_at` integer,
	`external_user_id` text,
	`external_display_name` text,
	`external_channel_id` text,
	`agent_chat_enabled` integer DEFAULT true NOT NULL,
	`categories` text NOT NULL,
	`linked_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`config_id`) REFERENCES `comms_provider_configs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `comms_user_links_connect_code_unique` ON `comms_user_links` (`connect_code`);--> statement-breakpoint
CREATE UNIQUE INDEX `comms_user_links_config_id_user_id_key` ON `comms_user_links` (`config_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `comms_user_links_config_external_user_idx` ON `comms_user_links` (`config_id`,`external_user_id`);--> statement-breakpoint
CREATE INDEX `comms_user_links_organization_id_user_id_idx` ON `comms_user_links` (`organization_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `content_pack_configs` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`identifier` text NOT NULL,
	`version` text DEFAULT 'v1' NOT NULL,
	`credentials` text,
	`extra_config` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `content_pack_configs_org_identifier_version_key` ON `content_pack_configs` (`organization_id`,`identifier`,`version`);--> statement-breakpoint
CREATE INDEX `content_pack_configs_organization_id_idx` ON `content_pack_configs` (`organization_id`);--> statement-breakpoint
CREATE TABLE `featured_providers` (
	`id` text PRIMARY KEY NOT NULL,
	`domain` text NOT NULL,
	`provider_id` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `featured_providers_domain_provider_id_key` ON `featured_providers` (`domain`,`provider_id`);--> statement-breakpoint
CREATE INDEX `featured_providers_domain_sort_order_idx` ON `featured_providers` (`domain`,`sort_order`);--> statement-breakpoint
CREATE TABLE `federation_grants` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`authorization_code` text,
	`code_challenge` text,
	`code_challenge_method` text,
	`nonce` text,
	`scope` text,
	`redirect_uri` text NOT NULL,
	`access_token` text,
	`code_expires_at` integer,
	`token_expires_at` integer,
	`revoked_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `federation_grants_user_id_organization_id_key` ON `federation_grants` (`user_id`,`organization_id`);--> statement-breakpoint
CREATE INDEX `federation_grants_authorization_code_idx` ON `federation_grants` (`authorization_code`);--> statement-breakpoint
CREATE INDEX `federation_grants_access_token_idx` ON `federation_grants` (`access_token`);--> statement-breakpoint
CREATE INDEX `federation_grants_user_id_idx` ON `federation_grants` (`user_id`);--> statement-breakpoint
CREATE INDEX `federation_grants_organization_id_idx` ON `federation_grants` (`organization_id`);--> statement-breakpoint
CREATE INDEX `federation_grants_revoked_at_idx` ON `federation_grants` (`revoked_at`);--> statement-breakpoint
CREATE TABLE `instance_identity` (
	`id` text PRIMARY KEY NOT NULL,
	`kid` text NOT NULL,
	`public_jwk` text NOT NULL,
	`private_key_enc` text NOT NULL,
	`created_at` integer NOT NULL,
	`rotated_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `instance_identity_kid_unique` ON `instance_identity` (`kid`);--> statement-breakpoint
CREATE TABLE `integrations` (
	`id` text PRIMARY KEY NOT NULL,
	`internal_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`name` text NOT NULL,
	`picture` text,
	`provider_identifier` text NOT NULL,
	`type` text NOT NULL,
	`token` text NOT NULL,
	`disabled` integer DEFAULT false NOT NULL,
	`token_expiration` integer,
	`refresh_token` text,
	`profile` text,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`in_between_steps` integer DEFAULT false NOT NULL,
	`refresh_needed` integer DEFAULT false NOT NULL,
	`posting_times` text DEFAULT '[{"time":120}, {"time":400}, {"time":700}]' NOT NULL,
	`custom_instance_details` text,
	`root_internal_id` text,
	`additional_settings` text DEFAULT '[]',
	`provider_config_id` text,
	`provider_version` text DEFAULT 'v1' NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`provider_config_id`) REFERENCES `org_provider_configurations`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `integrations_organization_id_internal_id_key` ON `integrations` (`organization_id`,`internal_id`);--> statement-breakpoint
CREATE INDEX `integrations_root_internal_id_idx` ON `integrations` (`root_internal_id`);--> statement-breakpoint
CREATE INDEX `integrations_organization_id_idx` ON `integrations` (`organization_id`);--> statement-breakpoint
CREATE INDEX `integrations_provider_identifier_idx` ON `integrations` (`provider_identifier`);--> statement-breakpoint
CREATE INDEX `integrations_updated_at_idx` ON `integrations` (`updated_at`);--> statement-breakpoint
CREATE INDEX `integrations_created_at_idx` ON `integrations` (`created_at`);--> statement-breakpoint
CREATE INDEX `integrations_deleted_at_idx` ON `integrations` (`deleted_at`);--> statement-breakpoint
CREATE INDEX `integrations_in_between_steps_idx` ON `integrations` (`in_between_steps`);--> statement-breakpoint
CREATE INDEX `integrations_refresh_needed_idx` ON `integrations` (`refresh_needed`);--> statement-breakpoint
CREATE INDEX `integrations_disabled_idx` ON `integrations` (`disabled`);--> statement-breakpoint
CREATE INDEX `integrations_provider_config_id_idx` ON `integrations` (`provider_config_id`);--> statement-breakpoint
CREATE INDEX `integrations_org_provider_disabled_idx` ON `integrations` (`organization_id`,`provider_identifier`,`disabled`);--> statement-breakpoint
CREATE TABLE `oauth_apps` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`picture_id` text,
	`redirect_url` text NOT NULL,
	`client_id` text NOT NULL,
	`client_secret` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`picture_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `oauth_apps_client_id_unique` ON `oauth_apps` (`client_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `oauth_apps_organization_id_deleted_at_key` ON `oauth_apps` (`organization_id`,`deleted_at`);--> statement-breakpoint
CREATE INDEX `oauth_apps_client_id_idx` ON `oauth_apps` (`client_id`);--> statement-breakpoint
CREATE INDEX `oauth_apps_organization_id_idx` ON `oauth_apps` (`organization_id`);--> statement-breakpoint
CREATE INDEX `oauth_apps_deleted_at_idx` ON `oauth_apps` (`deleted_at`);--> statement-breakpoint
CREATE TABLE `oauth_authorizations` (
	`id` text PRIMARY KEY NOT NULL,
	`oauth_app_id` text NOT NULL,
	`user_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`access_token` text,
	`authorization_code` text,
	`code_expires_at` integer,
	`redirect_uri` text,
	`code_challenge` text,
	`code_challenge_method` text,
	`scope` text,
	`token_expires_at` integer,
	`refresh_token` text,
	`refresh_token_expires_at` integer,
	`revoked_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`oauth_app_id`) REFERENCES `oauth_apps`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `oauth_authorizations_app_user_org_key` ON `oauth_authorizations` (`oauth_app_id`,`user_id`,`organization_id`);--> statement-breakpoint
CREATE INDEX `oauth_authorizations_access_token_idx` ON `oauth_authorizations` (`access_token`);--> statement-breakpoint
CREATE INDEX `oauth_authorizations_authorization_code_idx` ON `oauth_authorizations` (`authorization_code`);--> statement-breakpoint
CREATE INDEX `oauth_authorizations_oauth_app_id_idx` ON `oauth_authorizations` (`oauth_app_id`);--> statement-breakpoint
CREATE INDEX `oauth_authorizations_user_id_idx` ON `oauth_authorizations` (`user_id`);--> statement-breakpoint
CREATE INDEX `oauth_authorizations_organization_id_idx` ON `oauth_authorizations` (`organization_id`);--> statement-breakpoint
CREATE INDEX `oauth_authorizations_revoked_at_idx` ON `oauth_authorizations` (`revoked_at`);--> statement-breakpoint
CREATE TABLE `org_default_models` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`domain` text NOT NULL,
	`category` text NOT NULL,
	`provider_id` text NOT NULL,
	`version` text DEFAULT 'v1' NOT NULL,
	`model` text,
	`settings` text,
	`updated_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `org_default_models_org_domain_category_key` ON `org_default_models` (`organization_id`,`domain`,`category`);--> statement-breakpoint
CREATE INDEX `org_default_models_org_domain_idx` ON `org_default_models` (`organization_id`,`domain`);--> statement-breakpoint
CREATE TABLE `org_provider_configurations` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`identifier` text NOT NULL,
	`name` text NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`client_id` text,
	`client_secret` text,
	`additional_config` text,
	`redirect_uri` text,
	`scopes` text,
	`setup_notes` text,
	`vpn_selection` text,
	`version` text DEFAULT 'v1' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `org_provider_configurations_org_identifier_name_version_key` ON `org_provider_configurations` (`organization_id`,`identifier`,`name`,`version`);--> statement-breakpoint
CREATE INDEX `org_provider_configurations_organization_id_idx` ON `org_provider_configurations` (`organization_id`);--> statement-breakpoint
CREATE INDEX `org_provider_configurations_org_identifier_idx` ON `org_provider_configurations` (`organization_id`,`identifier`);--> statement-breakpoint
CREATE TABLE `org_short_link_configs` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`identifier` text NOT NULL,
	`version` text DEFAULT 'v1' NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`is_active` integer DEFAULT false NOT NULL,
	`credentials` text,
	`custom_domain` text,
	`name` text,
	`account_fingerprint` text,
	`extra_config` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `org_short_link_configs_org_id_ver_fp_key` ON `org_short_link_configs` (`organization_id`,`identifier`,`version`,`account_fingerprint`);--> statement-breakpoint
CREATE INDEX `org_short_link_configs_organization_id_idx` ON `org_short_link_configs` (`organization_id`);--> statement-breakpoint
CREATE INDEX `org_short_link_configs_org_is_active_idx` ON `org_short_link_configs` (`organization_id`,`is_active`);--> statement-breakpoint
CREATE TABLE `org_vpn_configs` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`identifier` text NOT NULL,
	`version` text DEFAULT 'v1' NOT NULL,
	`name` text,
	`credentials` text,
	`regions` text,
	`enabled` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `org_vpn_configs_org_identifier_version_key` ON `org_vpn_configs` (`organization_id`,`identifier`,`version`);--> statement-breakpoint
CREATE INDEX `org_vpn_configs_organization_id_idx` ON `org_vpn_configs` (`organization_id`);--> statement-breakpoint
CREATE TABLE `short_link_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`short_link_id` text NOT NULL,
	`clicks` real NOT NULL,
	`date` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`short_link_id`) REFERENCES `short_links`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `short_link_snapshots_short_link_id_date_key` ON `short_link_snapshots` (`short_link_id`,`date`);--> statement-breakpoint
CREATE INDEX `short_link_snapshots_organization_id_date_idx` ON `short_link_snapshots` (`organization_id`,`date`);--> statement-breakpoint
CREATE TABLE `short_links` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`provider` text NOT NULL,
	`provider_version` text DEFAULT 'v1' NOT NULL,
	`short_url` text NOT NULL,
	`original_url` text NOT NULL,
	`provider_link_id` text,
	`post_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `short_links_organization_id_short_url_key` ON `short_links` (`organization_id`,`short_url`);--> statement-breakpoint
CREATE INDEX `short_links_organization_id_provider_idx` ON `short_links` (`organization_id`,`provider`);--> statement-breakpoint
CREATE INDEX `short_links_organization_id_created_at_idx` ON `short_links` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `short_links_post_id_idx` ON `short_links` (`post_id`);--> statement-breakpoint
CREATE TABLE `ai_brand_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`instructions` text,
	`language` text,
	`platform_instructions` text DEFAULT '{}',
	`language_profiles` text DEFAULT '{}',
	`enabled` integer DEFAULT true NOT NULL,
	`name` text,
	`is_default` integer DEFAULT false NOT NULL,
	`slug` text,
	`logo_file_ids` text DEFAULT '[]',
	`palette` text DEFAULT '[]',
	`font_families` text DEFAULT '[]',
	`custom_fonts` text DEFAULT '[]',
	`preferred_formats` text DEFAULT '[]',
	`intro_file_id` text,
	`outro_file_id` text,
	`enforcement` text DEFAULT '{}',
	`assets` text DEFAULT '[]',
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ai_brand_profiles_organization_id_idx` ON `ai_brand_profiles` (`organization_id`);--> statement-breakpoint
CREATE TABLE `ai_content_indexes` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`source_type` text NOT NULL,
	`source_id` text NOT NULL,
	`chunk_index` integer DEFAULT 0 NOT NULL,
	`content_hash` text NOT NULL,
	`chunk` text,
	`brand_profile_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`brand_profile_id`) REFERENCES `ai_brand_profiles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ai_content_indexes_org_source_chunk_key` ON `ai_content_indexes` (`organization_id`,`source_type`,`source_id`,`chunk_index`);--> statement-breakpoint
CREATE INDEX `ai_content_indexes_organization_id_idx` ON `ai_content_indexes` (`organization_id`);--> statement-breakpoint
CREATE INDEX `ai_content_indexes_org_updated_at_idx` ON `ai_content_indexes` (`organization_id`,`updated_at`);--> statement-breakpoint
CREATE INDEX `ai_content_indexes_org_source_idx` ON `ai_content_indexes` (`organization_id`,`source_type`,`source_id`);--> statement-breakpoint
CREATE INDEX `ai_content_indexes_org_brand_profile_id_idx` ON `ai_content_indexes` (`organization_id`,`brand_profile_id`);--> statement-breakpoint
CREATE INDEX `ai_content_indexes_content_hash_idx` ON `ai_content_indexes` (`content_hash`);--> statement-breakpoint
CREATE TABLE `ai_designer_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`seq` integer NOT NULL,
	`role` text NOT NULL,
	`agent` text,
	`kind` text NOT NULL,
	`reply_to` text,
	`content` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `ai_designer_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ai_designer_messages_session_id_seq_key` ON `ai_designer_messages` (`session_id`,`seq`);--> statement-breakpoint
CREATE TABLE `ai_designer_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`user_id` text NOT NULL,
	`mode` text NOT NULL,
	`format` text DEFAULT 'image' NOT NULL,
	`config` text NOT NULL,
	`brief` text,
	`state` text DEFAULT 'intake' NOT NULL,
	`active_design_ids` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ai_designer_sessions_org_user_idx` ON `ai_designer_sessions` (`organization_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `ai_designer_sessions_user_id_idx` ON `ai_designer_sessions` (`user_id`);--> statement-breakpoint
CREATE INDEX `ai_designer_sessions_updated_at_idx` ON `ai_designer_sessions` (`updated_at`);--> statement-breakpoint
CREATE TABLE `ai_media_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`user_id` text,
	`provider` text NOT NULL,
	`operation` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`artifact_url` text,
	`provenance` text,
	`cost_usd` real DEFAULT 0 NOT NULL,
	`credit_type` text,
	`error` text,
	`folder_id` text,
	`model` text,
	`version` text DEFAULT 'v1' NOT NULL,
	`input_json` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ai_media_jobs_organization_id_created_at_idx` ON `ai_media_jobs` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `ai_media_jobs_org_status_created_at_idx` ON `ai_media_jobs` (`organization_id`,`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `ai_media_jobs_status_created_at_idx` ON `ai_media_jobs` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `ai_media_jobs_user_id_created_at_idx` ON `ai_media_jobs` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `ai_media_jobs_provider_created_at_idx` ON `ai_media_jobs` (`provider`,`created_at`);--> statement-breakpoint
CREATE INDEX `ai_media_jobs_folder_id_idx` ON `ai_media_jobs` (`folder_id`);--> statement-breakpoint
CREATE TABLE `ai_org_provider_configs` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`identifier` text NOT NULL,
	`version` text DEFAULT 'v1' NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`is_active` integer DEFAULT false NOT NULL,
	`credentials` text,
	`default_model` text,
	`reasoning_model` text,
	`extra_config` text,
	`budget_monthly_cap` real,
	`budget_daily_cap` real,
	`budget_alert_threshold_pct` real,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ai_org_provider_configs_org_identifier_version_key` ON `ai_org_provider_configs` (`organization_id`,`identifier`,`version`);--> statement-breakpoint
CREATE INDEX `ai_org_provider_configs_organization_id_idx` ON `ai_org_provider_configs` (`organization_id`);--> statement-breakpoint
CREATE INDEX `ai_org_provider_configs_enabled_idx` ON `ai_org_provider_configs` (`enabled`);--> statement-breakpoint
CREATE INDEX `ai_org_provider_configs_org_is_active_idx` ON `ai_org_provider_configs` (`organization_id`,`is_active`);--> statement-breakpoint
CREATE TABLE `ai_prompt_library_items` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`title` text NOT NULL,
	`content` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ai_prompt_library_items_organization_id_idx` ON `ai_prompt_library_items` (`organization_id`);--> statement-breakpoint
CREATE INDEX `ai_prompt_library_items_org_created_at_idx` ON `ai_prompt_library_items` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `ai_prompt_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text,
	`global_key` text,
	`key` text NOT NULL,
	`content` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ai_prompt_templates_global_key_unique` ON `ai_prompt_templates` (`global_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `ai_prompt_templates_organization_id_key_key` ON `ai_prompt_templates` (`organization_id`,`key`);--> statement-breakpoint
CREATE INDEX `ai_prompt_templates_org_key_idx` ON `ai_prompt_templates` (`organization_id`,`key`);--> statement-breakpoint
CREATE INDEX `ai_prompt_templates_key_idx` ON `ai_prompt_templates` (`key`);--> statement-breakpoint
CREATE TABLE `ai_settings_audits` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`action` text NOT NULL,
	`detail` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ai_settings_audits_created_at_idx` ON `ai_settings_audits` (`created_at`);--> statement-breakpoint
CREATE INDEX `ai_settings_audits_user_created_at_idx` ON `ai_settings_audits` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `ai_settings_audits_action_created_at_idx` ON `ai_settings_audits` (`action`,`created_at`);--> statement-breakpoint
CREATE TABLE `ai_spend_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text,
	`user_id` text,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`scope` text NOT NULL,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`cost_usd` real DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ai_spend_logs_org_scope_created_at_idx` ON `ai_spend_logs` (`organization_id`,`scope`,`created_at`);--> statement-breakpoint
CREATE INDEX `ai_spend_logs_organization_id_created_at_idx` ON `ai_spend_logs` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `ai_spend_logs_provider_created_at_idx` ON `ai_spend_logs` (`provider`,`created_at`);--> statement-breakpoint
CREATE INDEX `ai_spend_logs_scope_created_at_idx` ON `ai_spend_logs` (`scope`,`created_at`);--> statement-breakpoint
CREATE INDEX `ai_spend_logs_user_id_created_at_idx` ON `ai_spend_logs` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `ai_spend_logs_org_provider_created_at_idx` ON `ai_spend_logs` (`organization_id`,`provider`,`created_at`);--> statement-breakpoint
CREATE INDEX `ai_spend_logs_org_provider_scope_created_at_idx` ON `ai_spend_logs` (`organization_id`,`provider`,`scope`,`created_at`);--> statement-breakpoint
CREATE TABLE `ai_system_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`fallback_provider` text,
	`fallback_image_provider` text,
	`guardrail_settings` text,
	`budget_settings` text,
	`observability` text,
	`mcp_settings` text,
	`rag_settings` text,
	`cache_settings` text,
	`routing_settings` text,
	`secret_settings` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `design_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`created_by_id` text NOT NULL,
	`name` text NOT NULL,
	`job_id` text NOT NULL,
	`source_design_id` text,
	`source_template_id` text,
	`source_name` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `design_batches_job_id_unique` ON `design_batches` (`job_id`);--> statement-breakpoint
CREATE INDEX `design_batches_org_updated_at_idx` ON `design_batches` (`organization_id`,`updated_at`);--> statement-breakpoint
CREATE TABLE `design_share_comments` (
	`id` text PRIMARY KEY NOT NULL,
	`share_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`author_name` text NOT NULL,
	`content` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`share_id`) REFERENCES `design_shares`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `design_share_comments_share_created_at_idx` ON `design_share_comments` (`share_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `design_share_comments_organization_id_idx` ON `design_share_comments` (`organization_id`);--> statement-breakpoint
CREATE TABLE `design_shares` (
	`id` text PRIMARY KEY NOT NULL,
	`design_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`token` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`comments_enabled` integer DEFAULT false NOT NULL,
	`expires_at` integer NOT NULL,
	`approved_at` integer,
	`approved_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`design_id`) REFERENCES `designs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `design_shares_design_id_unique` ON `design_shares` (`design_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `design_shares_token_unique` ON `design_shares` (`token`);--> statement-breakpoint
CREATE INDEX `design_shares_organization_id_idx` ON `design_shares` (`organization_id`);--> statement-breakpoint
CREATE INDEX `design_shares_expires_at_idx` ON `design_shares` (`expires_at`);--> statement-breakpoint
CREATE TABLE `design_template_folders` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`parent_id` text,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`parent_id`) REFERENCES `design_template_folders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `design_template_folders_organization_id_idx` ON `design_template_folders` (`organization_id`);--> statement-breakpoint
CREATE INDEX `design_template_folders_parent_id_idx` ON `design_template_folders` (`parent_id`);--> statement-breakpoint
CREATE TABLE `design_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`doc` text NOT NULL,
	`thumbnail_file_id` text,
	`is_system` integer DEFAULT false NOT NULL,
	`folder_id` text,
	`brand_profile_id` text,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`thumbnail_file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`folder_id`) REFERENCES `design_template_folders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`brand_profile_id`) REFERENCES `ai_brand_profiles`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `design_templates_organization_id_idx` ON `design_templates` (`organization_id`);--> statement-breakpoint
CREATE INDEX `design_templates_category_idx` ON `design_templates` (`category`);--> statement-breakpoint
CREATE INDEX `design_templates_folder_id_idx` ON `design_templates` (`folder_id`);--> statement-breakpoint
CREATE INDEX `design_templates_brand_profile_id_idx` ON `design_templates` (`brand_profile_id`);--> statement-breakpoint
CREATE INDEX `design_templates_deleted_at_idx` ON `design_templates` (`deleted_at`);--> statement-breakpoint
CREATE TABLE `design_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`design_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`name` text,
	`doc` text NOT NULL,
	`auto` integer DEFAULT false NOT NULL,
	`created_by_id` text,
	`width` integer DEFAULT 1080 NOT NULL,
	`height` integer DEFAULT 1080 NOT NULL,
	`preview_data_url` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`design_id`) REFERENCES `designs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `design_versions_design_id_idx` ON `design_versions` (`design_id`);--> statement-breakpoint
CREATE INDEX `design_versions_organization_id_idx` ON `design_versions` (`organization_id`);--> statement-breakpoint
CREATE TABLE `designer_recent_opens` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`user_id` text NOT NULL,
	`design_id` text,
	`template_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`design_id`) REFERENCES `designs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`template_id`) REFERENCES `design_templates`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `designer_recent_opens_org_user_design_key` ON `designer_recent_opens` (`organization_id`,`user_id`,`design_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `designer_recent_opens_org_user_template_key` ON `designer_recent_opens` (`organization_id`,`user_id`,`template_id`);--> statement-breakpoint
CREATE INDEX `designer_recent_opens_org_user_opened_at_idx` ON `designer_recent_opens` (`organization_id`,`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `designer_recent_opens_design_id_idx` ON `designer_recent_opens` (`design_id`);--> statement-breakpoint
CREATE INDEX `designer_recent_opens_template_id_idx` ON `designer_recent_opens` (`template_id`);--> statement-breakpoint
CREATE TABLE `designs` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`name` text NOT NULL,
	`doc` text NOT NULL,
	`width` integer DEFAULT 1080 NOT NULL,
	`height` integer DEFAULT 1080 NOT NULL,
	`preview_data_url` text,
	`preview_file_id` text,
	`created_by_id` text NOT NULL,
	`campaign_id` text,
	`batch_id` text,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`preview_file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`batch_id`) REFERENCES `design_batches`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `designs_organization_id_idx` ON `designs` (`organization_id`);--> statement-breakpoint
CREATE INDEX `designs_created_by_id_idx` ON `designs` (`created_by_id`);--> statement-breakpoint
CREATE INDEX `designs_campaign_id_idx` ON `designs` (`campaign_id`);--> statement-breakpoint
CREATE INDEX `designs_batch_id_idx` ON `designs` (`batch_id`);--> statement-breakpoint
CREATE INDEX `designs_deleted_at_idx` ON `designs` (`deleted_at`);--> statement-breakpoint
CREATE TABLE `files` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`original_name` text,
	`path` text NOT NULL,
	`organization_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`file_size` integer DEFAULT 0 NOT NULL,
	`type` text DEFAULT 'image' NOT NULL,
	`thumbnail` text,
	`alt` text,
	`thumbnail_timestamp` integer,
	`folder_id` text,
	`tags` text,
	`description` text,
	`metadata` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`folder_id`) REFERENCES `file_folders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `files_name_idx` ON `files` (`name`);--> statement-breakpoint
CREATE INDEX `files_organization_id_idx` ON `files` (`organization_id`);--> statement-breakpoint
CREATE INDEX `files_type_idx` ON `files` (`type`);--> statement-breakpoint
CREATE INDEX `files_folder_id_idx` ON `files` (`folder_id`);--> statement-breakpoint
CREATE TABLE `file_folders` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`parent_id` text,
	`name` text NOT NULL,
	`description` text,
	`tags` text,
	`color` text,
	`storage_provider_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`parent_id`) REFERENCES `file_folders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`storage_provider_id`) REFERENCES `storage_provider_configs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `file_folders_organization_id_idx` ON `file_folders` (`organization_id`);--> statement-breakpoint
CREATE INDEX `file_folders_parent_id_idx` ON `file_folders` (`parent_id`);--> statement-breakpoint
CREATE INDEX `file_folders_storage_provider_id_idx` ON `file_folders` (`storage_provider_id`);--> statement-breakpoint
CREATE TABLE `media_provider_configs` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`identifier` text NOT NULL,
	`version` text DEFAULT 'v1' NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`is_active` integer DEFAULT false NOT NULL,
	`credentials` text,
	`storage_provider_id` text,
	`storage_root_folder_id` text,
	`account_fingerprint` text,
	`extra_config` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`storage_provider_id`) REFERENCES `storage_provider_configs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `media_provider_configs_org_identifier_version_key` ON `media_provider_configs` (`organization_id`,`identifier`,`version`);--> statement-breakpoint
CREATE INDEX `media_provider_configs_organization_id_idx` ON `media_provider_configs` (`organization_id`);--> statement-breakpoint
CREATE INDEX `media_provider_configs_org_is_active_idx` ON `media_provider_configs` (`organization_id`,`is_active`);--> statement-breakpoint
CREATE INDEX `media_provider_configs_storage_provider_id_idx` ON `media_provider_configs` (`storage_provider_id`);--> statement-breakpoint
CREATE INDEX `media_provider_configs_storage_root_folder_id_idx` ON `media_provider_configs` (`storage_root_folder_id`);--> statement-breakpoint
CREATE TABLE `multipart_uploads` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`upload_id` text NOT NULL,
	`key` text NOT NULL,
	`file_name` text,
	`file_hash` text,
	`expected_mime` text,
	`total_size` integer,
	`part_count` integer DEFAULT 0 NOT NULL,
	`state` text DEFAULT 'created' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `multipart_uploads_org_upload_id_key` ON `multipart_uploads` (`organization_id`,`upload_id`);--> statement-breakpoint
CREATE INDEX `multipart_uploads_org_state_idx` ON `multipart_uploads` (`organization_id`,`state`);--> statement-breakpoint
CREATE INDEX `multipart_uploads_upload_id_idx` ON `multipart_uploads` (`upload_id`);--> statement-breakpoint
CREATE INDEX `multipart_uploads_org_upload_state_idx` ON `multipart_uploads` (`organization_id`,`upload_id`,`state`);--> statement-breakpoint
CREATE TABLE `storage_provider_configs` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`type` text NOT NULL,
	`version` text DEFAULT 'v1' NOT NULL,
	`name` text NOT NULL,
	`credentials` text,
	`region` text,
	`bucket` text,
	`endpoint` text,
	`public_url` text,
	`mounted` integer DEFAULT false NOT NULL,
	`quota_bytes` integer,
	`last_health_check` integer,
	`last_health_error` text,
	`default_folder_id` text,
	`account_fingerprint` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "storage_provider_configs_type_check" CHECK("storage_provider_configs"."type" in ('LOCAL', 'S3', 'CLOUDFLARE_R2', 'BACKBLAZE_B2', 'IDRIVE_E2', 'WASABI', 'DIGITALOCEAN_SPACES', 'HETZNER', 'STORJ', 'SCALEWAY', 'VULTR', 'LINODE', 'S3_COMPATIBLE', 'MEDIALOCKER'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `storage_provider_configs_org_account_fingerprint_key` ON `storage_provider_configs` (`organization_id`,`account_fingerprint`);--> statement-breakpoint
CREATE INDEX `storage_provider_configs_organization_id_idx` ON `storage_provider_configs` (`organization_id`);--> statement-breakpoint
CREATE INDEX `storage_provider_configs_org_mounted_idx` ON `storage_provider_configs` (`organization_id`,`mounted`);--> statement-breakpoint
CREATE INDEX `storage_provider_configs_org_type_version_idx` ON `storage_provider_configs` (`organization_id`,`type`,`version`);--> statement-breakpoint
CREATE INDEX `storage_provider_configs_default_folder_id_idx` ON `storage_provider_configs` (`default_folder_id`);--> statement-breakpoint
CREATE TABLE `comments` (
	`id` text PRIMARY KEY NOT NULL,
	`content` text NOT NULL,
	`organization_id` text NOT NULL,
	`post_id` text NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `comments_created_at_idx` ON `comments` (`created_at`);--> statement-breakpoint
CREATE INDEX `comments_organization_id_idx` ON `comments` (`organization_id`);--> statement-breakpoint
CREATE INDEX `comments_user_id_idx` ON `comments` (`user_id`);--> statement-breakpoint
CREATE INDEX `comments_post_id_idx` ON `comments` (`post_id`);--> statement-breakpoint
CREATE INDEX `comments_deleted_at_idx` ON `comments` (`deleted_at`);--> statement-breakpoint
CREATE TABLE `post_comment_reads` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`post_id` text NOT NULL,
	`last_read_at` integer NOT NULL,
	`last_read_count` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `post_comment_reads_user_id_post_id_key` ON `post_comment_reads` (`user_id`,`post_id`);--> statement-breakpoint
CREATE INDEX `post_comment_reads_post_id_idx` ON `post_comment_reads` (`post_id`);--> statement-breakpoint
CREATE INDEX `post_comment_reads_user_id_idx` ON `post_comment_reads` (`user_id`);--> statement-breakpoint
CREATE TABLE `signatures` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`name` text,
	`content` text NOT NULL,
	`auto_add` integer DEFAULT false NOT NULL,
	`channels` text DEFAULT '[]' NOT NULL,
	`usage_count` integer DEFAULT 0 NOT NULL,
	`picture_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`picture_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `signatures_created_at_idx` ON `signatures` (`created_at`);--> statement-breakpoint
CREATE INDEX `signatures_organization_id_idx` ON `signatures` (`organization_id`);--> statement-breakpoint
CREATE INDEX `signatures_deleted_at_idx` ON `signatures` (`deleted_at`);--> statement-breakpoint
CREATE TABLE `social_comments` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`post_id` text NOT NULL,
	`integration_id` text NOT NULL,
	`platform_comment_id` text NOT NULL,
	`parent_platform_comment_id` text,
	`author_id` text NOT NULL,
	`author_name` text NOT NULL,
	`author_username` text,
	`author_picture` text,
	`content` text NOT NULL,
	`like_count` integer DEFAULT 0 NOT NULL,
	`reply_count` integer DEFAULT 0 NOT NULL,
	`liked_by_me` integer DEFAULT false NOT NULL,
	`is_own` integer DEFAULT false NOT NULL,
	`platform_created_at` integer NOT NULL,
	`raw` text,
	`status` text DEFAULT 'needs_reply',
	`sentiment` text,
	`priority` text,
	`sentiment_confidence` real,
	`assignee_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`integration_id`) REFERENCES `integrations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`assignee_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `social_comments_integration_platform_comment_key` ON `social_comments` (`integration_id`,`platform_comment_id`);--> statement-breakpoint
CREATE INDEX `social_comments_post_id_idx` ON `social_comments` (`post_id`);--> statement-breakpoint
CREATE INDEX `social_comments_org_post_idx` ON `social_comments` (`organization_id`,`post_id`);--> statement-breakpoint
CREATE INDEX `social_comments_parent_platform_comment_id_idx` ON `social_comments` (`parent_platform_comment_id`);--> statement-breakpoint
CREATE INDEX `social_comments_platform_created_at_idx` ON `social_comments` (`platform_created_at`);--> statement-breakpoint
CREATE INDEX `social_comments_deleted_at_idx` ON `social_comments` (`deleted_at`);--> statement-breakpoint
CREATE INDEX `social_comments_post_deleted_own_created_idx` ON `social_comments` (`post_id`,`deleted_at`,`is_own`,`platform_created_at`);--> statement-breakpoint
CREATE INDEX `social_comments_status_idx` ON `social_comments` (`status`);--> statement-breakpoint
CREATE INDEX `social_comments_assignee_id_idx` ON `social_comments` (`assignee_id`);--> statement-breakpoint
CREATE INDEX `social_comments_org_platform_created_at_idx` ON `social_comments` (`organization_id`,`platform_created_at`);--> statement-breakpoint
CREATE INDEX `social_comments_author_id_idx` ON `social_comments` (`author_id`);--> statement-breakpoint
CREATE INDEX `social_comments_org_sentiment_idx` ON `social_comments` (`organization_id`,`sentiment`);--> statement-breakpoint
CREATE INDEX `social_comments_org_priority_idx` ON `social_comments` (`organization_id`,`priority`);--> statement-breakpoint
CREATE TABLE `email_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`to_address` text NOT NULL,
	`from_address` text NOT NULL,
	`subject` text NOT NULL,
	`reply_to` text,
	`provider_message_id` text,
	`status` text DEFAULT 'queued' NOT NULL,
	`error` text,
	`organization_id` text,
	`campaign_id` text,
	`created_at` integer NOT NULL,
	`delivered_at` integer,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `email_logs_campaign_to_address_key` ON `email_logs` (`campaign_id`,`to_address`);--> statement-breakpoint
CREATE INDEX `email_logs_provider_message_id_idx` ON `email_logs` (`provider`,`provider_message_id`);--> statement-breakpoint
CREATE INDEX `email_logs_sent_at_idx` ON `email_logs` (`created_at`);--> statement-breakpoint
CREATE INDEX `email_logs_status_idx` ON `email_logs` (`status`);--> statement-breakpoint
CREATE INDEX `email_logs_campaign_status_idx` ON `email_logs` (`campaign_id`,`status`);--> statement-breakpoint
CREATE TABLE `notification_digest_queue` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`title` text NOT NULL,
	`message` text NOT NULL,
	`html` text,
	`category` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `notification_digest_queue_user_created_at_idx` ON `notification_digest_queue` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `notification_digest_queue_org_created_at_idx` ON `notification_digest_queue` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `notification_preferences` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`masters` text DEFAULT '{"email":true,"push":true,"inApp":true}' NOT NULL,
	`categories` text DEFAULT '{"post_published":{"email":true,"push":false,"inApp":true},"post_failed":{"email":true,"push":true,"inApp":true},"channels":{"email":true,"push":true,"inApp":true},"comments":{"email":true,"push":false,"inApp":true},"budget":{"email":true,"push":false,"inApp":true},"media":{"email":false,"push":false,"inApp":true},"announcements":{"email":true,"push":false,"inApp":true},"streak":{"email":true,"push":false,"inApp":true}}' NOT NULL,
	`digest_frequency` text DEFAULT 'instant' NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_preferences_user_id_unique` ON `notification_preferences` (`user_id`);--> statement-breakpoint
CREATE INDEX `notification_preferences_user_id_idx` ON `notification_preferences` (`user_id`);--> statement-breakpoint
CREATE TABLE `notification_reads` (
	`id` text PRIMARY KEY NOT NULL,
	`notification_id` text NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`notification_id`) REFERENCES `notifications`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_reads_notification_id_user_id_key` ON `notification_reads` (`notification_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `notification_reads_user_read_at_idx` ON `notification_reads` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`type` text DEFAULT 'general' NOT NULL,
	`title` text,
	`content` text NOT NULL,
	`link` text,
	`metadata` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `notifications_org_created_at_idx` ON `notifications` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `notifications_org_type_idx` ON `notifications` (`organization_id`,`type`);--> statement-breakpoint
CREATE INDEX `notifications_deleted_at_idx` ON `notifications` (`deleted_at`);--> statement-breakpoint
CREATE TABLE `push_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`token` text NOT NULL,
	`platform` text NOT NULL,
	`device_name` text,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `push_tokens_token_unique` ON `push_tokens` (`token`);--> statement-breakpoint
CREATE INDEX `push_tokens_user_active_idx` ON `push_tokens` (`user_id`,`active`);--> statement-breakpoint
CREATE TABLE `analytics_alert_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`integration_id` text,
	`metric` text NOT NULL,
	`comparator` text NOT NULL,
	`threshold` real NOT NULL,
	`direction` text DEFAULT 'up' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`last_fired_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`integration_id`) REFERENCES `integrations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `analytics_alert_rules_org_enabled_idx` ON `analytics_alert_rules` (`organization_id`,`enabled`);--> statement-breakpoint
CREATE INDEX `analytics_alert_rules_integration_id_idx` ON `analytics_alert_rules` (`integration_id`);--> statement-breakpoint
CREATE TABLE `analytics_anomalies` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`integration_id` text NOT NULL,
	`metric` text NOT NULL,
	`date` integer NOT NULL,
	`value` real NOT NULL,
	`baseline` real NOT NULL,
	`deviation` real NOT NULL,
	`direction` text NOT NULL,
	`top_post_id` text,
	`rule_id` text,
	`notified_at` integer,
	`dismissed_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`integration_id`) REFERENCES `integrations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `analytics_anomalies_integration_metric_date_key` ON `analytics_anomalies` (`integration_id`,`metric`,`date`);--> statement-breakpoint
CREATE INDEX `analytics_anomalies_org_created_at_idx` ON `analytics_anomalies` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `analytics_anomalies_rule_id_idx` ON `analytics_anomalies` (`rule_id`);--> statement-breakpoint
CREATE TABLE `analytics_shares` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`token` text NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`config` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `analytics_shares_organization_id_unique` ON `analytics_shares` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `analytics_shares_token_unique` ON `analytics_shares` (`token`);--> statement-breakpoint
CREATE INDEX `analytics_shares_organization_id_idx` ON `analytics_shares` (`organization_id`);--> statement-breakpoint
CREATE TABLE `analytics_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`integration_id` text NOT NULL,
	`metric` text NOT NULL,
	`value` real NOT NULL,
	`date` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`integration_id`) REFERENCES `integrations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `analytics_snapshots_integration_metric_date_key` ON `analytics_snapshots` (`integration_id`,`metric`,`date`);--> statement-breakpoint
CREATE INDEX `analytics_snapshots_org_integration_date_idx` ON `analytics_snapshots` (`organization_id`,`integration_id`,`date`);--> statement-breakpoint
CREATE INDEX `analytics_snapshots_org_metric_date_idx` ON `analytics_snapshots` (`organization_id`,`metric`,`date`);--> statement-breakpoint
CREATE TABLE `popular_posts` (
	`id` text PRIMARY KEY NOT NULL,
	`category` text NOT NULL,
	`topic` text NOT NULL,
	`content` text NOT NULL,
	`hook` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `post_analytics_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`post_id` text NOT NULL,
	`integration_id` text NOT NULL,
	`metric` text NOT NULL,
	`value` real NOT NULL,
	`date` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`integration_id`) REFERENCES `integrations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `post_analytics_snapshots_post_metric_date_key` ON `post_analytics_snapshots` (`post_id`,`metric`,`date`);--> statement-breakpoint
CREATE INDEX `post_analytics_snapshots_org_post_date_idx` ON `post_analytics_snapshots` (`organization_id`,`post_id`,`date`);--> statement-breakpoint
CREATE INDEX `post_analytics_snapshots_integration_date_idx` ON `post_analytics_snapshots` (`integration_id`,`date`);--> statement-breakpoint
CREATE INDEX `post_analytics_snapshots_org_integration_date_idx` ON `post_analytics_snapshots` (`organization_id`,`integration_id`,`date`);--> statement-breakpoint
CREATE TABLE `announcements` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`color` text DEFAULT 'INFO' NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "announcements_color_check" CHECK("announcements"."color" in ('INFO', 'WARNING', 'ERROR'))
);
--> statement-breakpoint
CREATE TABLE `audit_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`user_id` text,
	`action` text NOT NULL,
	`entity` text NOT NULL,
	`entity_id` text,
	`entity_name` text,
	`details` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `audit_logs_organization_id_idx` ON `audit_logs` (`organization_id`);--> statement-breakpoint
CREATE INDEX `audit_logs_org_created_at_idx` ON `audit_logs` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `audit_logs_org_entity_idx` ON `audit_logs` (`organization_id`,`entity`);--> statement-breakpoint
CREATE TABLE `inngest_function_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`function_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`completed_at` integer,
	`duration_ms` integer,
	`status` text DEFAULT 'running' NOT NULL,
	`error` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inngest_function_runs_function_id_unique` ON `inngest_function_runs` (`function_id`);--> statement-breakpoint
CREATE INDEX `inngest_function_runs_updated_at_idx` ON `inngest_function_runs` (`updated_at`);--> statement-breakpoint
CREATE TABLE `integrations_to_webhooks` (
	`integration_id` text NOT NULL,
	`webhook_id` text NOT NULL,
	PRIMARY KEY(`integration_id`, `webhook_id`),
	FOREIGN KEY (`integration_id`) REFERENCES `integrations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`webhook_id`) REFERENCES `webhooks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `mastra_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`thread_id` text NOT NULL,
	`content` text NOT NULL,
	`role` text NOT NULL,
	`type` text NOT NULL,
	`created_at` integer NOT NULL,
	`resource_id` text,
	`created_at_z` integer
);
--> statement-breakpoint
CREATE INDEX `public_mastra_messages_thread_id_createdat_idx` ON `mastra_messages` (`thread_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `mastra_resources` (
	`id` text PRIMARY KEY NOT NULL,
	`working_memory` text,
	`metadata` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`created_at_z` integer,
	`updated_at_z` integer
);
--> statement-breakpoint
CREATE TABLE `mastra_scorers` (
	`id` text PRIMARY KEY NOT NULL,
	`scorer_id` text NOT NULL,
	`trace_id` text,
	`run_id` text NOT NULL,
	`scorer` text NOT NULL,
	`preprocess_step_result` text,
	`extract_step_result` text,
	`analyze_step_result` text,
	`score` real NOT NULL,
	`reason` text,
	`metadata` text,
	`preprocess_prompt` text,
	`extract_prompt` text,
	`generate_score_prompt` text,
	`generate_reason_prompt` text,
	`analyze_prompt` text,
	`reason_prompt` text,
	`input` text NOT NULL,
	`output` text NOT NULL,
	`additional_context` text,
	`runtime_context` text,
	`entity_type` text,
	`entity` text,
	`entity_id` text,
	`source` text NOT NULL,
	`resource_id` text,
	`thread_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`created_at_z` integer,
	`updated_at_z` integer,
	`span_id` text
);
--> statement-breakpoint
CREATE INDEX `public_mastra_scores_trace_id_span_id_created_at_idx` ON `mastra_scorers` (`trace_id`,`span_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `mastra_threads` (
	`id` text PRIMARY KEY NOT NULL,
	`resource_id` text NOT NULL,
	`title` text NOT NULL,
	`metadata` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`created_at_z` integer,
	`updated_at_z` integer
);
--> statement-breakpoint
CREATE INDEX `public_mastra_threads_resourceid_createdat_idx` ON `mastra_threads` (`resource_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `mastra_traces` (
	`id` text PRIMARY KEY NOT NULL,
	`parent_span_id` text,
	`name` text NOT NULL,
	`trace_id` text NOT NULL,
	`scope` text NOT NULL,
	`kind` integer NOT NULL,
	`attributes` text,
	`status` text,
	`events` text,
	`links` text,
	`other` text,
	`start_time` integer NOT NULL,
	`end_time` integer NOT NULL,
	`created_at` integer NOT NULL,
	`created_at_z` integer
);
--> statement-breakpoint
CREATE INDEX `public_mastra_traces_name_starttime_idx` ON `mastra_traces` (`name`,`start_time`);--> statement-breakpoint
CREATE TABLE `mastra_workflow_snapshot` (
	`workflow_name` text NOT NULL,
	`run_id` text NOT NULL,
	`resource_id` text,
	`snapshot` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`created_at_z` integer,
	`updated_at_z` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `public_mastra_workflow_snapshot_workflow_name_run_id_key` ON `mastra_workflow_snapshot` (`workflow_name`,`run_id`);--> statement-breakpoint
CREATE TABLE `migration_ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`created_at` integer NOT NULL,
	`duration_ms` integer,
	`note` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `migration_ledger_key_unique` ON `migration_ledger` (`key`);--> statement-breakpoint
CREATE INDEX `migration_ledger_applied_at_idx` ON `migration_ledger` (`created_at`);--> statement-breakpoint
CREATE TABLE `org_portability_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`kind` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`progress` text,
	`spool_path` text,
	`archive_sha256` text,
	`archive_key_ciphertext` text,
	`expires_at` integer NOT NULL,
	`error` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `org_portability_jobs_org_archive_sha256_key` ON `org_portability_jobs` (`organization_id`,`archive_sha256`);--> statement-breakpoint
CREATE INDEX `org_portability_jobs_org_created_at_idx` ON `org_portability_jobs` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `org_portability_jobs_owner_created_at_idx` ON `org_portability_jobs` (`owner_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `org_portability_jobs_status_expires_at_idx` ON `org_portability_jobs` (`status`,`expires_at`);--> statement-breakpoint
CREATE TABLE `template_store_pairings` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`store_origin` text NOT NULL,
	`store_account_id` text NOT NULL,
	`store_account_name` text NOT NULL,
	`scopes` text NOT NULL,
	`access_token_enc` text NOT NULL,
	`refresh_token_enc` text NOT NULL,
	`access_token_expires_at` integer NOT NULL,
	`rotation_version` integer DEFAULT 0 NOT NULL,
	`needs_repair` integer DEFAULT false NOT NULL,
	`repair_reason` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `template_store_pairings_organization_id_unique` ON `template_store_pairings` (`organization_id`);--> statement-breakpoint
CREATE INDEX `template_store_pairings_organization_id_idx` ON `template_store_pairings` (`organization_id`);--> statement-breakpoint
CREATE TABLE `template_store_registrations` (
	`id` text PRIMARY KEY NOT NULL,
	`store_origin` text NOT NULL,
	`issuer` text NOT NULL,
	`api_base` text NOT NULL,
	`authorization_endpoint` text NOT NULL,
	`token_endpoint` text NOT NULL,
	`revocation_endpoint` text NOT NULL,
	`registration_endpoint` text NOT NULL,
	`client_id` text NOT NULL,
	`client_secret_enc` text NOT NULL,
	`registration_token_enc` text NOT NULL,
	`registration_client_uri` text NOT NULL,
	`redirect_uri` text NOT NULL,
	`scopes` text NOT NULL,
	`software_version` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `template_store_registrations_store_origin_unique` ON `template_store_registrations` (`store_origin`);--> statement-breakpoint
CREATE UNIQUE INDEX `template_store_registrations_client_id_unique` ON `template_store_registrations` (`client_id`);--> statement-breakpoint
CREATE TABLE `template_store_submissions` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`design_id` text,
	`submitted_by_user_id` text NOT NULL,
	`source_name` text NOT NULL,
	`source_doc` text NOT NULL,
	`metadata_json` text NOT NULL,
	`seller_agreement_version` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`mode` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`store_template_id` text,
	`archive_path` text,
	`archive_sha256` text,
	`archive_bytes` integer DEFAULT 0 NOT NULL,
	`listing_json` text,
	`listing_enriched_at` integer,
	`renders` text DEFAULT '[]' NOT NULL,
	`error_code` text,
	`error_message` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer,
	`expires_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`design_id`) REFERENCES `designs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `template_store_submissions_org_idempotency_key_key` ON `template_store_submissions` (`organization_id`,`idempotency_key`);--> statement-breakpoint
CREATE INDEX `template_store_submissions_org_design_created_idx` ON `template_store_submissions` (`organization_id`,`design_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `template_store_submissions_status_updated_at_idx` ON `template_store_submissions` (`status`,`updated_at`);--> statement-breakpoint
CREATE TABLE `webhooks` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`organization_id` text NOT NULL,
	`url` text NOT NULL,
	`events` text DEFAULT '[]' NOT NULL,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `webhooks_organization_id_idx` ON `webhooks` (`organization_id`);--> statement-breakpoint
CREATE INDEX `webhooks_deleted_at_idx` ON `webhooks` (`deleted_at`);