/** Lets players thank the maker with a small tip. Opens in a tab of its own, so a run is never lost. */
export function Coffee() {
  return (
    <a className="coffee" href="https://buymeacoffee.com/tiwarisuhani_11" target="_blank" rel="noreferrer">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path className="steam" d="M9 6.200c-1.200-1.300 1.200-2 0-3.600M13.400 6.200c-1.200-1.300 1.200-2 0-3.600" />
        <path className="cup" d="M4.600 9h12.800l-1 9.400a2.600 2.600 0 0 1-2.600 2.300H8.200a2.600 2.600 0 0 1-2.600-2.300zM17.200 11h1.500a2.600 2.600 0 0 1 0 5.200h-2" />
      </svg>
      Buy me a coffee
    </a>
  );
}
