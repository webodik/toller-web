//! The reading of a path, held to the list that every implementation of
//! it shares.

use std::path::Path;

use serde_json::Value;

/// One of the two lists, which are beside this package in its
/// repository.
fn listed(name: &str) -> Value {
    let file = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../vectors")
        .join(name);
    serde_json::from_str(&std::fs::read_to_string(file).unwrap()).unwrap()
}

#[test]
fn every_spelling_in_the_list_every_implementation_is_held_to_reads_as_the_list_says() {
    let mut held = 0;
    for group in listed("plain.json")["groups"].as_array().unwrap() {
        for case in group["cases"].as_array().unwrap() {
            let (spelled, as_read) = (case[0].as_str().unwrap(), case[1].as_str().unwrap());
            assert_eq!(
                site_paths::plain(spelled),
                as_read,
                "{spelled}: {}",
                group["why"]
            );
            held += 1;
        }
    }
    assert!(held >= 45, "the list held {held} spellings");
}
