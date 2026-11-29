//! The wall for axum.
//!
//! ```
//! use axum::{http::request::Parts, routing::get, Router};
//! use site_paths::axum::Wall;
//!
//! /// What your sign-in leaves on a request, once it has checked who
//! /// the caller is.
//! #[derive(Clone)]
//! struct Role(&'static str);
//!
//! async fn is_staff(request: Parts) -> bool {
//!     request.extensions.get::<Role>().is_some_and(|role| role.0 == "staff")
//! }
//!
//! let routes = Router::new()
//!     .route("/", get(|| async { "the shop" }))
//!     .route("/admin/reports", get(|| async { "rows" }));
//! let walled = Wall::under("/admin", is_staff).around(routes);
//! // What says who is signed in goes around the wall. A router that has
//! // the walled site and nothing else takes it as a layer.
//! let app: Router = Router::new().fallback_service(walled);
//! ```
//!
//! The wall goes around the whole router, and inside whatever says who
//! is signed in.
//!
//! A router answers some requests itself, after it has looked the route
//! up: it says which methods a route takes, and answers `HEAD` its own
//! way, where a route is there and not where none is. A layer that is
//! added to a router with `layer` or `route_layer` comes after that
//! lookup, and so would a wall in a router that is nested in another.
//! There the wall answers nothing and says why.

use std::fmt;
use std::future::{poll_fn, Future};
use std::pin::Pin;
use std::sync::Arc;
use std::task::{ready, Context, Poll};

use axum::body::{Body, HttpBody};
use axum::extract::{MatchedPath, NestedPath, OriginalUri};
use axum::http::header::{CACHE_CONTROL, CONTENT_LENGTH};
use axum::http::request::Parts;
use axum::http::{HeaderValue, Method, Request, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Router;
use pin_project_lite::pin_project;
use tower_layer::Layer;
use tower_service::Service;

use crate::part::Part;
use crate::{Decision, KEPT_BY_NO_CACHE};

type Later<T> = Pin<Box<dyn Future<Output = T> + Send>>;
type Asked<T> = Arc<dyn Fn(Parts) -> Later<T> + Send + Sync>;

/// A wall: which part it keeps, who is let in, and what whoever is not
/// is answered. [`Wall::around`] puts it around a router. It is a layer
/// of tower's as well, for what is built of layers around a router.
#[derive(Clone)]
pub struct Wall {
    part: Arc<Part>,
    allow: Asked<Decision>,
    missing: Option<Asked<Response>>,
    undecided: Option<Asked<Response>>,
}

impl fmt::Debug for Wall {
    fn fmt(&self, shown: &mut fmt::Formatter<'_>) -> fmt::Result {
        shown
            .debug_struct("Wall")
            .field("part", &self.part)
            .finish_non_exhaustive()
    }
}

impl Wall {
    /// A wall around what is under `start`, as a visitor asks for it:
    /// the path itself and everything below it, however a request
    /// spells it. `/` is the whole site.
    ///
    /// `allow` is the site's own decision: given the head of the
    /// request, with what the layers around the wall left on it, it
    /// answers `true` for a caller who is let in, or a `Result` of that
    /// where it may fail (see [`Decision`]). It is not cut short: give
    /// what it asks a time of its own to answer in.
    ///
    /// # Panics
    ///
    /// Where `start` names nothing, as a setting does that was read
    /// from nowhere: a wall that keeps everything by a setting that was
    /// not made is not one to find out about later.
    pub fn under<A, D, O>(start: &str, allow: A) -> Self
    where
        A: Fn(Parts) -> D + Send + Sync + 'static,
        D: Future<Output = O> + Send + 'static,
        O: Into<Decision>,
    {
        Self::keeping(Part::under(start), allow)
    }

    /// A wall around the paths that fit a test, in place of a start.
    /// The test is tried on every place a path stands at, in its plain
    /// form (see [`plain`](crate::plain)): `/assets/app.js.map` for
    /// `/Assets//app.js.map`.
    ///
    /// The plain form is in small letters: a test that names a capital
    /// letter fits nothing, and its wall keeps nothing.
    pub fn matching<T, A, D, O>(fits: T, allow: A) -> Self
    where
        T: Fn(&str) -> bool + Send + Sync + 'static,
        A: Fn(Parts) -> D + Send + Sync + 'static,
        D: Future<Output = O> + Send + 'static,
        O: Into<Decision>,
    {
        Self::keeping(Part::fits(fits), allow)
    }

    fn keeping<A, D, O>(part: Part, allow: A) -> Self
    where
        A: Fn(Parts) -> D + Send + Sync + 'static,
        D: Future<Output = O> + Send + 'static,
        O: Into<Decision>,
    {
        Self {
            part: Arc::new(part),
            allow: Arc::new(move |request| {
                let decided = allow(request);
                Box::pin(async move { decided.await.into() })
            }),
            missing: None,
            undecided: None,
        }
    }

    /// For a wall with a test: what answers where the decision could not
    /// be had, since `allow` gave an error, as a page that says to try
    /// again. Without it such a caller is kept out as one who was not
    /// let in, and the owner of a record is answered that it is not
    /// there. It tells nothing of what is there only where `allow`
    /// fails alike for what is there and what is not. Whatever it
    /// answers, the answer says that no cache may keep it.
    ///
    /// # Panics
    ///
    /// On a wall around what is under a start: there it would say that
    /// the part is kept.
    #[must_use]
    pub fn undecided<M, P, R>(mut self, page: M) -> Self
    where
        M: Fn(Parts) -> P + Send + Sync + 'static,
        P: Future<Output = R> + Send + 'static,
        R: IntoResponse,
    {
        assert!(
            self.part.is_a_test(),
            "site-paths: an answer for a decision that could not be had is for a wall with a test \
             (`Wall::matching`): under a part it would say that the part is kept"
        );
        self.undecided = Some(Arc::new(move |request| {
            let page = page(request);
            Box::pin(async move { page.await.into_response() })
        }));
        self
    }

    /// What answers a caller who is kept out, in place of the wall's
    /// own bare `404`: the site's page for a path it does not have. It
    /// is given the head of the request as it came, and is not the
    /// site's router: a request that is kept out is never passed on to
    /// the site. Whatever it answers, the answer says that no cache may
    /// keep it.
    #[must_use]
    pub fn missing<M, P, R>(mut self, page: M) -> Self
    where
        M: Fn(Parts) -> P + Send + Sync + 'static,
        P: Future<Output = R> + Send + 'static,
        R: IntoResponse,
    {
        self.missing = Some(Arc::new(move |request| {
            let page = page(request);
            Box::pin(async move { page.await.into_response() })
        }));
        self
    }

    /// The site behind the wall: every request is passed to the wall
    /// first, and to `site` what the wall lets by. `site` is the whole
    /// router, with its state: after its routes, what it nests, its
    /// fallback and `with_state`.
    ///
    /// What this gives is a service and no router: no route can be
    /// added to it past the wall. What says who is signed in, and what
    /// writes a path anew, go around it.
    pub fn around(self, site: Router) -> Walled<Router> {
        Walled { site, wall: self }
    }

    /// Whether a request asks for the part, in any reading of its path:
    /// as it is passed to the wall, and as it was asked where a layer
    /// between a router and the wall has written it anew.
    ///
    /// # Panics
    ///
    /// Where the wall is not around the whole router.
    ///
    /// It may stand behind a router's lookup of the route, which shows
    /// in the route the router found. What a router does by itself for
    /// a route that is there, such as saying which methods it takes, it
    /// would do to the wall's answer as well, and not to the answer for
    /// a name beside it: the two would be told apart, and that is what
    /// a wall is there to prevent.
    ///
    /// Or it may stand in what a router nests, which shows in where it
    /// is nested. That is passed a path without its start, while the
    /// part is named from the top of the site, and a router that is
    /// nested is passed no path that is no route of its own.
    fn asked<B>(&self, request: &Request<B>) -> bool {
        let left = request.extensions();
        assert!(
            left.get::<MatchedPath>().is_none() && left.get::<NestedPath>().is_none(),
            "site-paths: a wall stands behind a router's lookup of the route, or in what a \
             router nests, where a route that is there and a name that is not are answered \
             apart. Put the wall around the whole router, with `Wall::around`, and not on it \
             with `layer` or `route_layer`"
        );
        let passed = request.uri().path().as_bytes();
        match left.get::<OriginalUri>() {
            Some(OriginalUri(asked)) => self.part.covers(&[passed, asked.path().as_bytes()]),
            None => self.part.covers(&[passed]),
        }
    }

    /// Answers a caller who is kept out: as the site's own page does,
    /// where one is given, and otherwise with a bare `404`, which is
    /// what a router answers by itself for a path it does not have.
    /// The answer for a caller who is not let in: the owner's own for a
    /// decision that could not be had, where there is one, and else as
    /// for a caller who is kept out.
    async fn refuse(&self, decided: Decision, request: Parts) -> Response {
        let page = match (decided, &self.undecided) {
            (Decision::Undecided, Some(page)) => Some(page),
            _ => self.missing.as_ref(),
        };
        let mut answer = match page {
            Some(page) => {
                let for_the_head_alone = request.method == Method::HEAD;
                as_a_router_answers(page(request).await, for_the_head_alone)
            }
            None => StatusCode::NOT_FOUND.into_response(),
        };
        let headers = answer.headers_mut();
        headers.insert(CACHE_CONTROL, HeaderValue::from_static(KEPT_BY_NO_CACHE));
        answer
    }
}

/// Finishes the site's own page as a router finishes what a handler of
/// its own answers, its fallback among them, so that the page is the
/// same from the wall as from the router: how long it is is said where
/// that is known, and none of it is sent where the head alone was asked
/// for.
fn as_a_router_answers(mut answer: Response, for_the_head_alone: bool) -> Response {
    if !answer.headers().contains_key(CONTENT_LENGTH) {
        if let Some(long) = answer.body().size_hint().exact() {
            let headers = answer.headers_mut();
            headers.insert(CONTENT_LENGTH, HeaderValue::from(long));
        }
    }
    if for_the_head_alone {
        *answer.body_mut() = Body::empty();
    }
    answer
}

impl<S> Layer<S> for Wall {
    type Service = Walled<S>;

    fn layer(&self, site: S) -> Self::Service {
        Walled {
            site,
            wall: self.clone(),
        }
    }
}

/// A site behind a [`Wall`].
#[derive(Clone, Debug)]
pub struct Walled<S> {
    site: S,
    wall: Wall,
}

impl<S, B> Service<Request<B>> for Walled<S>
where
    S: Service<Request<B>> + Clone + Send + 'static,
    S::Response: IntoResponse,
    S::Future: Send,
    B: Send + 'static,
{
    type Response = Response;
    type Error = S::Error;
    type Future = Answer<S::Future, S::Error>;

    fn poll_ready(&mut self, context: &mut Context<'_>) -> Poll<Result<(), Self::Error>> {
        self.site.poll_ready(context)
    }

    fn call(&mut self, request: Request<B>) -> Self::Future {
        if !self.wall.asked(&request) {
            let answer = self.site.call(request);
            return Answer {
                from: From::Site { answer },
            };
        }
        // The site said it is ready, and may hold a place for the
        // request it was to get. A decision may take long, and whether
        // the request goes on is not known before it: the place is
        // given back, and one is asked for once the caller is let in.
        let mut site = self.site.clone();
        self.site = site.clone();
        let wall = self.wall.clone();
        let answer = Box::pin(async move {
            let (head, body) = request.into_parts();
            let decided = (wall.allow)(head.clone()).await;
            if decided == Decision::LetIn {
                poll_fn(|context| site.poll_ready(context)).await?;
                let answer = site.call(Request::from_parts(head, body)).await?;
                return Ok(answer.into_response());
            }
            drop(body);
            Ok(wall.refuse(decided, head).await)
        });
        Answer {
            from: From::Decision { answer },
        }
    }
}

pin_project! {
    /// The answer of a site behind a wall.
    pub struct Answer<F, E> {
        #[pin]
        from: From<F, E>,
    }
}

impl<F, E> fmt::Debug for Answer<F, E> {
    fn fmt(&self, shown: &mut fmt::Formatter<'_>) -> fmt::Result {
        shown.debug_struct("Answer").finish_non_exhaustive()
    }
}

pin_project! {
    /// Where an answer comes from.
    #[project = Coming]
    enum From<F, E> {
        // The site, for a request outside the part.
        Site { #[pin] answer: F },
        // The site or the wall, once the decision is made.
        Decision { answer: Later<Result<Response, E>> },
    }
}

impl<F, R, E> Future for Answer<F, E>
where
    F: Future<Output = Result<R, E>>,
    R: IntoResponse,
{
    type Output = Result<Response, E>;

    fn poll(self: Pin<&mut Self>, context: &mut Context<'_>) -> Poll<Self::Output> {
        match self.project().from.project() {
            Coming::Site { answer } => {
                Poll::Ready(ready!(answer.poll(context)).map(IntoResponse::into_response))
            }
            Coming::Decision { answer } => answer.as_mut().poll(context),
        }
    }
}
