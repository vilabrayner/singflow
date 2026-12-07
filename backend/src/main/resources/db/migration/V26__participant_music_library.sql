CREATE TABLE singflow.participant_song_preferences (
 account_id uuid NOT NULL REFERENCES singflow.participant_profiles(account_id),
 song_id uuid NOT NULL REFERENCES singflow.catalog_songs(id),
 favorite boolean NOT NULL DEFAULT false,
 semitones integer CHECK (semitones BETWEEN -24 AND 24),
 original_key_at_save varchar(4),
 version bigint NOT NULL DEFAULT 0,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(account_id,song_id)
);
CREATE INDEX participant_library_links ON singflow.participant_account_links(account_id,session_id,participant_id);
CREATE INDEX participant_library_performances ON singflow.stage_calls(session_id,participant_id,status,catalog_song_id,resolved_at DESC);
