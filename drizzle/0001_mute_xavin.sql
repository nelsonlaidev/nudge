ALTER TABLE `items` ADD `recurrence_anchor_day` integer;--> statement-breakpoint
CREATE INDEX `items_status_due_at_idx` ON `items` (`status`,`due_at`);