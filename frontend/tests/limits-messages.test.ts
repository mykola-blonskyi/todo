import { describe, expect, it } from 'vitest';
import { createTranslator } from 'next-intl';
import { LIMITS, type LimitName } from '@shared/lib/limits';
import en from '../messages/en.json';
import es from '../messages/es.json';
import ru from '../messages/ru.json';
import uk from '../messages/uk.json';

const catalogs = { en, es, ru, uk };
const names = Object.keys(LIMITS) as LimitName[];

describe.each(Object.entries(catalogs))(
  'Limits messages (%s)',
  (locale, messages) => {
    it('has a message for every limit and nothing else', () => {
      expect(Object.keys(messages.Limits).sort()).toEqual([...names].sort());
    });

    it.each(names)('formats %s with its number', (name) => {
      const t = createTranslator({ locale, messages, namespace: 'Limits' });
      const text = t(name, { count: LIMITS[name] });

      expect(text).not.toContain('{');
      if (name !== 'requestsPerMinute') {
        // Plural `#` groups digits the locale's way ("2 000" in uk).
        expect(text.replace(/[\s,.]/g, '')).toContain(String(LIMITS[name]));
      }
    });
  },
);
