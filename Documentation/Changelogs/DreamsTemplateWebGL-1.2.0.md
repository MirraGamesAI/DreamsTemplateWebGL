### What's new

1. A GameDistribution preroll from one setting, `GAMEDISTRIBUTION_GAME_ID`: an interstitial plays over the loading screen while the build downloads, with no game code. It runs on GameDistribution pages only, so one build still serves every portal.
2. The engine starts after the ad, so no gameplay or sound runs behind it, while downloads and WebAssembly compilation go on. A blocked SDK, a refused ad, an ad that never opens and an ad that never reports its end all start the game, and the browser console names the reason.
3. MirraSDK and the GameDistribution Unity plugin need no change: they reuse the SDK the template loaded and receive the events of their own ads, rewarded ones included.
4. The page has one copy of the GameDistribution SDK, loaded by whoever comes first. The template uses a copy that a GameDistribution snippet in the page is already loading, and a snippet that comes later finds the template's copy. Both hear the events of every ad.
5. `?mirraPlatform=GameDistribution` turns the preroll on at a local address, the same switch MirraSDK uses.
6. New checks: `preroll` in the harness with a GameDistribution SDK mock, and `preroll` on real Unity builds through the new `gamedistribution` scenario.

### Known issues

1. GameDistribution's own guide asks for the preroll once the game has loaded, on a Play button; this one plays during the download and needs no click. The preroll is not yet verified on the live GameDistribution site or in its review.
2. With GameDistribution SDK 1.43.63 on a local address the ad opened about 8 seconds after the SDK was ready, so a small game that loads faster waits for it on the loading screen.
3. When the GameDistribution SDK loads only after the game gave up waiting and MirraSDK 5.2.9 or 5.2.10 has started, MirraSDK shows no ads for that session.
4. A copy of the SDK that already runs before the template's script reports only to the page that started it: the template then shows no preroll, and MirraSDK cannot confirm watched rewarded ads.
5. The known issues of 1.1.3 still apply.
