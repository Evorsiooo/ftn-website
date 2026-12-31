-- Upcoming YouTube streams put on the schedule by the sync
CREATE TABLE `youtube_schedule` (
	`youtube_id` text PRIMARY KEY NOT NULL,
	`channel_id` text NOT NULL,
	`state` text DEFAULT 'active' NOT NULL,
	`title` text NOT NULL,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `youtube_schedule_state_idx` ON `youtube_schedule` (`state`,`channel_id`);
