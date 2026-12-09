//! Timed reaction cues from the punctuation of the input text: `!` gives an
//! exclaim cue and `?` a question cue, on the timeline the audio plays on.
//!
//! A cue is computed from the timeline after any fitting, so a sped-up line
//! moves its cues with it and a cut line drops the cues whose words were cut.
use crate::{Segment, mumble::sentence_end};
use serde::Serialize;

/// What a run of sentence-ending marks asks for.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum CueKind {
    /// Only `!` marks: emphasis or surprise.
    Exclaim,
    /// Only `?` marks: a question or puzzlement.
    Question,
    /// Both, as in `?!`, `!?`, `⁈` or `⁉`.
    Interrobang,
}

/// One cue. Times are seconds on the playback clock; source ranges are UTF-8
/// byte ranges in the input text (the WASM boundary turns them into UTF-16).
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Cue {
    pub kind: CueKind,
    /// min(marks, 3) / 3, so `!!!` is full strength.
    pub strength: f64,
    /// When the last word before the mark starts.
    pub word_start_seconds: f64,
    /// When the first spoken word of the mark's sentence starts.
    pub sentence_start_seconds: f64,
    /// When the next spoken word starts, or the end of the line: the cue holds
    /// through the pause after the mark.
    pub end_seconds: f64,
    /// Where the sentence starts in the text.
    pub src_start: usize,
    /// Where the last word before the mark starts in the text.
    pub word_src_start: usize,
    /// Where the marks end in the text.
    pub src_end: usize,
}

/// A word of the input text and when it sounds.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TimedWord {
    pub src_start: usize,
    pub src_end: usize,
    pub start_seconds: f64,
    pub end_seconds: f64,
}

/// How much `?` and `!` a mark character carries.
fn weights(c: char) -> (u32, u32) {
    match c {
        '?' | '？' | '؟' => (1, 0),
        '⁇' => (2, 0),
        '!' | '！' => (0, 1),
        '‼' => (0, 2),
        '⁈' | '⁉' => (1, 1),
        _ => (0, 0),
    }
}

/// Cues for `text`, given its spoken words in text order. Words that did not
/// play (after a cut) must be left out. `duration` is the line's length.
pub fn text_cues(text: &str, words: &[TimedWord], duration: f64) -> Vec<Cue> {
    let mut cues = Vec::new();
    let mut sentence_from = 0;
    let mut i = 0;
    while i < text.len() {
        let c = text[i..].chars().next().expect("nonempty tail");
        if c == '\n' {
            i += 1;
            sentence_from = i;
            continue;
        }
        if !sentence_end(c) {
            i += c.len_utf8();
            continue;
        }
        let start = i;
        let (mut questions, mut exclaims) = (0, 0);
        while let Some(c) = text[i..].chars().next().filter(|c| sentence_end(*c)) {
            let (q, e) = weights(c);
            questions += q;
            exclaims += e;
            i += c.len_utf8();
        }
        // An ellipsis is a clause break, as in the tokenizer.
        if text[start..i].chars().all(|c| c == '.') && i - start >= 2 {
            continue;
        }
        let from = sentence_from;
        sentence_from = i;
        let kind = match (questions > 0, exclaims > 0) {
            (true, true) => CueKind::Interrobang,
            (true, false) => CueKind::Question,
            (false, true) => CueKind::Exclaim,
            (false, false) => continue,
        };
        let in_sentence = |w: &&TimedWord| w.src_start >= from && w.src_end <= start;
        // The mark belongs to the last word before it. If that word was cut, so is the cue.
        let Some(word) = words.iter().rfind(in_sentence) else {
            continue;
        };
        if text[word.src_end..start].chars().any(char::is_alphanumeric) {
            continue;
        }
        let first = words.iter().find(in_sentence).unwrap_or(word);
        let next = words
            .iter()
            .find(|w| w.src_start >= i)
            .map_or(duration, |w| w.start_seconds);
        cues.push(Cue {
            kind,
            strength: f64::from((questions + exclaims).min(3)) / 3.0,
            word_start_seconds: word.start_seconds,
            sentence_start_seconds: first.start_seconds,
            end_seconds: next.min(duration).max(word.end_seconds),
            src_start: first.src_start,
            word_src_start: word.src_start,
            src_end: i,
        });
    }
    cues
}

/// When each word sounds, given each word's text range and its range in the
/// timeline's source (the phoneme script for Mumble). A word no sound comes
/// from, such as one after a cut, is left out.
pub fn timed_words(
    words: impl IntoIterator<Item = ((usize, usize), (usize, usize))>,
    segments: &[Segment],
) -> Vec<TimedWord> {
    words
        .into_iter()
        .filter_map(|((src_start, src_end), (out_start, out_end))| {
            let mut sounds = segments
                .iter()
                .filter(|s| s.phoneme.is_some() && s.src_start < out_end && s.src_end > out_start);
            let first = sounds.next()?;
            let (start, end) = sounds
                .fold((first.start_seconds, first.end_seconds), |(a, b), s| {
                    (a.min(s.start_seconds), b.max(s.end_seconds))
                });
            Some(TimedWord {
                src_start,
                src_end,
                start_seconds: start,
                end_seconds: end,
            })
        })
        .collect()
}

/// Words straight from a timeline whose sounds carry text ranges, as Talking
/// Instruments' notes do: neighbouring sounds of one word join.
pub fn segment_words(segments: &[Segment]) -> Vec<TimedWord> {
    let mut words: Vec<TimedWord> = Vec::new();
    for s in segments.iter().filter(|s| s.phoneme.is_some()) {
        match words.last_mut() {
            Some(w) if w.src_start == s.src_start && w.src_end == s.src_end => {
                w.end_seconds = w.end_seconds.max(s.end_seconds);
            }
            _ => words.push(TimedWord {
                src_start: s.src_start,
                src_end: s.src_end,
                start_seconds: s.start_seconds,
                end_seconds: s.end_seconds,
            }),
        }
    }
    words
}
