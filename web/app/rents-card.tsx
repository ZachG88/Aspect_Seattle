import type { ApartmentRents } from "./api";
import { CardTitle, More, SourceNote } from "./card-parts";
import { number } from "./what-changed";

const dollars = (rent: number) => `$${number(rent)}`;
const perFoot = (rent: number) => `$${rent.toFixed(2)}`;
const share = (vacancy: number) => `${number(Math.round(vacancy * 1000) / 10)}%`;

/** For the census tract, because the city gives no smaller area. */
export default function RentsCard({ data }: { data: ApartmentRents }) {
  const { tract, citywide, source } = data;
  if (!citywide.length) return null;
  const [{ year, figures: middle }] = citywide;
  const here = tract?.years[0].figures ?? null;
  const most = Math.max(
    ...citywide.map((one) => one.figures.rent),
    ...(tract?.years ?? []).map((one) => one.figures?.rent ?? 0),
  );
  const rows: [string, string | null, string][] = [
    ["Typical monthly rent", here && dollars(here.rent), dollars(middle.rent)],
    [
      "Rent per square foot",
      here && perFoot(here.rent_per_square_foot),
      perFoot(middle.rent_per_square_foot),
    ],
    ["Apartments that are empty", here && share(here.vacancy), share(middle.vacancy)],
  ];
  return (
    <section className="card" aria-labelledby="rents-title">
      <CardTitle id="rents-title" layer="homes">Apartment rents</CardTitle>
      <p className="headline">
        {tract && here ? (
          <>
            <strong>{dollars(here.rent)}</strong> typical monthly rent for an apartment
            in {tract.name}, the area around this address, in {year}
          </>
        ) : (
          `The city gives no apartment rent for the area around this address in ${year}`
        )}
      </p>
      {here && (
        <p>
          From {number(here.buildings)} buildings with {number(here.apartments)}{" "}
          apartments
        </p>
      )}
      <p>
        The middle Seattle tract has a typical rent of {dollars(middle.rent)}.
      </p>

      <More card="rents-title" about="apartment rents">
        <table>
          <caption>How does that compare?</caption>
          <thead>
            <tr>
              <th scope="col">Measure</th>
              <th scope="col">This tract</th>
              <th scope="col">Middle Seattle tract</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, mine, city]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>{mine ?? "No data"}</td>
                <td>{city}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h3>Typical monthly rent by year</h3>
        <p className="meta">Not adjusted for inflation.</p>
        <div className="panels">
          {tract && (
            <RentYears
              title="This tract"
              years={tract.years.map((one) => [one.year, one.figures?.rent ?? null])}
              most={most}
            />
          )}
          <RentYears
            title="Middle Seattle tract"
            years={citywide.map((one) => [one.year, one.figures.rent])}
            most={most}
          />
        </div>

        <p>
          The city describes its rent figure as both a median and an average, so we
          cannot say which it is. Some buildings include homes with rents limited by
          income, which can lower it.
        </p>
        <p>
          A census tract holds about 4,000 people. The figures are for all of it,
          whatever distance and period you choose. They cover buildings of 5 or more
          apartments, but not rented houses or condos, nor student, senior, corporate
          or military housing. New buildings can raise the empty share while they
          fill up. The middle is of the {number(middle.tracts)} tracts that have
          figures.
        </p>
      </More>

      <footer>
        <SourceNote source={source} />
      </footer>
    </section>
  );
}

function RentYears({
  title,
  years,
  most,
}: {
  title: string;
  years: [number, number | null][];
  most: number;
}) {
  return (
    <figure className="years prices" role="group" aria-label={`${title}, rent by year`}>
      <figcaption>{title}</figcaption>
      <ul>
        {years.map(([year, rent], i) => (
          <li key={year} className={i === 0 ? "now" : undefined}>
            <span>{year}</span>
            <span className="track">
              {rent !== null && (
                <span className="bar" style={{ width: `${(100 * rent) / most}%` }} />
              )}
            </span>
            <span className="value">{rent === null ? "No data" : dollars(rent)}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
