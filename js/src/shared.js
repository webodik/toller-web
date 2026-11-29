// What a wall of either kind shares: the platform's own, and the one for
// a server on Node. The check shares the last of it.

// Where what goes wrong in a wall's owner's code is told, unless the
// owner says where: written where the platform writes what goes wrong,
// so that a mistake there does not keep the staff out unseen.
export const written = (error) => console.error("A wall went on without its owner's code, which failed:", error);

// What every answer to a caller who is kept out says of caches, whoever
// made the answer: no cache between may keep it. It would be given to
// whoever asks next, the staff among them.
export const KEPT_BY_NO_CACHE = "private, no-store";

// What was written, without the slashes at its end. They are cut off
// one by one: a regular expression that looks for slashes at an end
// reads a run of them that stands anywhere else again from every slash
// in it, which costs the square of the run's length.
export function without_slashes_at_the_end(written) {
  let end = written.length;
  while (end > 0 && written[end - 1] === "/") end -= 1;
  return written.slice(0, end);
}
