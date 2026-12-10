/** Bumped on any change to what `step` computes. Old logs replay only at their version. */
export const SIM_VERSION = '0.2.0';

declare const __BUILD_HASH__: string | undefined;

/** The git hash of this build when the bundler injected one, else `dev`. */
export const BUILD_HASH: string = typeof __BUILD_HASH__ === 'string' ? __BUILD_HASH__ : 'dev';

declare const __APP_VERSION__: string | undefined;

/**
 * The release a player is on (the version in package.json, which the release bumps) when the
 * bundler injected it, else `dev`. This is the one to show people; `SIM_VERSION` is for deciding
 * whether two builds or a log agree.
 */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

/** What a log header records as its `sim` field. */
export const SIM_BUILD = `${SIM_VERSION}+${BUILD_HASH}`;
