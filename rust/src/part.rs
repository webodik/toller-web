//! The part of a site that a wall keeps.

use std::fmt;

use crate::paths::read;

/// The part of a site that a wall keeps: what is under a path, or what
/// fits the owner's own test.
pub(crate) enum Part {
    /// The plain form of the start, without the slash it may end with.
    Under(String),
    Fits(Box<dyn Fn(&str) -> bool + Send + Sync>),
}

impl fmt::Debug for Part {
    fn fmt(&self, shown: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Under(base) if base.is_empty() => write!(shown, "under `/`"),
            Self::Under(base) => write!(shown, "under `{base}`"),
            Self::Fits(_) => write!(shown, "what fits a test"),
        }
    }
}

impl Part {
    /// The part under a start, as a visitor asks for it: the path
    /// itself and everything below it, however a request spells it.
    ///
    /// # Panics
    ///
    /// Where the start names nothing, as a setting does that was read
    /// from nowhere: it would keep the whole of a site, which is `/`.
    pub(crate) fn under(start: &str) -> Self {
        assert!(
            !start.trim().is_empty(),
            "site-paths: the start of a wall's part names nothing: the whole of a site is `/`"
        );
        let plain = read(start.as_bytes(), true).plain;
        Self::Under(plain.strip_suffix('/').unwrap_or(&plain).to_owned())
    }

    /// The part that fits a test, which is tried on every place a path
    /// stands at, in its plain form.
    pub(crate) fn fits(test: impl Fn(&str) -> bool + Send + Sync + 'static) -> Self {
        Self::Fits(Box::new(test))
    }

    fn holds(&self, place: &str) -> bool {
        match self {
            Self::Under(base) => below(base, place),
            Self::Fits(test) => test(place),
        }
    }

    /// Whether the part is what fits a test, and not what is under a
    /// start.
    pub(crate) fn is_a_test(&self) -> bool {
        matches!(self, Self::Fits(_))
    }

    /// Whether anything below `start` may be in the part: the part is
    /// below it, or it is in the part. Of a part that fits a test
    /// nothing says otherwise.
    #[cfg(feature = "actix")]
    pub(crate) fn may_hold_below(&self, start: &str) -> bool {
        let Self::Under(base) = self else {
            return true;
        };
        let plain = read(start.as_bytes(), true).plain;
        let start = plain.strip_suffix('/').unwrap_or(&plain);
        below(base, start) || below(start, base)
    }

    /// Whether a request asks for the part, in any spelling of its
    /// path that it carries: it stands there at some point, or is
    /// deeper than a path is read. Mostly the spellings are one path,
    /// and it is read once.
    pub(crate) fn covers(&self, spelled: &[&[u8]]) -> bool {
        spelled.iter().enumerate().any(|(at, path)| {
            if spelled[..at].contains(path) {
                return false;
            }
            let read = read(path, false);
            read.deep || read.stood.iter().any(|place| self.holds(place))
        })
    }
}

/// Whether a place is a start itself or below it. Both are plain, and
/// neither ends with a slash.
fn below(start: &str, place: &str) -> bool {
    place
        .strip_prefix(start)
        .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use serde_json::Value;

    use super::Part;

    #[test]
    fn a_wall_keeps_every_path_in_the_list_and_leaves_the_rest() {
        // The list is beside this package in its repository. The
        // package as it is published has neither the list nor the tests
        // beside it, and there alone nothing is held to it.
        let package = Path::new(env!("CARGO_MANIFEST_DIR"));
        let file = package.join("../vectors/wall.json");
        let listed = match std::fs::read_to_string(&file) {
            Ok(listed) => listed,
            Err(_) if !package.join("tests").exists() => return,
            Err(gone) => panic!("{}: {gone}", file.display()),
        };
        let listed: Value = serde_json::from_str(&listed).unwrap();
        let paths = |of: &Value| -> Vec<String> {
            let paths = of.as_array().unwrap().iter();
            paths
                .map(|path| path.as_str().unwrap().to_owned())
                .collect()
        };
        let mut held = 0;
        for one in listed["parts"].as_array().unwrap() {
            let under = one["under"].as_str().unwrap();
            let part = Part::under(under);
            for path in paths(&one["kept"]) {
                assert!(
                    part.covers(&[path.as_bytes()]),
                    "{under} does not keep {path}"
                );
                held += 1;
            }
            for path in paths(&one["left"]) {
                assert!(!part.covers(&[path.as_bytes()]), "{under} keeps {path}");
                held += 1;
            }
        }
        assert!(held >= 40, "the list held {held} paths");
        // A path with more segments than a path is read to is kept by
        // every wall, wherever it leads.
        let deepest = usize::try_from(listed["deepest"].as_u64().unwrap()).unwrap();
        assert_eq!(deepest, crate::paths::DEEPEST);
        let staff = Part::under("/admin");
        assert!(!staff.covers(&["/x".repeat(deepest).as_bytes()]));
        assert!(staff.covers(&["/x".repeat(deepest + 1).as_bytes()]));
        // A path that a request carries twice is read once, and one it
        // carries in two spellings is read in both.
        assert!(!staff.covers(&[b"/about", b"/about"]));
        assert!(staff.covers(&[b"/about", b"/Admin"]));
    }
}
