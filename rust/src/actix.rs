//! The wall for actix-web.
//!
//! ```
//! use actix_web::{web, App, HttpMessage, HttpRequest};
//! use site_paths::actix::Wall;
//!
//! /// What your sign-in leaves on a request, once it has checked who
//! /// the caller is.
//! struct Role(&'static str);
//!
//! async fn is_staff(request: HttpRequest) -> bool {
//!     request.extensions().get::<Role>().is_some_and(|role| role.0 == "staff")
//! }
//!
//! let app = App::new()
//!     .route("/", web::get().to(|| async { "the shop" }))
//!     .route("/admin/reports", web::get().to(|| async { "rows" }))
//!     .wrap(Wall::under("/admin", is_staff));
//! ```
//!
//! The wall is wrapped around the `App`, before whatever says who is
//! signed in is wrapped: what is wrapped later runs earlier. Around a
//! single resource it would answer for that route and for no name
//! beside it.

use std::fmt;
use std::future::{ready, Future, Ready};
use std::pin::Pin;
use std::rc::Rc;
use std::sync::Arc;
use std::task::{ready, Context, Poll};

use actix_web::body::EitherBody;
use actix_web::dev::{forward_ready, Service, ServiceRequest, ServiceResponse, Transform};
use actix_web::http::header::{HeaderValue, CACHE_CONTROL};
use actix_web::{Error, HttpRequest, HttpResponse};
use pin_project_lite::pin_project;

use crate::part::Part;
use crate::{Decision, KEPT_BY_NO_CACHE};

// What decides is passed from one of a server's workers to another, as
// the wall is. What it gives to await stays with the worker that asked.
type Later<T> = Pin<Box<dyn Future<Output = T>>>;
type Asked<T> = Arc<dyn Fn(HttpRequest) -> Later<T> + Send + Sync>;

/// A wall: which part it keeps, who is let in, and what whoever is not
/// is answered. It is a middleware, for `App::wrap`. It may be made
/// once and copied into the application of each of a server's workers.
#[derive(Clone)]
pub struct Wall {
    part: Arc<Part>,
    allow: Asked<Decision>,
    missing: Option<Asked<HttpResponse>>,
    undecided: Option<Asked<HttpResponse>>,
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
    /// `allow` is the site's own decision: given the request, with what
    /// the middleware before the wall left on it, it answers `true` for
    /// a caller who is let in. It is not cut short: give what it asks a
    /// time of its own to answer in.
    ///
    /// The request is the decision's for as long as it decides and no
    /// longer. actix-web looks a route up for a request that nothing
    /// else holds: where a decision has passed the request on to what
    /// outlives it, a task it started or a place it keeps things in,
    /// the lookup panics inside actix-web, with ``called
    /// `Option::unwrap()` on a `None` value``. Take out of the request
    /// what is to outlive the decision.
    ///
    /// # Panics
    ///
    /// Where `start` names nothing, as a setting does that was read
    /// from nowhere: a wall that keeps everything by a setting that was
    /// not made is not one to find out about later.
    pub fn under<A, D, O>(start: &str, allow: A) -> Self
    where
        A: Fn(HttpRequest) -> D + Send + Sync + 'static,
        D: Future<Output = O> + 'static,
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
        A: Fn(HttpRequest) -> D + Send + Sync + 'static,
        D: Future<Output = O> + 'static,
        O: Into<Decision>,
    {
        Self::keeping(Part::fits(fits), allow)
    }

    fn keeping<A, D, O>(part: Part, allow: A) -> Self
    where
        A: Fn(HttpRequest) -> D + Send + Sync + 'static,
        D: Future<Output = O> + 'static,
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
    pub fn undecided<M, P>(mut self, page: M) -> Self
    where
        M: Fn(HttpRequest) -> P + Send + Sync + 'static,
        P: Future<Output = HttpResponse> + 'static,
    {
        assert!(
            self.part.is_a_test(),
            "site-paths: an answer for a decision that could not be had is for a wall with a test \
             (`Wall::matching`): under a part it would say that the part is kept"
        );
        self.undecided = Some(Arc::new(move |request| Box::pin(page(request))));
        self
    }

    /// What answers a caller who is kept out, in place of the wall's
    /// own bare `404`: the site's page for a path it does not have. It
    /// is given the request as it came, and is not the site's router: a
    /// request that is kept out is never passed on to the site.
    /// Whatever it answers, the answer says that no cache may keep it.
    #[must_use]
    pub fn missing<M, P>(mut self, page: M) -> Self
    where
        M: Fn(HttpRequest) -> P + Send + Sync + 'static,
        P: Future<Output = HttpResponse> + 'static,
    {
        self.missing = Some(Arc::new(move |request| Box::pin(page(request))));
        self
    }

    /// Whether a request asks for the part.
    ///
    /// # Panics
    ///
    /// Where the wall is around a scope that nothing of its part can
    /// come to. A route in a scope is named from where the scope is,
    /// and a part is not: it is named from the top of the site, as a
    /// visitor asks for it. A wall under `/users` around the scope at
    /// `/admin` would keep nothing, and say nothing.
    fn asked(&self, request: &ServiceRequest) -> bool {
        // How far actix-web has looked the path up says where the wall
        // is: no way for one around the application, and to the scope's
        // own start for one around a scope.
        let looked_up = request.match_info();
        let whole = looked_up.as_str();
        let scope = &whole[..whole.len() - looked_up.unprocessed().len()];
        assert!(
            self.part.may_hold_below(scope),
            "site-paths: a wall that keeps what is {:?} is around the scope at `{scope}`, which \
             nothing of that part comes to. A part is named from the top of the site, as a \
             visitor asks for it, and not from where the scope is",
            self.part
        );
        self.part.covers(&[request.path().as_bytes()])
    }

    /// Answers a caller who is kept out: as the site's own page does,
    /// where one is given, and with a bare `404` otherwise.
    /// The answer for a caller who is not let in: the owner's own for a
    /// decision that could not be had, where there is one, and else as
    /// for a caller who is kept out.
    async fn refuse(&self, decided: Decision, request: HttpRequest) -> HttpResponse {
        let page = match (decided, &self.undecided) {
            (Decision::Undecided, Some(page)) => Some(page),
            _ => self.missing.as_ref(),
        };
        let mut answer = match page {
            Some(page) => page(request).await,
            None => HttpResponse::NotFound().finish(),
        };
        answer
            .headers_mut()
            .insert(CACHE_CONTROL, HeaderValue::from_static(KEPT_BY_NO_CACHE));
        answer
    }
}

impl<S, B> Transform<S, ServiceRequest> for Wall
where
    S: Service<ServiceRequest, Response = ServiceResponse<B>, Error = Error> + 'static,
    B: 'static,
{
    type Response = ServiceResponse<EitherBody<B>>;
    type Error = Error;
    type Transform = Walled<S>;
    type InitError = ();
    type Future = Ready<Result<Self::Transform, Self::InitError>>;

    fn new_transform(&self, site: S) -> Self::Future {
        ready(Ok(Walled {
            site: Rc::new(site),
            wall: self.clone(),
        }))
    }
}

/// A site behind a [`Wall`].
#[derive(Debug)]
pub struct Walled<S> {
    site: Rc<S>,
    wall: Wall,
}

impl<S, B> Service<ServiceRequest> for Walled<S>
where
    S: Service<ServiceRequest, Response = ServiceResponse<B>, Error = Error> + 'static,
    B: 'static,
{
    type Response = ServiceResponse<EitherBody<B>>;
    type Error = Error;
    type Future = Answer<S::Future, B>;

    forward_ready!(site);

    fn call(&self, request: ServiceRequest) -> Self::Future {
        if !self.wall.asked(&request) {
            let answer = self.site.call(request);
            return Answer {
                from: From::Site { answer },
            };
        }
        let site = Rc::clone(&self.site);
        let wall = self.wall.clone();
        let answer = Box::pin(async move {
            let decided = (wall.allow)(request.request().clone()).await;
            if decided == Decision::LetIn {
                return Ok(site.call(request).await?.map_into_left_body());
            }
            let (request, _body) = request.into_parts();
            let answer = wall.refuse(decided, request.clone()).await;
            Ok(ServiceResponse::new(request, answer).map_into_right_body())
        });
        Answer {
            from: From::Decision { answer },
        }
    }
}

pin_project! {
    /// The answer of a site behind a wall.
    pub struct Answer<F, B> {
        #[pin]
        from: From<F, B>,
    }
}

impl<F, B> fmt::Debug for Answer<F, B> {
    fn fmt(&self, shown: &mut fmt::Formatter<'_>) -> fmt::Result {
        shown.debug_struct("Answer").finish_non_exhaustive()
    }
}

pin_project! {
    /// Where an answer comes from.
    #[project = Coming]
    enum From<F, B> {
        // The site, for a request outside the part.
        Site { #[pin] answer: F },
        // The site or the wall, once the decision is made.
        Decision { answer: Later<Result<ServiceResponse<EitherBody<B>>, Error>> },
    }
}

impl<F, B> Future for Answer<F, B>
where
    F: Future<Output = Result<ServiceResponse<B>, Error>>,
{
    type Output = Result<ServiceResponse<EitherBody<B>>, Error>;

    fn poll(self: Pin<&mut Self>, context: &mut Context<'_>) -> Poll<Self::Output> {
        match self.project().from.project() {
            Coming::Site { answer } => {
                Poll::Ready(ready!(answer.poll(context)).map(ServiceResponse::map_into_left_body))
            }
            Coming::Decision { answer } => answer.as_mut().poll(context),
        }
    }
}
