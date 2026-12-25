import { BUSINESSES, type BusinessKind, type Businesses } from "./api";
import { CardTitle, More, SourceNote } from "./card-parts";
import { number } from "./what-changed";

/** What to know about the counts, wherever they are shown. */
export const BUSINESSES_CAVEAT =
  "These are businesses the city lists with an active license, so this shows how many there are, not how busy they are. Some may have closed, and some of the other shops are offices or sell only online. Some coffee shops count as restaurants, because the city lists them that way. Food trucks, caterers, breweries, car dealers and most people who sell from home are left out.";

export default function BusinessesCard({ data }: { data: Businesses }) {
  const { nearby, kinds, citywide, source } = data;
  return (
    <section className="card" aria-labelledby="businesses-title">
      <CardTitle id="businesses-title" layer="businesses">Shops and restaurants</CardTitle>
      <p className="headline">
        <strong>{number(nearby)}</strong>{" "}
        {nearby === 1 ? "shop, restaurant or bar" : "shops, restaurants and bars"}{" "}
        within {data.radius_miles} miles
      </p>
      {citywide && (
        <p>
          The middle Seattle address has {number(citywide.nearby)}. That comes from
          a sample of {number(citywide.addresses)}: at least half have this many or
          fewer.
        </p>
      )}

      <More card="businesses-title" about="shops and restaurants">
        <table>
          <caption>What is there?</caption>
          <thead>
            <tr>
              <th scope="col">Kind</th>
              <th scope="col">Near here</th>
              <th scope="col">Middle Seattle address</th>
            </tr>
          </thead>
          <tbody>
            {(Object.keys(BUSINESSES) as BusinessKind[]).map((kind) => (
              <tr key={kind}>
                <th scope="row">{BUSINESSES[kind]}</th>
                <td>{number(kinds[kind])}</td>
                <td>{citywide ? number(citywide.kinds[kind]) : "No data"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {citywide && (
          <p className="meta">
            Each row has its own middle address, so the last column does not add up
            to {number(citywide.nearby)}.
          </p>
        )}

        <p>
          {BUSINESSES_CAVEAT} Near the city limits, places outside Seattle are
          mostly missing. Distance is a straight line, so the walk may be longer.
          The list has no past, so there are no past years to compare with.
        </p>
      </More>

      <footer>
        <SourceNote source={source} />
      </footer>
    </section>
  );
}
