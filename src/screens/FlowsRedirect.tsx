import { useEffect } from 'react';
import { hrefFor, useRoute } from '../state/router.ts';

/** Old '/flows' links retain their destination and architecture view settings. */
export function FlowsRedirect() {
  const route = useRoute();
  useEffect(() => {
    const query = new URLSearchParams();
    for (const key of ['mode', 'arch', 'sel']) {
      const value = route.query.get(key);
      if (value) query.set(key, value);
    }
    query.set('tab', route.query.get('section') === 'architecture' ? 'architecture' : 'material');
    window.location.replace(hrefFor('/process', query));
  }, [route]);
  return null;
}