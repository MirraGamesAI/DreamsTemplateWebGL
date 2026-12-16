### What's new

1. The template version shows faintly in the bottom right corner of the loading screen, such as `T1.2.1`, so a screenshot tells which template a build uses. It cannot be selected or clicked and leaves with the loading screen.
2. The version stays in the page once the game runs, as `data-dreams-template` on the `body` element, and can be read from the `index.html` of any build.
3. The `shell` check fails when that version is not the newest one in the changelog, so a release cannot carry an old number.
4. The guides cover MirraSDK 5.2.11, which fills `GAMEDISTRIBUTION_GAME_ID` from the `Game Id` of its Toolkit: the ID is entered once, and `Preroll During Loading` in the Toolkit turns the preroll off.
5. The checks pass on Chrome 159, which halves the size of a portal frame when it emulates a high-resolution screen. A real high-resolution screen is not affected.

### Known issues

1. MirraSDK 5.2.11 fixes known issue 3 of 1.2.0, a session without ads after a late GameDistribution SDK. The other known issues of 1.2.0 still apply.
2. A GameDistribution snippet placed before the template's script can start a cached SDK first, and then no preroll plays. The snippet belongs after the template's script.
