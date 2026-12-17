-- Normalize session modes retired before the v2 scope freeze so existing
-- local databases stay compatible with current shared session contracts.
-- The old development seed stored a demo session with mode "certified" and
-- v2 retired the "timed" mode; both are outside the supported mode enum.
UPDATE "TypingSession"
SET mode = 'practice'
WHERE mode NOT IN ('placement', 'lesson', 'practice', 'review');
