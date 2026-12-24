import { type RefObject, useEffect, useMemo, useState } from "react";
import type { LayerKey, Neighborhood } from "./api";
import { PlaceSources } from "./attractions-card";
import { baseline, breakable, formatPeriod, SourceNote } from "./card-parts";
import { standsOut } from "./character";
import type { CityData } from "./city";
import { openSurprise } from "./city";
import { areaName, leaders, slug } from "./city-figures";
import { findHash, findPlaces, rules, type Want } from "./find";
import { LAYER_ICONS, MapIcon, SurpriseIcon, WANT_ICONS } from "./icons";
import Scene from "./scene";
import Shape, { CityShape } from "./shape";
import { LAYERS, REQUESTS_NOTE } from "./what-changed";

/** Ways into the finder, for someone who has nowhere in mind. */
const MOODS: { title: string; wants: Want[] }[] = [
  { title: "Coffee and a walk in the park", wants: ["parks", "coffee"] },
  { title: "A Saturday at the market", wants: ["food", "market"] },
  { title: "Somewhere with a view", wants: ["view"] },
  { title: "Kids in tow", wants: ["play", "library"] },
  { title: "Dinner, then a late drink", wants: ["food", "bars"] },
  { title: "Museums without the car", wants: ["museum", "transit"] },
];

const SHOWN = 4;

/** Those on show, so they are still there on the way back. Forgotten on reload. */
let kept: Neighborhood[] = [];

/** Layers whose news can open the page. Emergencies are not a teaser. */
const NEWS: LayerKey[] = ["service_requests", "building_permits"];

/** The first page: places and moods, with the map one click away. */
export default function Welcome({
  city,
  title,
}: {
  city: CityData;
  title: RefObject<HTMLHeadingElement | null>;
}) {
  const get = <T,>(found: { data: T } | { error: string } | null) =>
    found && "data" in found ? found.data : null;
  const neighborhoods = get(city.outlines)?.neighborhoods ?? null;
  const [transit, parks, attractions, businesses, homes] = [
    get(city.transit),
    get(city.parks),
    get(city.attractions),
    get(city.businesses),
    get(city.homes),
  ];
  const layers = get(city.counts)?.layers ?? [];
  const by = useMemo(
    () => rules({ transit, parks, attractions, businesses, homes }),
    [transit, parks, attractions, businesses, homes],
  );

  // Chosen in the browser, so the page the server sends is the same for everyone.
  const [shown, setShown] = useState(kept);
  useEffect(() => {
    if (neighborhoods && !shown.length) setShown(some(neighborhoods, []));
    kept = shown;
  }, [neighborhoods, shown]);

  return (
    <div className="welcome-page">
      <section className="top-scene" aria-labelledby="welcome-title">
        <Scene />
        <div className="pitch">
          <h2 id="welcome-title" ref={title} tabIndex={-1}>
            Get to know Seattle, one neighborhood at a time
          </h2>
          <p>Wander somewhere new, or see what is changing around a place you know.</p>
          <div className="actions">
            <button
              type="button"
              className="surprise"
              disabled={!neighborhoods}
              onClick={() => openSurprise(neighborhoods!)}
            >
              <SurpriseIcon />
              Surprise me
            </button>
            <a className="button quiet-button find" href="#map">
              <MapIcon />
              Explore the map
            </a>
          </div>
        </div>
      </section>

      <div className="welcome-body">
        <section aria-labelledby="moods-title">
          <h2 id="moods-title">What are you in the mood for?</h2>
          <ul className="moods">
            {MOODS.map(({ title, wants }) => {
              // Says a number only when it can check every part of it.
              const count =
                neighborhoods && wants.every((want) => by[want])
                  ? findPlaces(neighborhoods, wants, by).full.length
                  : null;
              return (
                <li key={title}>
                  <a href={`#${findHash(wants)}`}>
                    <span className="mood-icons">
                      {wants.map((want) => {
                        const Icon = WANT_ICONS[want];
                        return <Icon key={want} />;
                      })}
                    </span>
                    <strong>{title}</strong>{" "}
                    <span>
                      {count === null
                        ? "See where"
                        : `${count} ${count === 1 ? "neighborhood" : "neighborhoods"}`}
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
          <p>
            <a href={`#${findHash([])}`}>Pick your own mix</a>
          </p>
        </section>

        {neighborhoods && shown.length > 0 && (
          <section aria-labelledby="wander-title">
            <div className="section-head">
              <h2 id="wander-title">Neighborhoods to wander</h2>
              <button
                type="button"
                className="quiet-button surprise"
                onClick={() => setShown(some(neighborhoods, shown))}
              >
                <SurpriseIcon />
                Show me others
              </button>
            </div>
            <ul className="postcards">
              {shown.map((one) => {
                const traits =
                  city.transit && city.parks && city.attractions && city.businesses
                    ? standsOut(neighborhoods, one.name, {
                        transit,
                        parks,
                        attractions,
                        businesses,
                      })
                    : [];
                // Shops are often what stands out, so say something else if we can.
                const trait = traits.find(({ icon }) => icon !== "businesses") ?? traits[0];
                return (
                  <li key={one.name}>
                    <a className="hero" href={`#${slug(one.name)}`}>
                      <Shape of={one} />
                      <strong>{breakable(one.name)}</strong>{" "}
                      <span>{trait ? trait.text : `Part of ${areaName(one)}`}</span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {neighborhoods && (
          <section className="teaser" aria-labelledby="game-title">
            <CityShape neighborhoods={neighborhoods} lit={shown.map(({ name }) => name)} />
            <div>
              <h2 id="game-title">How well do you know Seattle?</h2>
              <p>
                Six quick questions. Find neighborhoods on a blank map, and guess
                which has more coffee.
              </p>
              <a className="button" href="#play">
                Play
              </a>
            </div>
          </section>
        )}

        {neighborhoods && layers.some(({ key }) => NEWS.includes(key)) && (
          <section aria-labelledby="news-title">
            <h2 id="news-title">What is changing</h2>
            <ul className="news">
              {layers
                .filter(({ key }) => NEWS.includes(key))
                .map((layer) => {
                  const [top] = leaders(neighborhoods, (name) => layer.neighborhoods[name]).top;
                  const Icon = LAYER_ICONS[layer.key];
                  return (
                    top && (
                      <li key={layer.key}>
                        <Icon />
                        <p>
                          <strong>{LAYERS[layer.key].title}</strong> are up most in{" "}
                          <a href={`#${slug(top.name)}`}>{top.name}</a>,{" "}
                          {Math.round(top.value * 100)}% above the{" "}
                          {baseline(layer.period, layer.past_periods.length)}.{" "}
                          {layer.key === "service_requests" && REQUESTS_NOTE}
                          <span className="meta">{formatPeriod(layer.period)}</span>
                        </p>
                      </li>
                    )
                  );
                })}
            </ul>
            <p>
              <a href="#map">See every neighborhood on the map</a>
            </p>
          </section>
        )}

        <footer>
          <details>
            <summary>Where these figures come from</summary>
            {[
              get(city.outlines)?.source,
              ...layers.filter(({ key }) => NEWS.includes(key)).map(({ source }) => source),
              transit?.source,
              parks?.source,
              businesses?.source,
            ].map((source) => source && <SourceNote key={source.name} source={source} />)}
            {attractions && <PlaceSources kinds={attractions.kinds} />}
            {transit?.source.attribution && <p>{transit.source.attribution}</p>}
            <p>
              The city says these neighborhood lines are not official. Shops and
              restaurants come from business licenses, and some may have closed.
            </p>
          </details>
        </footer>
      </div>
    </div>
  );
}

/** A few at random, none of which are on show now. */
function some(all: Neighborhood[], now: Neighborhood[]) {
  const left = all.filter((one) => !now.includes(one));
  const from = left.length >= SHOWN ? left : [...all];
  const picked: Neighborhood[] = [];
  while (picked.length < SHOWN && from.length)
    picked.push(...from.splice(Math.floor(Math.random() * from.length), 1));
  return picked;
}
