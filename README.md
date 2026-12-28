# Forkcast

A photo food diary that works out nutrition with Claude, using your own Anthropic key. One codebase makes an Android app and a website you can install.

- **Website:** https://ostew5.github.io/forkcast/
- **Android app:** download `Forkcast.apk` from [Releases](https://github.com/ostew5/forkcast/releases)

There is no server. Your diary stays on your device, and photos go straight to Anthropic when an entry is read. The website and the Android app keep separate diaries. Move entries with Export and Restore under Goals.

## How it's built

    core/                 all the logic, no screens and no platform code
      connector.js        the contract every platform must meet
      nutrition.js        what Claude is asked, checks, totals, pace, ideas, day reviews
      stats.js weight.js  analytics and weight trend
      body.js training.js starting goals, body fat, workouts
      diary.js            saved days, settings, jobs, backup
    ui/                   the shared screens and styles
    connectors/android/   native camera, encrypted key, Health Connect, files, dictation (Java)
    connectors/web/       browser camera, storage, offline support
    build.py              builds dist/web/ and dist/Forkcast.apk
    test/run.sh           runs every test

Change something in `core/` or `ui/` and both apps get it. A new platform only needs a new connector.

## Publishing

Every push to `main` runs the tests and publishes the website. To release a new Android version, raise both numbers in `version.json`.

The Android signing key is kept in a repository secret called `ANDROID_KEYSTORE` and must never be committed. Phones refuse an update signed with a different key.

## Good to know

The goals and advice are general information for adults, not medical advice. Nutrition read from photos is an estimate.

Uses [Preact](https://preactjs.com) (MIT), [htm](https://github.com/developit/htm) (Apache 2.0) and the Figtree font (SIL Open Font License).

The Android package is still called `app.servings`, the app's first name. Changing it would make phones treat it as a different app and lose the diary.
