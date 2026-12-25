import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import type { Neighborhood } from "./api";
import type { CityData } from "./city";
import { slug } from "./city-figures";
import { Loading } from "./ferry";
import { makeGame, type Question } from "./game";
import { PlaceSources } from "./attractions-card";
import { SourceNote } from "./card-parts";
import { CityShape } from "./shape";

const PRAISE = ["Yes!", "You got it.", "Right!", "Spot on."];

/** A short guessing game. Nothing about it is stored or sent. */
export default function Play({
  city,
  title,
}: {
  city: CityData;
  title: RefObject<HTMLHeadingElement | null>;
}) {
  const get = <T,>(found: { data: T } | { error: string } | null) =>
    found && "data" in found ? found.data : null;
  const { outlines, transit, parks, attractions, businesses } = city;
  const ready = outlines && transit && parks && attractions && businesses;
  const neighborhoods = get(outlines)?.neighborhoods;
  const [round, setRound] = useState(0);
  const questions = useMemo(
    () =>
      ready && neighborhoods
        ? makeGame({
            neighborhoods,
            transit: get(transit),
            parks: get(parks),
            attractions: get(attractions),
            businesses: get(businesses),
          })
        : [],
    [ready, neighborhoods, transit, parks, attractions, businesses, round],
  );

  return (
    <div className="play">
      <h2 ref={title} tabIndex={-1}>
        How well do you know Seattle?
      </h2>
      {!outlines || !ready ? (
        <Loading>
          <p role="status">Loading…</p>
        </Loading>
      ) : !neighborhoods || !questions.length ? (
        <p className="warning" role="status">
          The game needs the neighborhoods, and they are not available right now.
        </p>
      ) : (
        <Rounds
          key={round}
          again={round > 0}
          questions={questions}
          neighborhoods={neighborhoods}
          onAgain={() => setRound(round + 1)}
        />
      )}
      <footer>
        <p>
          The city says its neighborhood lines are not official, so you may draw them
          differently. Counts of shops come from business licenses, and some may
          have closed.
        </p>
        {[get(outlines), get(businesses), get(parks), get(transit)].map(
          (one) => one && <SourceNote key={one.source.name} source={one.source} />,
        )}
        {get(attractions) && <PlaceSources kinds={get(attractions)!.kinds} />}
        {get(transit)?.source.attribution && <p>{get(transit)!.source.attribution}</p>}
      </footer>
    </div>
  );
}

function Rounds({
  questions,
  neighborhoods,
  again,
  onAgain,
}: {
  questions: Question[];
  /** Whether a game came before, so the keyboard goes to the new one. */
  again: boolean;
  neighborhoods: Neighborhood[];
  onAgain: () => void;
}) {
  const [guesses, setGuesses] = useState<string[]>([]);
  const [at, setAt] = useState(0);
  const next = useRef<HTMLButtonElement>(null);
  const ask = useRef<HTMLHeadingElement>(null);
  const guess: string | undefined = guesses[at];
  const right = guesses.filter((one, i) => one === questions[i].answer).length;
  useEffect(() => {
    if (guess !== undefined) next.current?.focus();
  }, [guess]);
  const top = useRef<HTMLElement>(null);
  const started = useRef(again);
  useEffect(() => {
    if (started.current) {
      ask.current?.focus({ preventScroll: true });
      // From the top, so a phone shows the map too.
      top.current?.scrollIntoView();
    }
    started.current = true;
  }, [at]);

  if (at === questions.length)
    return (
      <section ref={top} className="card result" aria-labelledby="result-title">
        <h3 id="result-title" ref={ask} tabIndex={-1}>
          You got {right} of {questions.length}
        </h3>
        <p>Here is where you have been. Open one to look around.</p>
        <ul className="visited">
          {questions.map(({ answer }, i) => (
            <li key={i} data-right={guesses[i] === answer}>
              <a href={`#${slug(answer)}`}>{answer}</a>{" "}
              <span className="meta">{guesses[i] === answer ? "You knew it" : "Now you know"}</span>
            </li>
          ))}
        </ul>
        <div className="actions">
          <button type="button" onClick={onAgain}>
            Play again
          </button>
          <a className="button quiet-button" href="#map">
            Explore the map
          </a>
        </div>
      </section>
    );

  const { ask: text, shown, clue, choices, answer, because } = questions[at];
  const lit = shown ? [shown] : guess === undefined ? [] : [answer];
  return (
    <section ref={top} className="card round" aria-labelledby="question">
      <div className="round-map">
        <CityShape neighborhoods={neighborhoods} lit={lit} ringed />
      </div>
      <div>
        <ol className="progress" aria-label="Rounds">
          {questions.map((question, i) => (
            <li
              key={i}
              aria-current={i === at ? "step" : undefined}
              data-right={guesses[i] === undefined ? undefined : guesses[i] === question.answer}
            >
              <span className="unseen">
                Round {i + 1}
                {guesses[i] !== undefined &&
                  (guesses[i] === question.answer ? ", right" : ", wrong")}
              </span>
            </li>
          ))}
        </ol>
        <h3 id="question" ref={ask} tabIndex={-1}>
          {text}
        </h3>
        {clue && <p className="unseen">{clue}</p>}
        <div className="choices" role="group" aria-labelledby="question">
          {choices.map((choice) => (
            <button
              key={choice}
              type="button"
              disabled={guess !== undefined}
              data-state={
                guess === undefined
                  ? undefined
                  : choice === answer
                    ? "right"
                    : choice === guess
                      ? "wrong"
                      : "rest"
              }
              onClick={() => setGuesses([...guesses, choice])}
            >
              {choice}
            </button>
          ))}
        </div>
        <div role="status">
          {guess !== undefined && (
            <p>
              <strong>
                {guess === answer ? PRAISE[at % PRAISE.length] : `Not quite. It’s ${answer}.`}
              </strong>{" "}
              {because}
            </p>
          )}
        </div>
        {guess !== undefined && (
          <button type="button" ref={next} onClick={() => setAt(at + 1)}>
            {at + 1 === questions.length ? "See how you did" : "Next"}
          </button>
        )}
      </div>
    </section>
  );
}
