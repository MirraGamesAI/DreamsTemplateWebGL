### What's new

1. YouTube mode subscribes to the YouTube pause and audio events before it builds anything else, and builds the input, audio and main-loop gates each on its own, so a failure in one gate never leaves the game running during a pause or a preroll.
2. An audio context that starts on its own during a YouTube pause, such as one created during a preroll, or that finishes resuming after a new pause began, is suspended at once and resumed with the game.
3. Audio stays under the YouTube pause and mute when the host locks or replaces the AudioContext constructor: contexts are then recorded from their first connection to the speakers.
4. `window.playablesLifecycle` contract version 2 adds `isAudioEnabled()`, `addPauseListener(listener)` and `history()`, so an SDK or a game outside Unity follows one pause state from the first byte. MirraSDK 5.2.9 uses it and logs an error when a YouTube build runs without it.
5. Repeated or replayed YouTube events change nothing: a second pause or resume is ignored.
6. New harness checks: a locked audio constructor, a pause before the engine starts, replayed events, the listener contract and the event history.

### Known issues

1. A YouTube build made with a template older than 1.1.1, or without `YOUTUBE_PLAYABLES`, cannot hold the game during a preroll that starts before the game code loads.
2. The known issues of 1.1.0 still apply.
