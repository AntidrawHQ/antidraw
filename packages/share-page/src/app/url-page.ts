import { useSyncExternalStore } from "react";
import { searchWithPage } from "../frames";

// The URL's query, which says what page is open (../frames.ts): each page
// opened is a history entry, so the browser's back is the page before.

// Told of openPage's own changes, which make no event.
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
};

export const useUrlSearch = () => useSyncExternalStore(subscribe, () => window.location.search);

export const openPage = (id: string) => {
  const { pathname, search, hash } = window.location;
  window.history.pushState(null, "", `${pathname}${searchWithPage(search, id)}${hash}`);
  listeners.forEach((listener) => listener());
};
