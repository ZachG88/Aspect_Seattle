import { type FormEvent, type RefObject, useLayoutEffect, useState } from "react";
import { SearchIcon } from "./icons";

/** A name to pick, with what tells it apart from another of the same name. */
export type Suggestion = { name: string; note: string; pick: () => void };

/**
 * One box for an address, a neighborhood or a sight. Names are suggested from
 * the lists the page already has, so nothing typed is sent until it is submitted.
 */
export default function SearchBox({
  label,
  button,
  text,
  onText,
  suggested,
  onSubmit,
  onEarlySubmit,
  input,
}: {
  label: string;
  button: string;
  text: string;
  onText: (text: string) => void;
  /** What the text so far could mean. */
  suggested: Suggestion[];
  onSubmit: () => void;
  /** For a search sent before the page was ready to handle it. */
  onEarlySubmit: (text: string) => void;
  input: RefObject<HTMLInputElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  // What was typed before the page was ready, which the next render would clear.
  useLayoutEffect(() => {
    const typed = input.current?.value;
    if (typed && typed !== text) onText(typed);
  }, []);
  const suggestions = open ? suggested : [];

  function pick(picked: Suggestion) {
    setOpen(false);
    picked.pick();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (active >= 0 && suggestions[active]) pick(suggestions[active]);
    else if (text.trim()) {
      setOpen(false);
      onSubmit();
    }
  }

  return (
    <form
      className="search"
      // React keeps a search sent while the page loads, and runs this once it is
      // ready. Without it the browser reloads the page and the search is lost.
      action={() => {
        const typed = input.current?.value.trim();
        if (typed) onEarlySubmit(typed);
      }}
      onSubmit={submit}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <label htmlFor="address">{label}</label>
      <div className="field">
        <SearchIcon />
        <input
          id="address"
          ref={input}
          value={text}
          placeholder="Address or neighborhood"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={suggestions.length > 0}
          aria-controls="suggestions"
          aria-activedescendant={
            suggestions[active] ? `suggestion-${active}` : undefined
          }
          aria-describedby="search-hint"
          autoComplete="off"
          maxLength={100}
          required
          onClick={() => setOpen(true)}
          onChange={(event) => {
            onText(event.target.value);
            setActive(-1);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setOpen(false);
              setActive(-1);
            }
            const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
            if (!step) return;
            event.preventDefault();
            setOpen(true);
            // One stop past either end is the text as it was typed.
            const stops = suggested.length + 1;
            setActive(((active + 1 + step + stops) % stops) - 1);
          }}
        />
        <button type="submit">{button}</button>
      </div>
      <div className="suggest" hidden={!open}>
        <ul id="suggestions" role="listbox" aria-label="Neighborhoods and sights">
          {suggestions.map((one, index) => (
            <li
              key={`${one.name}, ${one.note}`}
              id={`suggestion-${index}`}
              role="option"
              aria-selected={index === active}
              // Keeps the box focused, or it would close before the click.
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => pick(one)}
            >
              {one.name}
              <span className="meta">{one.note}</span>
            </li>
          ))}
        </ul>
        <p id="search-hint">
          Try an address such as 600 4th Ave, a neighborhood such as Ballard, or a
          sight such as the Space Needle.
          Addresses go only to our own server.
        </p>
      </div>
    </form>
  );
}
