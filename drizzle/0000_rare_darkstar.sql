CREATE TABLE `app_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`timezone` text DEFAULT 'Asia/Hong_Kong' NOT NULL,
	`default_remind_time` text DEFAULT '09:00' NOT NULL,
	`default_currency` text DEFAULT 'HKD' NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `exchange_rates` (
	`base_currency` text PRIMARY KEY NOT NULL,
	`rates_json` text NOT NULL,
	`rate_date` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`notes` text,
	`status` text DEFAULT 'active' NOT NULL,
	`due_at` text NOT NULL,
	`recurrence` text DEFAULT 'none' NOT NULL,
	`remind_days_before` integer DEFAULT 0 NOT NULL,
	`next_notify_at` text,
	`amount_cents` integer,
	`currency` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `items_status_next_notify_idx` ON `items` (`status`,`next_notify_at`);--> statement-breakpoint
CREATE TABLE `notification_channels` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`config_json` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `notification_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_id` integer,
	`channel_id` integer,
	`item_title` text NOT NULL,
	`channel_name` text NOT NULL,
	`scheduled_for` text NOT NULL,
	`status` text NOT NULL,
	`attempts` integer DEFAULT 1 NOT NULL,
	`error` text,
	`sent_at` text NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`channel_id`) REFERENCES `notification_channels`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `notification_logs_dedupe_idx` ON `notification_logs` (`item_id`,`channel_id`,`scheduled_for`);