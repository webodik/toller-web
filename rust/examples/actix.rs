//! A small shop on actix-web behind a wall, with a sign-in that keeps
//! who is signed in in a session.
//!
//! ```sh
//! cargo run --example actix --features actix
//! curl -i localhost:8080/admin/users                 # 404, as for any name under /admin
//! curl -c jar -d 'name=ada&password=correct horse' localhost:8080/sign-in
//! curl -b jar localhost:8080/admin/users             # rows
//! ```

use std::collections::HashMap;

use actix_session::storage::CookieSessionStore;
use actix_session::{Session, SessionExt, SessionMiddleware};
use actix_web::cookie::Key;
use actix_web::{web, App, HttpRequest, HttpResponse, HttpServer};
use site_paths::actix::Wall;

/// Who may sign in, and as what. A site of your own asks its store of
/// users, and compares what it keeps of a password and not the password.
const PEOPLE: [(&str, &str, &str); 2] = [
    ("ada", "correct horse", "staff"),
    ("bob", "battery staple", "customer"),
];

/// What the session says the caller signed in as. The session is sealed
/// with the server's key: a caller cannot write into it.
fn role(session: &Session) -> Option<String> {
    session.get("role").ok().flatten()
}

/// The site's own decision of who is let into the staff's part. It is
/// given the request, where the sessions' middleware left the caller's
/// session.
pub async fn is_staff(request: HttpRequest) -> bool {
    role(&request.get_session()).as_deref() == Some("staff")
}

async fn sign_in(session: Session, sent: web::Form<HashMap<String, String>>) -> HttpResponse {
    let (name, password) = (sent.get("name"), sent.get("password"));
    let known = PEOPLE.iter().find(|(known, word, _)| {
        name.is_some_and(|name| name == known) && password.is_some_and(|sent| sent == word)
    });
    let Some((_, _, role)) = known else {
        return HttpResponse::Unauthorized().finish();
    };
    // Whoever signs in gets a session of their own, and not the one
    // they came with.
    session.renew();
    match session.insert("role", role) {
        Ok(()) => HttpResponse::NoContent().finish(),
        Err(_) => HttpResponse::InternalServerError().finish(),
    }
}

async fn account(session: Session) -> HttpResponse {
    match role(&session) {
        Some(_) => HttpResponse::Ok().body("your account"),
        None => HttpResponse::Unauthorized().finish(),
    }
}

/// A route of the staff's. It checks who asks, as it did before there
/// was a wall: the wall does not stand in for that.
async fn staff_only(session: Session) -> HttpResponse {
    match role(&session).as_deref() {
        Some("staff") => HttpResponse::Ok().body("rows"),
        Some(_) => HttpResponse::Forbidden().finish(),
        None => HttpResponse::Unauthorized().finish(),
    }
}

/// The shop's routes.
pub fn routes(shop: &mut web::ServiceConfig) {
    shop.route("/", web::get().to(|| async { "the shop" }))
        .route("/sign-in", web::post().to(sign_in))
        .route("/account", web::get().to(account))
        .route("/admin/users", web::get().to(staff_only))
        .route("/admin/export.csv", web::get().to(staff_only))
        .route("/admin/{tenant}/users", web::get().to(staff_only));
}

/// The sessions, sealed with the server's key. `cookie_secure(false)`
/// lets the session's cookie travel without TLS, which is for trying
/// this on your own machine and for nothing else.
pub fn sessions(key: &Key) -> SessionMiddleware<CookieSessionStore> {
    SessionMiddleware::builder(CookieSessionStore::default(), key.clone())
        .cookie_secure(false)
        .build()
}

#[actix_web::main]
async fn main() -> std::io::Result<()> {
    // Made once, and copied into the application of each worker. A site
    // of your own reads its key from where it keeps its secrets.
    let key = Key::generate();
    let wall = Wall::under("/admin", is_staff);
    HttpServer::new(move || {
        // The wall is wrapped first and the sessions after it: what is
        // wrapped later runs earlier, so the decision finds the session.
        App::new()
            .configure(routes)
            .wrap(wall.clone())
            .wrap(sessions(&key))
    })
    .bind(("127.0.0.1", 8080))?
    .run()
    .await
}
