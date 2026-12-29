/** Lets players thank the maker with a small tip. Opens in a tab of its own, so a run is never lost. */
export function Coffee() {
  return (
    <a className="coffee" href="https://buymeacoffee.com/tiwarisuhani_11" target="_blank" rel="noreferrer">
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <path className="steam" d="M9 6.2c-1.2-1.3 1.2-2 0-3.6M13.4 6.2c-1.2-1.3 1.2-2 0-3.6" />
        <path className="cup" d="M4.6 9h12.8l-1 9.4a2.6 2.6 0 0 1-2.6 2.3H8.2a2.6 2.6 0 0 1-2.6-2.3zM17.2 11h1.5a2.6 2.6 0 0 1 0 5.2h-2" />
      </svg>
      Buy me a coffee
    </a>
  );
}
