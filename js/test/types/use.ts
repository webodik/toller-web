// What a site written in TypeScript writes against this package. It is
// never run: it has to compile, and the lines marked as errors have to
// be errors.
import { handoff, plain, wall } from "site-paths";
import { alike, check, typed } from "site-paths/check";
import { handed, walled } from "site-paths/node";

const staff = wall({ under: "/admin", allow: (request) => request.headers.get("x-staff") === "yes" });
const maps = wall({ match: /\.js\.map$/, allow: () => false, missing: () => new Response("no", { status: 404 }), failed: (error) => console.error(error) });
// @ts-expect-error a wall keeps what is under a path or what fits a pattern, and not both
wall({ under: "/admin", match: /x/, allow: () => true });
// @ts-expect-error a wall needs the site's own decision
wall({ under: "/admin" });
// Where the decision could not be had, a wall with a pattern may give an answer of its owner's.
wall({ match: /^\/orders\/[^/]+$/, allow: () => true, undecided: () => new Response("try again", { status: 503 }) });
// @ts-expect-error under a part it would say that the part is kept
wall({ under: "/admin", allow: () => true, undecided: () => new Response("try again", { status: 503 }) });

const paths = handoff({ host: "https://paths.invalid", key: "k", visitor: "x-forwarded-for", walls: [{ under: "/admin", allow: () => true }] });

export async function fetched(request: Request): Promise<Response> {
  const kept: Response | null = (await staff(request)) ?? (await maps(request));
  return kept ?? (await paths(request, { waitUntil: () => {} })) ?? new Response(plain("/A"));
}

// A server of Node's kind, whose request carries what its sign-in left.
interface Signed {
  url?: string;
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  user?: { staff: boolean };
}
interface Answering {
  statusCode: number;
  end(text?: string): void;
}
export const kept = walled({
  under: "/admin",
  allow: (request: Signed) => request.user?.staff === true,
  missing: (_request: Signed, response: Answering) => response.end("no such page"),
});
export const single = walled({
  match: /^\/orders\/[^/]+$/,
  allow: (request: Signed) => request.user?.staff === true,
  undecided: (_request: Signed, response: Answering) => {
    response.statusCode = 503;
    response.end("try again in a moment");
  },
});
export const handing = handed({
  host: "https://paths.invalid",
  key: "k",
  behind: "x-forwarded-for",
  walls: [
    { under: "/admin", allow: (request: Signed) => request.user?.staff },
    { match: /^\/orders\/[^/]+$/, allow: (request: Signed) => request.user?.staff, told: "/orders/" },
  ],
});

export async function checked(): Promise<boolean> {
  const found = await check({
    url: "https://preview.invalid",
    under: "/admin",
    has: ["/admin/users"],
    hasNot: ["/admin/no-such"],
    shows: { "/admin/users": "rows" },
    timing: "warn",
    ignore: ["x-request-id"],
  });
  // @ts-expect-error a line is one of four levels
  const wrong = found.lines[0]?.level === "error";
  return found.ok && !wrong;
}

export async function answered(): Promise<boolean> {
  const form = await alike({
    url: "https://preview.invalid",
    at: "/login",
    send: ["email=anna@shop.invalid&password=x", "email={made-up}@shop.invalid&password=x"],
    shows: "Wrong email or password",
    form: "/login",
    rounds: 8,
  });
  // @ts-expect-error what a form shows whatever is sent is needed
  alike({ url: "https://preview.invalid", at: "/login", send: ["a=1", "a=2"] });
  const search = await typed({ url: "https://preview.invalid", at: "/search?q=pump" });
  return form.ok && search.lines.every((line) => line.level !== "fail");
}
