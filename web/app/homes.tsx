import { useState } from "react";
import {
  type Home,
  type HomePrices,
  HOMES,
  type HomeSales,
  type NeighborhoodHomeSales,
  type Period,
  type Prices,
} from "./api";
import { CardTitle, formatPeriod, More, SourceNote } from "./card-parts";
import { dollars } from "./city-figures";
import { number } from "./what-changed";

export const HOMES_NOTE =
  "What homes sold for, not what any home is worth. The figures always cover a full year, whatever period you choose, because fewer sales give a shaky median.";

export const HOMES_LEFT_OUT =
  "Left out: the last few weeks, because sales take time to reach the county’s file, and sales that were not at an open-market price, such as those between relatives.";

const HOME_KEYS = Object.keys(HOMES) as Home[];
const TOO_FEW = "Too few sales";

const price = ({ median_price }: Prices) =>
  median_price === null ? TOO_FEW : dollars(median_price);

function before({ past: [year] }: Prices) {
  if (!year) return "No data for a year earlier";
  return year.median_price === null
    ? "Too few a year earlier"
    : `${dollars(year.median_price)} a year earlier`;
}

/** Each kind of home, now and a year earlier, here and across the city. */
export function HomeTable({
  here,
  city,
  heading,
}: {
  here: HomePrices;
  city: HomePrices;
  /** Names the column of figures for this place. */
  heading: string;
}) {
  const rows: [string, Prices, Prices][] = [
    ...HOME_KEYS.map((key): [string, Prices, Prices] => [
      HOMES[key],
      here.by_home[key],
      city.by_home[key],
    ]),
    ["All homes", here, city],
  ];
  return (
    <table className="price-table">
      <caption>Median sale price</caption>
      <thead>
        <tr>
          <th scope="col">Kind of home</th>
          <th scope="col">{heading}</th>
          <th scope="col">Citywide</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, mine, whole]) => (
          <tr key={label}>
            <th scope="row">{label}</th>
            {[mine, whole].map((prices, i) => (
              <td key={i}>
                {price(prices)}{" "}
                <span className="meta">
                  {number(prices.sales)} sold. {before(prices)}
                </span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The median in each year, as bars from zero. A year with too few has none. */
export function PriceYears({
  title,
  prices,
  period,
  most,
}: {
  title: string;
  prices: Prices;
  period: Period;
  /** The top of the scale, so charts side by side can share one. */
  most: number;
}) {
  const years = [{ ...period, ...prices }, ...prices.past];
  return (
    <figure className="years prices" role="group" aria-label={`${title} median price, by year`}>
      <figcaption>{title}</figcaption>
      <ul>
        {years.map((year, i) => (
          <li key={year.last_day} className={i === 0 ? "now" : undefined}>
            <span>{year.last_day.slice(0, 4)}</span>
            <span className="track">
              {year.median_price !== null && (
                <span
                  className="bar"
                  style={{ width: `${(100 * year.median_price) / most}%` }}
                />
              )}
            </span>
            <span className="value">
              {year.median_price === null ? "Too few" : dollars(year.median_price)}
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

export const highest = (...all: Prices[]) =>
  Math.max(
    ...all.flatMap((prices) =>
      [prices, ...prices.past].map((year) => year.median_price ?? 0),
    ),
    1,
  );

export function KindChoice({
  kind,
  onKind,
}: {
  kind: string | null;
  onKind: (kind: string | null) => void;
}) {
  return (
    <label className="choice">
      Kind of home{" "}
      <select value={kind ?? ""} onChange={(event) => onKind(event.target.value || null)}>
        <option value="">All homes</option>
        {HOME_KEYS.map((key) => (
          <option key={key} value={key}>
            {HOMES[key]}
          </option>
        ))}
      </select>
    </label>
  );
}

export const pick = (prices: HomePrices, kind: string | null): Prices =>
  kind ? prices.by_home[kind as Home] : prices;

/** Nothing for a neighborhood the sales do not name, rather than an error. */
export const pickArea = (
  homes: NeighborhoodHomeSales,
  name: string,
  kind: string | null,
): Prices | undefined => {
  const here = homes.neighborhoods[name];
  return here && pick(here, kind);
};

/** Medians only. Single sales are never listed or put on the map. */
export function HomeCard({ data }: { data: HomeSales }) {
  const [kind, setKind] = useState<string | null>(null);
  const { nearby, citywide, period, source, radius_miles: radius } = data;
  const [here, city] = [pick(nearby, kind), pick(citywide, kind)];
  const most = highest(here, city);
  return (
    <section className="card" aria-labelledby="homes-title">
      <CardTitle id="homes-title" layer="homes">Home prices</CardTitle>
      <p className="headline">
        {nearby.median_price === null ? (
          <>
            Too few homes sold within {radius} miles to give a median price
          </>
        ) : (
          <>
            <strong>{dollars(nearby.median_price)}</strong> median price of homes sold
            within {radius} miles
          </>
        )}
      </p>
      <p>
        {number(nearby.sales)} {nearby.sales === 1 ? "home" : "homes"} sold,{" "}
        {formatPeriod(period)}
      </p>
      {citywide.median_price !== null && (
        <p>
          The citywide median is {dollars(citywide.median_price)}. Compare one kind of
          home at a time, because the median of all homes also moves when more condos
          or more houses sell.
        </p>
      )}
      <More card="homes-title" about="home prices">
        <p>
          Half sold for more and half for less.
        </p>
        <HomeTable here={nearby} city={citywide} heading="Nearby" />

        <h3>This year and past years</h3>
        <p className="meta">
          Years ending the same day. Not adjusted for inflation. With few sales, the
          median can jump from year to year.
        </p>
        <KindChoice kind={kind} onKind={setKind} />
        <div className="panels">
          <PriceYears title="Nearby" prices={here} period={period} most={most} />
          <PriceYears title="Citywide" prices={city} period={period} most={most} />
        </div>

        <p>
          {HOMES_NOTE} A median needs at least 10 sales. {HOMES_LEFT_OUT} Homes for
          sale now are not included.
        </p>
      </More>

      <footer>
        <SourceNote source={source} by="county" />
      </footer>
    </section>
  );
}

/** For the open neighborhood in the map's panel. */
export function AreaHomes({
  data,
  name,
  kind,
  onKind,
}: {
  data: NeighborhoodHomeSales;
  name: string;
  kind: string | null;
  onKind: (kind: string | null) => void;
}) {
  const prices = data.neighborhoods[name];
  if (!prices) return <p>No data for this neighborhood.</p>;
  const chosen = pick(prices, kind);
  return (
    <>
      <p className="meta">{formatPeriod(data.period)}</p>
      <HomeTable here={prices} city={data.citywide} heading="Here" />
      <KindChoice kind={kind} onKind={onKind} />
      <PriceYears
        title={kind ? HOMES[kind as Home] : "All homes"}
        prices={chosen}
        period={data.period}
        most={highest(chosen)}
      />
    </>
  );
}
