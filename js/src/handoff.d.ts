/** What a caller of a wall or a hand-off may say beside the request. */
export interface Told {
  /** The path as the server was asked for it, where the request's own address has had its dots resolved. */
  path?: string;
  /** The visitor's address, where no header names it. */
  address?: string;
  /** The request's body, where the request itself holds none. */
  body?: () => BodyInit | null | undefined;
  /** Given what was sent without being waited for: a platform's own `waitUntil`. */
  waitUntil?: (work: Promise<unknown>) => void;
}

/** What is kept: everything under a path, or what fits a pattern. */
export type Part = { under: string; match?: undefined } | { match: RegExp; under?: undefined };

/**
 * What is kept, with what a wall with a pattern may say of a decision that could not be had, since `allow` failed or
 * was late: the answer for that, as a page that says to try again. Left out, such a caller is kept out, and the owner
 * of a record is answered that it is not there. Under a part it would say that the part is kept, and is not taken.
 */
export type Kept<Answers> =
  | { under: string; match?: undefined; undecided?: undefined }
  | { match: RegExp; under?: undefined; undecided?: Answers };

/** A part of a site that is kept from whoever the site does not let in. */
export type WallSettings = Kept<(request: Request, told: Told) => Response | Promise<Response>> & {
  /** The site's own decision. Only `true` lets a caller in. */
  allow: (request: Request, told: Told) => unknown;
  /** What the site answers for a path it does not have. A bare 404 when left out. */
  missing?: (request: Request, told: Told) => Response | Promise<Response>;
  /** Milliseconds an awaited `allow` may take before the caller is kept out. 3000 when left out. */
  patience?: number;
  /** Told of what went wrong in `allow`, `missing` or `undecided`. Left out, it is written with `console.error`. */
  failed?: (error: unknown) => void;
  /**
   * For a hand-off: the path of the site's list at which the owner is told of a caller this wall keeps out.
   * It is then the wall's alone: what is asked under it and no wall keeps is the site's, and nothing of it is passed on.
   */
  told?: string;
};

/** The settings of a site's hand-off. */
export interface HandoffSettings {
  /** The address the site's owner was given. */
  host: string;
  /** The site's key for handing over. */
  key: string;
  /** The header in which whatever stands before the server names the visitor's address. */
  visitor?: string;
  /** How to ask the address. The platform's own `fetch` when left out. */
  fetch?: typeof fetch;
  /** Milliseconds after which the list of paths is asked for again. 60000 when left out. */
  every?: number;
  /** Milliseconds a request waits for an answer there. 3000 when left out. */
  patience?: number;
  /** Milliseconds after a failure in which nothing is passed on. 10000 when left out. */
  rest?: number;
  /** Told of what went wrong, for the owner's log. */
  failed?: (error: unknown) => void;
  /** Parts of the site that are kept, each as `wall` takes it. */
  walls?: WallSettings[];
}

/**
 * Answers a request: with a `Response` when it is answered here, and
 * with `null` when the request is the site's to answer.
 */
export type Handle = (request: Request, told?: Told) => Promise<Response | null>;

/** A wall with no hand-off behind it. */
export function wall(settings: WallSettings): Handle;

/** The hand-off of one site. */
export function handoff(settings: HandoffSettings): Handle;

/** A path as the most forgiving server would read it. */
export function plain(path: string): string;
