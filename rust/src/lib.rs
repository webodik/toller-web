//! Keeps a part of a site from whoever the site does not let in.
//!
//! Most sites answer one way for a private route that exists and
//! another for one that does not, so anybody can list what a site has
//! by asking. A wall asks the site's own decision before a route is
//! looked up, and answers every path of the part alike, there or not,
//! for whoever is not let in.
//!
//! The wall for axum is `site_paths::axum::Wall`, with the feature
//! `axum`, and the wall for actix-web is `site_paths::actix::Wall`, with
//! the feature `actix`.
//!
//! What a wall hides is which routes its part has. That a part is kept
//! can be told, by what the answer says of caches if by nothing else.
//!
//! Whether a deployment keeps its part is asked from outside by the one
//! check there is, `site-paths-check` of the package `site-paths` at
//! npm, which asks a site written in anything.

#![forbid(unsafe_code)]
#![warn(missing_debug_implementations)]
// With no wall, the reading of a path is all that is used.
#![cfg_attr(not(any(feature = "axum", feature = "actix")), allow(dead_code))]

mod part;
mod paths;

pub use paths::plain;

#[cfg(feature = "actix")]
pub mod actix;
#[cfg(feature = "axum")]
pub mod axum;

/// What the site's own decision came to for one request.
///
/// A decision answers `true` or `false`, or a `Result` of one where it
/// may fail: an error says that it could not be made, as where the
/// store that knows whose a record is did not answer. A wall takes of
/// an error only that there is one: write it down where it is made.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Decision {
    /// The caller is let in.
    LetIn,
    /// The caller is kept out.
    KeptOut,
    /// It could not be said. The caller is kept out, unless the wall
    /// was given an answer of its owner's for this.
    Undecided,
}

impl From<bool> for Decision {
    fn from(let_in: bool) -> Self {
        if let_in {
            Self::LetIn
        } else {
            Self::KeptOut
        }
    }
}

impl<E> From<Result<bool, E>> for Decision {
    fn from(decided: Result<bool, E>) -> Self {
        decided.map_or(Self::Undecided, Self::from)
    }
}

/// What the answer for a caller who is kept out says of caches, whoever
/// made the answer: no cache between may keep it. It would be given to
/// whoever asks next, the staff among them.
#[cfg(any(feature = "axum", feature = "actix"))]
const KEPT_BY_NO_CACHE: &str = "private, no-store";

/// The examples of the README, which are compiled with the tests.
#[cfg(all(doctest, feature = "axum", feature = "actix"))]
#[doc = include_str!("../README.md")]
struct Readme;
