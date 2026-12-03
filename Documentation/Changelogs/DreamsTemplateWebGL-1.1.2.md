### Bugfixes

1. A repeat launch of a build with Data Caching on no longer shows the retry icon over a running game. Unity checks its cached build files with the server, the server answers 304 Not Modified, and the template took that answer for a failed download, printed a console error and reported a load failure.

### What's new

1. New harness check: every build file answers 304 to the engine's cache check, and the game must load without errors.

### Known issues

1. The Unity build matrix builds with Data Caching off, so only the harness covers the cached repeat launch.
2. The known issues of 1.1.1 still apply.
