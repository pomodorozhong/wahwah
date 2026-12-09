use wahwah_core::{
    ScoreOptions, Voice, compile_score,
    cues::{Cue, CueKind, TimedWord, segment_words, text_cues, timed_words},
    fit::FitOptions,
    instruments::{Instrument, InstrumentOptions, compile_instrument, render_instrument_within},
    mumble::{MumbleOptions, generate_mumble},
    render_performance, render_performance_within,
};

/// Each word of `text` gets a second: word n sounds from n to n + 0.5.
fn words(text: &str) -> Vec<TimedWord> {
    let mut out = Vec::new();
    let mut start = None;
    for (i, c) in text.char_indices().chain([(text.len(), ' ')]) {
        match (c.is_alphanumeric(), start) {
            (true, None) => start = Some(i),
            (false, Some(s)) => {
                let n = out.len() as f64;
                out.push(TimedWord {
                    src_start: s,
                    src_end: i,
                    start_seconds: n,
                    end_seconds: n + 0.5,
                });
                start = None;
            }
            _ => {}
        }
    }
    out
}

fn cues(text: &str) -> Vec<Cue> {
    let w = words(text);
    text_cues(text, &w, w.len() as f64 + 0.5)
}

#[test]
fn only_exclaim_and_question_marks_give_cues() {
    assert!(cues("Hello there. Plain words, nothing more").is_empty());
    let kinds = |t: &str| cues(t).iter().map(|c| c.kind).collect::<Vec<_>>();
    assert_eq!(kinds("Wow!"), [CueKind::Exclaim]);
    assert_eq!(kinds("Why?"), [CueKind::Question]);
    for mixed in ["What?!", "What!?", "What⁈", "What⁉", "What?!?"] {
        assert_eq!(kinds(mixed), [CueKind::Interrobang], "{mixed}");
    }
    assert_eq!(kinds("好！你呢？"), [CueKind::Exclaim, CueKind::Question]);
    assert_eq!(
        kinds("Ok. Really? Yes!"),
        [CueKind::Question, CueKind::Exclaim]
    );
}

#[test]
fn more_marks_are_stronger_up_to_three() {
    let strength = |t: &str| cues(t)[0].strength;
    assert!((strength("No!") - 1.0 / 3.0).abs() < 1e-9);
    assert!((strength("No!!") - 2.0 / 3.0).abs() < 1e-9);
    assert_eq!(strength("No!!!"), 1.0);
    assert_eq!(strength("No!!!!!"), 1.0);
    assert!((strength("No‼") - 2.0 / 3.0).abs() < 1e-9);
}

#[test]
fn a_cue_spans_its_last_word_or_sentence_and_the_pause_after() {
    // Words: So(0) wait(1) really(2) yes(3)
    let text = "So. Wait, really?! Yes.";
    let [cue] = cues(text).try_into().unwrap();
    assert_eq!(cue.word_start_seconds, 2.0);
    assert_eq!(cue.sentence_start_seconds, 1.0);
    assert_eq!(cue.end_seconds, 3.0, "held until the next word starts");
    assert_eq!(&text[cue.src_start..cue.src_end], "Wait, really?!");
    assert_eq!(&text[cue.word_src_start..cue.src_end], "really?!");
    // At the end of the line the cue holds to the end.
    let [last] = cues("Go now!").try_into().unwrap();
    assert_eq!(last.end_seconds, 2.5);
    // An ellipsis does not start a new sentence.
    let [trail] = cues("Well... maybe?").try_into().unwrap();
    assert_eq!(trail.sentence_start_seconds, 0.0);
}

#[test]
fn a_cut_word_drops_its_cue() {
    let text = "Hey! Are you there?";
    let mut w = words(text);
    w.truncate(3); // "there" was cut
    let found = text_cues(text, &w, 3.0);
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].kind, CueKind::Exclaim);
    assert_eq!(found[0].end_seconds, 1.0);
    assert!(text_cues("Hi!", &[], 1.0).is_empty());
}

fn mumble_cues(text: &str, cap: Option<f64>) -> (Vec<Cue>, f64) {
    let script = generate_mumble(
        text,
        &MumbleOptions {
            seed: 3,
            ..Default::default()
        },
    );
    let score = compile_score(
        &script.phonemes,
        &script.mood.voice(&ScoreOptions::default()),
    );
    let voice = Voice::Formant { brass_color: 0.0 };
    let performance = match cap {
        None => render_performance(&score, 16000.0, &voice, None),
        Some(cap) => {
            let ranges: Vec<_> = script
                .words
                .iter()
                .map(|w| (w.out_start, w.out_end))
                .collect();
            render_performance_within(
                &score,
                16000.0,
                &voice,
                None,
                cap,
                FitOptions::default(),
                &ranges,
            )
        }
    };
    let words = timed_words(
        script
            .words
            .iter()
            .map(|w| ((w.src_start, w.src_end), (w.out_start, w.out_end))),
        &performance.timeline.segments,
    );
    (
        text_cues(text, &words, performance.timeline.duration_seconds),
        performance.timeline.duration_seconds,
    )
}

#[test]
fn mumble_cues_sit_on_the_spoken_words_and_scale_with_a_speed_up() {
    let text = "Did you see that? Unbelievable, it really happened!";
    let (natural, duration) = mumble_cues(text, None);
    assert_eq!(natural.len(), 2);
    assert_eq!(natural[0].kind, CueKind::Question);
    assert_eq!(natural[1].kind, CueKind::Exclaim);
    for cue in &natural {
        assert!(cue.sentence_start_seconds <= cue.word_start_seconds);
        assert!(cue.word_start_seconds < cue.end_seconds && cue.end_seconds <= duration);
    }
    assert!(natural[0].end_seconds <= natural[1].sentence_start_seconds);
    // A cap just under the natural length speeds the line up and moves every cue with it.
    let (fitted, fitted_duration) = mumble_cues(text, Some(duration * 0.8));
    assert_eq!(fitted.len(), 2);
    let ratio = fitted_duration / duration;
    for (a, b) in natural.iter().zip(&fitted) {
        assert!((b.word_start_seconds - a.word_start_seconds * ratio).abs() < 0.02);
        assert!((b.sentence_start_seconds - a.sentence_start_seconds * ratio).abs() < 0.02);
    }
    // A hard cut inside the second sentence drops its cue.
    let (cut, _) = mumble_cues(text, Some(duration * 0.4));
    assert_eq!(
        cut.iter().map(|c| c.kind).collect::<Vec<_>>(),
        [CueKind::Question]
    );
}

#[test]
fn talking_instruments_get_cues_from_their_notes() {
    let text = "Hello? Hooray!!!";
    let score = compile_instrument(text, &InstrumentOptions::new(Instrument::Kazoo));
    let (_, performance) =
        render_instrument_within(&score, 16000.0, None, 600.0, FitOptions::default());
    let words = segment_words(&performance.timeline.segments);
    assert_eq!(words.len(), 2);
    let found = text_cues(text, &words, performance.timeline.duration_seconds);
    assert_eq!(
        found.iter().map(|c| c.kind).collect::<Vec<_>>(),
        [CueKind::Question, CueKind::Exclaim]
    );
    assert_eq!(found[1].strength, 1.0);
    assert_eq!(found[1].word_start_seconds, words[1].start_seconds);
}
