'use strict';

const NATIVE_PLAYER = 'native';
const HLS_PLAYER = 'hls';

const PLAYER_BY_EXT = {
  mp4: NATIVE_PLAYER,
  m4v: NATIVE_PLAYER,
  webm: NATIVE_PLAYER,
  mkv: NATIVE_PLAYER,
  mov: NATIVE_PLAYER,
  m3u8: HLS_PLAYER,
};
const SUPPORTED_EXTS = Object.keys(PLAYER_BY_EXT);

function normalizeExt(ext) {
  return String(ext).trim().toLowerCase().replace(/^\./, '');
}

/** The player that handles a movie's "ext", or undefined when none does. */
function playerForExt(ext) {
  const normalizedExt = normalizeExt(ext);
  return Object.hasOwn(PLAYER_BY_EXT, normalizedExt) ? PLAYER_BY_EXT[normalizedExt] : undefined;
}

module.exports = { playerForExt, normalizeExt, SUPPORTED_EXTS, NATIVE_PLAYER, HLS_PLAYER };
