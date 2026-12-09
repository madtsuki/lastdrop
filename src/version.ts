/** Bumped on any change to what `step` computes. Old logs replay only at their version. */
export const SIM_VERSION = '0.1.0';

declare const __BUILD_HASH__: string | undefined;

/** The git hash of this build when the bundler injected one, else `dev`. */
export const BUILD_HASH: string = typeof __BUILD_HASH__ === 'string' ? __BUILD_HASH__ : 'dev';

/** What a log header records as its `sim` field. */
export const SIM_BUILD = `${SIM_VERSION}+${BUILD_HASH}`;
