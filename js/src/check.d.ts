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

/** What is sent to one form, to be answered alike. */
export interface AlikeSettings {
  /** The deployment. */
  url: string;
  /** The path the form is sent to. */
  at: string;
  /** Two things or more that are sent there: each a form's body as a browser sends it, or JSON. `{made-up}` in one is nine letters made anew for every request. Never written out. */
  send: string[];
  /** Something the form answers whatever was sent, which no refusal and no other route says: words of its page, or of the address it sends on to. */
  shows: string;
  /** The page the form is on. Each thing is then sent as a browser sends that form: with the cookies the page set and the fields it hid in the form. */
  form?: string;
  /** How often each thing is sent. 20 when left out. */
  rounds?: number;
  /** What a difference in the time of an answer counts as. "fail" when left out. */
  timing?: "fail" | "warn" | "off";
  /** Names of headers that are no part of the comparison. */
  ignore?: string[];
  /** How to ask. The platform's own `fetch` when left out. */
  fetch?: typeof fetch;
}

/** Asks a deployment whether the things sent to one form are answered alike: in what is answered, how often each answer comes, and how long it takes. */
export function alike(settings: AlikeSettings): Promise<CheckResult>;

/** A route that takes typed text. */
export interface TypedSettings {
  /** The deployment. */
  url: string;
  /** The path, with the fields of its address as a visitor would send them, and any part of it that is typed in braces: `/items/{17}?sort=name`. */
  at: string;
  /** What is sent there, where it is sent and not asked for: a form's body or JSON, whose fields are typed. */
  send?: string;
  /** The page the form is on, where what is sent is refused without what that page set and hid. */
  form?: string;
  /** Something the route says as it is given. Needed where it answers a refusal as it is given. */
  shows?: string;
  /** How to ask. The platform's own `fetch` when left out. */
  fetch?: typeof fetch;
}

/** Asks a deployment whether text that no visitor types is answered with a fault. */
export function typed(settings: TypedSettings): Promise<CheckResult>;
