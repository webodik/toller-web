//! A small shop on axum behind a wall, with a sign-in that keeps who is
//! signed in in a session.
//!
//! ```sh
//! cargo run --example axum --features axum
//! curl -i localhost:8080/admin/users                 # 404, as for any name under /admin
//! curl -c jar -d 'name=ada&password=correct horse' localhost:8080/sign-in
//! curl -b jar localhost:8080/admin/users             # rows
//! ```

use std::collections::HashMap;

use axum::http::request::Parts;
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Form, Router};
use site_paths::axum::Wall;
use tower_sessions::{MemoryStore, Session, SessionManagerLayer};

/// Who may sign in, and as what. A site of your own asks its store of
/// users, and compares what it keeps of a password and not the password.
const PEOPLE: [(&str, &str, &str); 2] = [
    ("ada", "correct horse", "staff"),
    ("bob", "battery staple", "customer"),
];

/// What the session says the caller signed in as. The session is kept
/// by the server: a caller cannot write into it.
async fn role(session: &Session) -> Option<String> {
    session.get("role").await.ok().flatten()
}

/// The site's own decision of who is let into the staff's part. It is
/// given the head of the request, where the sessions' layer left the
/// caller's session.
async fn is_staff(request: Parts) -> bool {
    match request.extensions.get::<Session>() {
        Some(session) => role(session).await.as_deref() == Some("staff"),
        None => false,
    }
}

async fn sign_in(session: Session, Form(sent): Form<HashMap<String, String>>) -> StatusCode {
    let (name, password) = (sent.get("name"), sent.get("password"));
    let known = PEOPLE.iter().find(|(known, word, _)| {
        name.is_some_and(|name| name == known) && password.is_some_and(|sent| sent == word)
    });
    let Some((_, _, role)) = known else {
        return StatusCode::UNAUTHORIZED;
    };
    // Whoever signs in gets a session under another number than the one
    // they came with.
    let kept = async {
        session.cycle_id().await?;
        session.insert("role", role).await
    };
    match kept.await {
        Ok(()) => StatusCode::NO_CONTENT,
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR,
    }
}

async fn account(session: Session) -> Result<&'static str, StatusCode> {
    match role(&session).await {
        Some(_) => Ok("your account"),
        None => Err(StatusCode::UNAUTHORIZED),
    }
}

/// A route of the staff's. It checks who asks, as it did before there
/// was a wall: the wall does not stand in for that.
async fn staff_only(session: Session) -> Result<&'static str, StatusCode> {
    match role(&session).await.as_deref() {
        Some("staff") => Ok("rows"),
        Some(_) => Err(StatusCode::FORBIDDEN),
        None => Err(StatusCode::UNAUTHORIZED),
    }
}

/// The shop: its routes, the wall around them, and the sessions around
/// the wall, so that the wall's decision finds the caller's session.
pub fn shop() -> Router {
    let routes = Router::new()
        .route("/", get(|| async { "the shop" }))
        .route("/sign-in", post(sign_in))
        .route("/account", get(account))
        .route("/admin/users", get(staff_only))
        .route("/admin/export.csv", get(staff_only))
        .route("/admin/{tenant}/users", get(staff_only));
    let walled = Wall::under("/admin", is_staff).around(routes);
    // `with_secure(false)` lets the session's cookie travel without TLS,
    // which is for trying this on your own machine and for nothing else.
    let sessions = SessionManagerLayer::new(MemoryStore::default()).with_secure(false);
    // A router that has the walled site and nothing else takes the
    // sessions as a layer, and is served as any router is.
    Router::new().fallback_service(walled).layer(sessions)
}

#[tokio::main]
async fn main() {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:8080")
        .await
        .unwrap();
    axum::serve(listener, shop()).await.unwrap();
}
