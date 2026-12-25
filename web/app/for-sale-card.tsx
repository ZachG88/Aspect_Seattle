import type { HomesForSale, MonthCount } from "./api";
import { CardTitle, More, SourceNote } from "./card-parts";
import { number } from "./what-changed";

const nameOf = ({ year, month }: MonthCount) =>
  new Date(Date.UTC(year, month - 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

/** For the zip code, because the source counts nothing smaller. */
export default function ForSaleCard({ data }: { data: HomesForSale }) {
  const { zip, citywide, source } = data;
  const latest = citywide[0];
  const here = zip?.months[0].homes ?? null;
  const before = zip?.months.find(({ year }) => year === latest.year - 1);
  return (
    <section className="card" aria-labelledby="for-sale-title">
      <CardTitle id="for-sale-title" layer="homes">Homes for sale</CardTitle>
      <p className="headline">
        {zip && here !== null ? (
          <>
            <strong>{number(here)}</strong> {here === 1 ? "home" : "homes"} listed for
            sale in zip code {zip.zip} in {nameOf(latest)}
          </>
        ) : (
          `Zillow gives no count for the zip code of this address in ${nameOf(latest)}`
        )}
      </p>
      {here !== null && before && before.homes !== null && (
        <p>
          {number(before.homes)} {before.homes === 1 ? "was" : "were"} listed in{" "}
          {nameOf(before)}.
        </p>
      )}

      <More card="for-sale-title" about="homes for sale">
        <h3>
          Every {nameOf(latest).split(" ")[0]}, {citywide[citywide.length - 1].year} to {latest.year}
        </h3>
        <div className="panels">
          {zip && here !== null && (
            <CountYears title={`Zip code ${zip.zip}`} months={zip.months} />
          )}
          <CountYears title="Citywide" months={citywide} />
        </div>

        <p>
          Counts houses and condos listed there on at least one
          day of the month, so fewer are for sale on any one day. The count is for the whole zip code,
          whatever distance and period you choose, and some zip codes reach outside
          Seattle. Each chart has its own scale.
        </p>
      </More>

      <footer>
        <p>Data provided by Zillow.</p>
        <SourceNote source={source} />
      </footer>
    </section>
  );
}

function CountYears({ title, months }: { title: string; months: MonthCount[] }) {
  const most = Math.max(...months.map(({ homes }) => homes ?? 0), 1);
  return (
    <figure
      className="years prices"
      role="group"
      aria-label={`${title}, homes for sale by year`}
    >
      <figcaption>{title}</figcaption>
      <ul>
        {months.map(({ year, homes }, i) => (
          <li key={year} className={i === 0 ? "now" : undefined}>
            <span>{year}</span>
            <span className="track">
              {homes !== null && (
                <span className="bar" style={{ width: `${(100 * homes) / most}%` }} />
              )}
            </span>
            <span className="value">{homes === null ? "No data" : number(homes)}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
