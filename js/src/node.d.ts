import type { HandoffSettings, Kept } from "./handoff.js";

/** What is read of the server's request. Node's own and Express's both fit. */
export interface Asked {
  url?: string;
  originalUrl?: string;
  method?: string;
  headers: Record<string, string | string[] | undefined>;
}

/** A wall whose decision and whose answer are given the server's own request and response. */
export type WallSettings<Request extends Asked = Asked, Response = unknown> = Kept<(request: Request, response: Response) => unknown> & {
  /** The site's own decision. Only `true` lets a caller in. */
  allow: (request: Request, response: Response) => unknown;
  /** Answers on the response as the site answers a path it does not have. A bare 404 when left out. */
  missing?: (request: Request, response: Response) => unknown;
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

/** A handler of Node's kind, as Express and others take it. */
export type Handler<Request extends Asked = Asked, Response = unknown> = (
  request: Request,
  response: Response,
  next: (error?: unknown) => void,
) => Promise<void>;

/** A wall with no hand-off behind it. */
export function walled<Request extends Asked = Asked, Response = unknown>(
  settings: WallSettings<Request, Response>,
): Handler<Request, Response>;

/** The hand-off of one site, on a server of Node's kind. */
export function handed<Request extends Asked = Asked, Response = unknown>(
  settings: Omit<HandoffSettings, "visitor" | "walls"> & {
    /** The header in which a proxy before the server names the visitor's address. */
    behind?: string;
    walls?: WallSettings<Request, Response>[];
  },
): Handler<Request, Response>;
