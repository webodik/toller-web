/** What to check and how. */
export interface CheckSettings {
  /** The deployment. */
  url: string;
  /** The start of the part that is kept. */
  under: string;
  /** Routes of that part that the deployment has. */
  has: string[];
  /** Names of that part that the deployment does not have, to hold the routes of their folder against in place of made-up names. */
  hasNot?: string[];
  /** For a route in `has`, something its answer says when it is the one that was meant. Never written out. */
  shows?: Record<string, string>;
  /** What a caller who is let in sends, as one header line. */
  staff?: string;
  /** What an ordinary signed-in caller sends, as one header line. */
  customer?: string;
  /** A route such a caller is answered at. */
  customerCan?: string;
  /** How often each path is asked for by each caller. 20 when left out. */
  rounds?: number;
  /** Methods a path is asked with beside GET. HEAD and OPTIONS when left out. */
  also?: string[];
  /** What a difference in the time of an answer counts as. "fail" when left out. */
  timing?: "fail" | "warn" | "off";
  /** Names of headers that are no part of the comparison. */
  ignore?: string[];
  /** How to ask. The platform's own `fetch` when left out. */
  fetch?: typeof fetch;
}

/** One line of what was found. */
export interface CheckLine {
  level: "pass" | "fail" | "warn" | "note";
  text: string;
}

/** Whether nothing told, and what to show. */
export interface CheckResult {
  ok: boolean;
  lines: CheckLine[];
}

/** Asks a deployment whether its answers tell a route that is there from one that is not. */
export function check(settings: CheckSettings): Promise<CheckResult>;
