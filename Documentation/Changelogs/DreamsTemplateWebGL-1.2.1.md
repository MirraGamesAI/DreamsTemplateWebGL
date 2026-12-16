### What's new

1. The template version shows faintly in the bottom right corner of the loading screen, such as `T1.2.1`, so a screenshot tells which template a build uses. It cannot be selected or clicked and leaves with the loading screen.
2. The version stays in the page once the game runs, as `data-dreams-template` on the `body` element, and can be read from the `index.html` of any build.
3. The `shell` check fails when that version is not the newest one in the changelog, so a release cannot carry an old number.

### Known issues

1. The known issues of 1.2.0 still apply.
