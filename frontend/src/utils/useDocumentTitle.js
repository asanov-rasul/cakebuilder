import { useEffect } from 'react';

const BASE = 'CakeBuilder';

// Sets the browser tab title (also what a shared link shows in most
// messengers that run JavaScript) and restores the default on unmount.
export default function useDocumentTitle(title) {
  useEffect(() => {
    if (!title) return undefined;
    const previous = document.title;
    document.title = `${title} · ${BASE}`;
    return () => { document.title = previous; };
  }, [title]);
}
