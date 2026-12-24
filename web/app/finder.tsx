import type { ReactNode } from "react";
import type { Neighborhood } from "./api";
import { type Found, type Match, type Rule, type Want, WANTS } from "./find";
import { WANT_ICONS } from "./icons";

const MOST_NEAR = 12;

/** Pick what you want, and see which neighborhoods have it. */
export default function Finder({
  wants,
  by,
  found: { full, near, blank },
  onToggle,
  onOpen,
  onHot,
  surprise,
}: {
  wants: Want[];
  by: Partial<Record<Want, Rule>>;
  found: Found;
  onToggle: (want: Want) => void;
  onOpen: (one: Neighborhood) => void;
  onHot: (name: string | null) => void;
  /** Opens one of the matches at random. */
  surprise: ReactNode;
}) {
  const asked = wants.filter((want) => by[want]);
  const missing = wants.filter((want) => !by[want]);
  return (
    <>
      <p>Pick what you would like nearby. The map lights up where you can have it all.</p>
      <ul className="wants" aria-label="What you want">
        {(Object.keys(WANTS) as Want[]).map((want) => {
          const Icon = WANT_ICONS[want];
          return (
            <li key={want}>
              <button
                type="button"
                aria-pressed={wants.includes(want)}
                disabled={!by[want] && !wants.includes(want)}
                onClick={() => onToggle(want)}
              >
                <Icon />
                {WANTS[want]}
              </button>
            </li>
          );
        })}
      </ul>
      {missing.length > 0 && (
        <p className="warning">
          Not loaded, so left out: {missing.map((want) => WANTS[want].toLowerCase()).join(", ")}.
        </p>
      )}
      <div role="status">
        {asked.length > 0 && (
          <p className="matches-count">
            <strong className="big">{full.length}</strong>{" "}
            {full.length === 1 ? "neighborhood has" : "neighborhoods have"}{" "}
            {asked.length === 1 ? "it" : asked.length === 2 ? "both" : `all ${asked.length}`}.
          </p>
        )}
        {blank.map(({ want, places }) => (
          <p key={want}>
            {places} {places === 1 ? "neighborhood" : "neighborhoods"} had{" "}
            {want === "price" ? "too few sales" : "no figure"} to say about{" "}
            {WANTS[want].toLowerCase()}, so {places === 1 ? "it is" : "they are"} left out.
          </p>
        ))}
      </div>
      {full.length > 1 && surprise}
      {full.length > 0 && (
        <Matches list={full} asked={asked} by={by} label="Matches" onOpen={onOpen} onHot={onHot} />
      )}
      {near.length > 0 && full.length < 5 && (
        <>
          <h3 className="part">Just one thing short</h3>
          <Matches
            list={near.slice(0, MOST_NEAR)}
            asked={asked}
            by={by}
            label="Just one thing short"
            onOpen={onOpen}
            onHot={onHot}
          />
          {near.length > MOST_NEAR && (
            <p className="meta">And {near.length - MOST_NEAR} more. Drop one thing to see them.</p>
          )}
        </>
      )}
      {asked.length > 0 && (
        <details>
          <summary>What counts</summary>
          <ul className="rules">
            {asked.map((want) => (
              <li key={want}>
                <strong>{WANTS[want]}:</strong> {by[want]!.rule}.
              </li>
            ))}
          </ul>
          <p className="meta">
            Each is a yes or no, from the figures on a neighborhood&rsquo;s own page.
            Matches are in alphabetical order, because one is not better than another.
            Counts are for the whole neighborhood, so larger ones have more.
          </p>
        </details>
      )}
    </>
  );
}

function Matches({
  list,
  asked,
  by,
  label,
  onOpen,
  onHot,
}: {
  list: Match[];
  asked: Want[];
  by: Partial<Record<Want, Rule>>;
  label: string;
  onOpen: (one: Neighborhood) => void;
  onHot: (name: string | null) => void;
}) {
  return (
    <ul className="match-list" aria-label={label} onPointerLeave={() => onHot(null)}>
      {list.map(({ one, missing, unknown }) => (
        <li key={one.name}>
          <button
            type="button"
            onClick={() => onOpen(one)}
            onPointerEnter={() => onHot(one.name)}
            onFocus={() => onHot(one.name)}
            onBlur={() => onHot(null)}
          >
            <strong>{one.name}</strong>{" "}
            <span className="meta">
              {missing.map(
                (want) =>
                  `Missing ${WANTS[want].toLowerCase()}: ${by[want]!.figure(one.name)}. `,
              )}
              {unknown.map((want) => `${WANTS[want]}: ${by[want]!.figure(one.name)}. `)}
              {asked
                .filter((want) => !missing.includes(want) && !unknown.includes(want))
                .map((want) => by[want]!.figure(one.name))
                .join(", ")}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
