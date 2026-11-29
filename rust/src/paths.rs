//! How a path reads, however it is spelled.

/// The most segments a path is read to. No site has a page deeper, and
/// reading on would cost time that whoever writes a long address
/// decides.
pub(crate) const DEEPEST: usize = 64;

/// A path as it was read.
pub(crate) struct Reading {
    /// The path's plain form.
    pub(crate) plain: String,
    /// Every place the path stands at on the way there, each the plain
    /// form of a start of it, and its plain form last. A server that
    /// does not resolve dots finds a route by the path as it is
    /// written, so `/admin/../users` stands in `/admin` to that server
    /// though its plain form is `/users`.
    pub(crate) stood: Vec<String>,
    /// Whether the path has more segments than are read.
    pub(crate) deep: bool,
}

/// A path as the most forgiving server would read it: escapes decoded,
/// a backslash or a doubled slash as one slash, what follows a
/// semicolon in a segment left out, dots resolved, the letters A to Z
/// made small. Some servers take what follows a semicolon for
/// parameters of the segment and find the route without them.
///
/// ```
/// assert_eq!(site_paths::plain("/Admin//%75sers;v=1/../reports"), "/admin/reports");
/// ```
///
/// The reading is held to two lists that every implementation of it
/// shares, beside this package in its repository.
pub fn plain(path: &str) -> String {
    read(path.as_bytes(), true).plain
}

/// Reads a path as it was asked for, escapes and all. A wall asks only
/// where a path stands and whether it is deeper than paths are read:
/// with `whole` false its segments are read no further than says that.
pub(crate) fn read(path: &[u8], whole: bool) -> Reading {
    // Most paths are written as they read, and are read as they are,
    // with no copy made of them.
    let respelled;
    let bytes = if path.iter().all(|&letter| reads_as_written(letter)) {
        path
    } else {
        respelled = respell(path);
        &respelled
    };
    // Bytes that are no letter read as the mark for one.
    let merged = String::from_utf8_lossy(bytes);
    let ends_in_slash = merged.ends_with('/');
    let mut slash = ends_in_slash;
    // Where the path stands so far.
    let mut place = String::new();
    let mut stood = Vec::new();
    let mut segments = 0;
    for segment in merged.split('/') {
        let piece = segment.split(';').next().unwrap_or_default();
        if piece.is_empty() {
            continue;
        }
        segments += 1;
        if !whole && segments > DEEPEST {
            break;
        }
        if piece == "." || piece == ".." {
            if piece == ".." {
                place.truncate(place.rfind('/').unwrap_or(0));
            }
            slash = true;
            continue;
        }
        place.push('/');
        place.push_str(piece);
        if segments <= DEEPEST {
            stood.push(place.clone());
        }
        slash = ends_in_slash;
    }
    let plain = match (place.is_empty(), slash) {
        (true, _) => "/".to_owned(),
        (false, true) => place + "/",
        (false, false) => place,
    };
    if stood.last() != Some(&plain) {
        stood.push(plain.clone());
    }
    Reading {
        plain,
        stood,
        deep: segments > DEEPEST,
    }
}

/// Whether a byte of a path is read as it is written: it begins no
/// escape, is no backslash, none of the letters A to Z, and no byte
/// beyond ASCII.
fn reads_as_written(letter: u8) -> bool {
    letter.is_ascii() && letter != b'%' && letter != b'\\' && !letter.is_ascii_uppercase()
}

/// A path's bytes with its escapes read, each as the byte it names, a
/// backslash as a slash, and the letters A to Z made small. Each of
/// those is one byte wherever it stands, so they are read before the
/// bytes are read as letters.
fn respell(path: &[u8]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(path.len());
    let mut at = 0;
    while at < path.len() {
        let mut letter = path[at];
        at += 1;
        if letter == b'%' {
            if let (Some(high), Some(low)) = (hex(path.get(at)), hex(path.get(at + 1))) {
                letter = high << 4 | low;
                at += 2;
            }
        }
        bytes.push(match letter {
            b'\\' => b'/',
            _ => letter.to_ascii_lowercase(),
        });
    }
    bytes
}

/// The number a letter of an escape stands for, where it is one.
fn hex(letter: Option<&u8>) -> Option<u8> {
    char::from(*letter?)
        .to_digit(16)
        .and_then(|digit| u8::try_from(digit).ok())
}
