import Explorer from "./explorer";

export default function Home() {
  return (
    <main>
      <h1>Aspect Seattle</h1>
      <p>
        See what is changing around a Seattle address, with a source for every
        number: street conditions, fire and medical calls, transit, and building
        permits.
      </p>
      <Explorer />
    </main>
  );
}
